import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as webpush from 'web-push';
import { PushSubscriptionRecord } from '../shared/types.ts';
import {
  cleanEnvSecret,
  parseServiceAccountJson,
  verifyVapidKeyPair,
} from './pushUtils.ts';

const DEFAULT_PUBLIC_VAPID_KEY =
  'BA8JuuW1HTJ38kNtC3ke1ne8wkbFEVnusYwyKMxYxehq2LcdWARrtm-QRjShIQ1qgelERt3z0VefF3QnIvJLf4o';

const DATA_DIR =
  process.env.DATA_DIR ||
  (process.env.VERCEL
    ? path.join('/tmp', 'callput-data')
    : path.resolve(process.cwd(), 'data'));
const SUBS_PATH = path.join(DATA_DIR, 'push_subscriptions.json');
const DEFAULT_FIRESTORE_PROJECT_ID = 'rahulcallput';
const DEFAULT_FIRESTORE_DATABASE_ID = 'call-put';

let subscriptions: Record<string, PushSubscriptionRecord> = {};
let loaded = false;
let vapidConfiguredForPair: string | null = null;
let cachedAccessToken: { token: string; projectId: string; expMs: number } | null = null;
let lastFirestoreError: string | null = null;
let lastFirestoreOk = false;
let remoteCache: { records: PushSubscriptionRecord[]; fetchedAtMs: number } | null = null;
const REMOTE_CACHE_TTL_MS = 12_000;
const pendingPushPromises = new Set<Promise<unknown>>();

export interface PushDiagnostics {
  configured: boolean;
  publicKey: string;
  subscriptionCount: number;
  firestoreSyncEnabled: boolean;
  firestoreConnected: boolean;
  firestoreError: string | null;
  vapidKeypairValid: boolean;
  vapidError: string | null;
  missingEnv: string[];
}

export interface PushDeliveryResult extends PushDiagnostics {
  sent: number;
  failed: number;
  removed: number;
  errorDetails: string[];
}

function ensureDataDir(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  } catch {
    // ignore read-only filesystem errors
  }
}

function loadSubscriptionsLocal(): void {
  if (loaded) return;
  loaded = true;
  ensureDataDir();
  if (!fs.existsSync(SUBS_PATH)) return;
  try {
    const parsed = JSON.parse(fs.readFileSync(SUBS_PATH, 'utf-8')) as Record<
      string,
      PushSubscriptionRecord
    >;
    if (parsed && typeof parsed === 'object') {
      subscriptions = parsed;
    }
  } catch {
    subscriptions = {};
  }
}

function saveSubscriptionsLocal(): void {
  try {
    ensureDataDir();
    const tmp = `${SUBS_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(subscriptions, null, 2), 'utf-8');
    fs.renameSync(tmp, SUBS_PATH);
  } catch {
    // ignore ephemeral filesystem errors
  }
}

export function getPublicVapidKey(): string {
  return (
    cleanEnvSecret(process.env.VAPID_PUBLIC_KEY) ||
    cleanEnvSecret(process.env.VITE_VAPID_PUBLIC_KEY) ||
    DEFAULT_PUBLIC_VAPID_KEY
  );
}

function getPrivateVapidKey(): string {
  return cleanEnvSecret(process.env.VAPID_PRIVATE_KEY);
}

function getVapidSubject(): string {
  const s = cleanEnvSecret(process.env.VAPID_SUBJECT) || 'mailto:rahuljcombank@gmail.com';
  return s.startsWith('mailto:') || s.startsWith('https://') ? s : `mailto:${s}`;
}

export function isPushConfigured(): boolean {
  return verifyVapidKeyPair(getPublicVapidKey(), getPrivateVapidKey()).valid;
}

export function getMissingPushEnv(): string[] {
  const missing: string[] = [];
  if (!getPrivateVapidKey()) missing.push('VAPID_PRIVATE_KEY');
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim()) {
    missing.push('FIREBASE_SERVICE_ACCOUNT_JSON');
  }
  return missing;
}

function ensureVapidReady(): { ok: boolean; error: string | null } {
  const pub = getPublicVapidKey();
  const priv = getPrivateVapidKey();
  const check = verifyVapidKeyPair(pub, priv);
  if (!check.valid) {
    return { ok: false, error: check.error || 'Invalid VAPID key pair' };
  }
  const pairId = `${pub.slice(0, 12)}:${priv.slice(0, 8)}`;
  if (vapidConfiguredForPair === pairId) return { ok: true, error: null };
  try {
    webpush.setVapidDetails(getVapidSubject(), pub, priv);
    vapidConfiguredForPair = pairId;
    return { ok: true, error: null };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid VAPID configuration';
    console.warn('[Push] Invalid VAPID configuration:', msg);
    return { ok: false, error: msg };
  }
}

export function subscriptionIdFromEndpoint(endpoint: string): string {
  return crypto.createHash('sha256').update(endpoint).digest('hex').slice(0, 32);
}

function getFirestoreDatabaseId(): string {
  return cleanEnvSecret(process.env.FIREBASE_DATABASE_ID) || DEFAULT_FIRESTORE_DATABASE_ID;
}

/**
 * Server-side Firestore REST auth using FIREBASE_SERVICE_ACCOUNT_JSON
 * provided strictly via environment variables (never hardcoded in source).
 */
async function getGoogleServiceAccountAuth(): Promise<{
  token: string;
  projectId: string;
} | null> {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!rawJson?.trim()) {
    lastFirestoreError = 'FIREBASE_SERVICE_ACCOUNT_JSON is not set';
    lastFirestoreOk = false;
    return null;
  }

  if (cachedAccessToken && Date.now() < cachedAccessToken.expMs - 60_000) {
    return { token: cachedAccessToken.token, projectId: cachedAccessToken.projectId };
  }

  const parsed = parseServiceAccountJson(rawJson);
  if (!parsed.ok || !parsed.sa) {
    lastFirestoreError = parsed.error || 'Invalid FIREBASE_SERVICE_ACCOUNT_JSON';
    lastFirestoreOk = false;
    console.warn('[Push/Firestore]', lastFirestoreError);
    return null;
  }

  const { sa } = parsed;
  const projectId =
    cleanEnvSecret(process.env.FIREBASE_PROJECT_ID) ||
    sa.project_id ||
    DEFAULT_FIRESTORE_PROJECT_ID;

  try {
    const nowSec = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString(
      'base64url'
    );
    const claim = Buffer.from(
      JSON.stringify({
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/datastore',
        aud: sa.token_uri,
        exp: nowSec + 3600,
        iat: nowSec,
      })
    ).toString('base64url');
    const unsigned = `${header}.${claim}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(unsigned);
    signer.end();
    const signature = signer.sign(sa.private_key).toString('base64url');

    const res = await fetch(sa.token_uri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${unsigned}.${signature}`,
      }),
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      lastFirestoreError = `Google OAuth token failed (HTTP ${res.status}): ${txt.slice(0, 140)}`;
      lastFirestoreOk = false;
      console.warn('[Push/Firestore]', lastFirestoreError);
      return null;
    }

    const json = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!json.access_token) {
      lastFirestoreError = 'Google OAuth response did not include access_token';
      lastFirestoreOk = false;
      return null;
    }

    cachedAccessToken = {
      token: json.access_token,
      projectId,
      expMs: Date.now() + (json.expires_in ?? 3600) * 1000,
    };
    return { token: json.access_token, projectId };
  } catch (err) {
    lastFirestoreError = `Service account signing/auth error: ${
      err instanceof Error ? err.message : 'unknown'
    }`;
    lastFirestoreOk = false;
    console.warn('[Push/Firestore]', lastFirestoreError);
    return null;
  }
}

function firestoreDocUrl(projectId: string, id: string): string {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(
    getFirestoreDatabaseId()
  )}/documents/push_subscriptions/${encodeURIComponent(id)}`;
}

async function fetchSubscriptionsFromFirestore(
  bypassCache = false
): Promise<PushSubscriptionRecord[]> {
  if (!bypassCache && remoteCache && Date.now() - remoteCache.fetchedAtMs < REMOTE_CACHE_TTL_MS) {
    return remoteCache.records;
  }
  const auth = await getGoogleServiceAccountAuth();
  if (!auth) return [];
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      auth.projectId
    )}/databases/${encodeURIComponent(
      getFirestoreDatabaseId()
    )}/documents/push_subscriptions?pageSize=200`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${auth.token}` },
      signal: AbortSignal.timeout(5500),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      lastFirestoreError = `Firestore list failed (HTTP ${res.status}): ${txt.slice(0, 140)}`;
      lastFirestoreOk = false;
      console.warn('[Push/Firestore]', lastFirestoreError);
      return [];
    }
    const json = (await res.json()) as {
      documents?: Array<{
        name?: string;
        fields?: Record<
          string,
          {
            stringValue?: string;
            integerValue?: string;
            mapValue?: { fields?: Record<string, { stringValue?: string }> };
          }
        >;
      }>;
    };
    const out: PushSubscriptionRecord[] = [];
    for (const doc of json.documents ?? []) {
      const f = doc.fields;
      if (!f?.endpoint?.stringValue) continue;
      const p256dh = f.keys?.mapValue?.fields?.p256dh?.stringValue;
      const authKey = f.keys?.mapValue?.fields?.auth?.stringValue;
      if (!p256dh || !authKey) continue;
      out.push({
        id: f.id?.stringValue || subscriptionIdFromEndpoint(f.endpoint.stringValue),
        endpoint: f.endpoint.stringValue,
        expirationTime: null,
        keys: { p256dh, auth: authKey },
        userEmail: f.userEmail?.stringValue,
        loginId: f.loginId?.stringValue,
        userAgent: f.userAgent?.stringValue,
        createdAt: Number(f.createdAt?.integerValue ?? Date.now()),
        updatedAt: Number(f.updatedAt?.integerValue ?? Date.now()),
      });
    }
    lastFirestoreOk = true;
    lastFirestoreError = null;
    remoteCache = { records: out, fetchedAtMs: Date.now() };
    return out;
  } catch (err) {
    lastFirestoreError = `Firestore list error: ${err instanceof Error ? err.message : 'network'}`;
    lastFirestoreOk = false;
    console.warn('[Push/Firestore]', lastFirestoreError);
    return [];
  }
}

async function writeSubscriptionToFirestore(rec: PushSubscriptionRecord): Promise<boolean> {
  const auth = await getGoogleServiceAccountAuth();
  if (!auth) return false;
  try {
    const fields: Record<string, unknown> = {
      id: { stringValue: rec.id },
      endpoint: { stringValue: rec.endpoint },
      keys: {
        mapValue: {
          fields: {
            p256dh: { stringValue: rec.keys.p256dh },
            auth: { stringValue: rec.keys.auth },
          },
        },
      },
      createdAt: { integerValue: String(Math.round(rec.createdAt)) },
      updatedAt: { integerValue: String(Math.round(rec.updatedAt)) },
    };
    if (rec.userEmail) fields.userEmail = { stringValue: rec.userEmail };
    if (rec.loginId) fields.loginId = { stringValue: rec.loginId };
    if (rec.userAgent) fields.userAgent = { stringValue: rec.userAgent.slice(0, 240) };

    const res = await fetch(firestoreDocUrl(auth.projectId, rec.id), {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${auth.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fields }),
      signal: AbortSignal.timeout(5500),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      lastFirestoreError = `Firestore write failed (HTTP ${res.status}): ${txt.slice(0, 140)}`;
      lastFirestoreOk = false;
      console.warn('[Push/Firestore]', lastFirestoreError);
      return false;
    }
    lastFirestoreOk = true;
    lastFirestoreError = null;
    remoteCache = null;
    return true;
  } catch (err) {
    lastFirestoreError = `Firestore write error: ${err instanceof Error ? err.message : 'network'}`;
    lastFirestoreOk = false;
    console.warn('[Push/Firestore]', lastFirestoreError);
    return false;
  }
}

async function deleteSubscriptionFromFirestore(id: string): Promise<void> {
  const auth = await getGoogleServiceAccountAuth();
  if (!auth) return;
  try {
    await fetch(firestoreDocUrl(auth.projectId, id), {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${auth.token}` },
      signal: AbortSignal.timeout(4500),
    });
    remoteCache = null;
  } catch {
    // ignore cleanup failures
  }
}

export function savePushSubscription(input: {
  endpoint: string;
  expirationTime?: number | null;
  keys: { p256dh: string; auth: string };
  userEmail?: string;
  loginId?: string;
  userAgent?: string;
}): PushSubscriptionRecord {
  loadSubscriptionsLocal();
  const id = subscriptionIdFromEndpoint(input.endpoint);
  const now = Date.now();
  const existing = subscriptions[id];
  const record: PushSubscriptionRecord = {
    id,
    endpoint: input.endpoint,
    expirationTime: input.expirationTime ?? null,
    keys: {
      p256dh: input.keys.p256dh,
      auth: input.keys.auth,
    },
    userEmail: input.userEmail || existing?.userEmail,
    loginId: input.loginId || existing?.loginId,
    userAgent: input.userAgent || existing?.userAgent,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  subscriptions[id] = record;
  saveSubscriptionsLocal();
  return record;
}

export async function savePushSubscriptionAsync(input: {
  endpoint: string;
  expirationTime?: number | null;
  keys: { p256dh: string; auth: string };
  userEmail?: string;
  loginId?: string;
  userAgent?: string;
}): Promise<{ record: PushSubscriptionRecord; firestoreSaved: boolean; firestoreError: string | null }> {
  const record = savePushSubscription(input);
  const firestoreSaved = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim()
    ? await writeSubscriptionToFirestore(record)
    : false;
  return { record, firestoreSaved, firestoreError: firestoreSaved ? null : lastFirestoreError };
}

export function removePushSubscription(endpoint: string): boolean {
  loadSubscriptionsLocal();
  const id = subscriptionIdFromEndpoint(endpoint);
  if (!subscriptions[id]) return false;
  delete subscriptions[id];
  saveSubscriptionsLocal();
  return true;
}

export async function removePushSubscriptionAsync(endpoint: string): Promise<boolean> {
  const localRemoved = removePushSubscription(endpoint);
  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim()) {
    await deleteSubscriptionFromFirestore(subscriptionIdFromEndpoint(endpoint));
  }
  return localRemoved;
}

export async function replacePushSubscriptionEndpointAsync(
  oldEndpoint: string,
  newSub: {
    endpoint: string;
    expirationTime?: number | null;
    keys: { p256dh: string; auth: string };
    userAgent?: string;
  }
): Promise<boolean> {
  loadSubscriptionsLocal();
  const oldId = subscriptionIdFromEndpoint(oldEndpoint);
  let oldRec: PushSubscriptionRecord | undefined = subscriptions[oldId];

  if (!oldRec && process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim()) {
    const remote = await fetchSubscriptionsFromFirestore(true);
    oldRec = remote.find((r) => r.endpoint === oldEndpoint || r.id === oldId);
  }
  // Security: only accept automatic service-worker rotation for already-registered endpoints
  if (!oldRec) return false;

  await savePushSubscriptionAsync({
    endpoint: newSub.endpoint,
    expirationTime: newSub.expirationTime ?? null,
    keys: newSub.keys,
    userEmail: oldRec.userEmail,
    loginId: oldRec.loginId,
    userAgent: newSub.userAgent || oldRec.userAgent,
  });
  await removePushSubscriptionAsync(oldEndpoint);
  return true;
}

export function getPushStatus(): PushDiagnostics {
  loadSubscriptionsLocal();
  const vapid = verifyVapidKeyPair(getPublicVapidKey(), getPrivateVapidKey());
  return {
    configured: vapid.valid,
    publicKey: getPublicVapidKey(),
    subscriptionCount: Object.keys(subscriptions).length,
    firestoreSyncEnabled: Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim()),
    firestoreConnected: lastFirestoreOk,
    firestoreError: lastFirestoreError,
    vapidKeypairValid: vapid.valid,
    vapidError: vapid.valid ? null : vapid.error || null,
    missingEnv: getMissingPushEnv(),
  };
}

export async function getPushStatusAsync(bypassCache = false): Promise<PushDiagnostics> {
  loadSubscriptionsLocal();
  const vapid = verifyVapidKeyPair(getPublicVapidKey(), getPrivateVapidKey());
  const map = new Map<string, PushSubscriptionRecord>();
  for (const r of Object.values(subscriptions)) {
    map.set(r.endpoint, r);
  }
  const firestoreSyncEnabled = Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim());
  if (firestoreSyncEnabled) {
    const remote = await fetchSubscriptionsFromFirestore(bypassCache);
    for (const r of remote) {
      map.set(r.endpoint, r);
    }
  }
  return {
    configured: vapid.valid,
    publicKey: getPublicVapidKey(),
    subscriptionCount: map.size,
    firestoreSyncEnabled,
    firestoreConnected: firestoreSyncEnabled ? lastFirestoreOk : false,
    firestoreError: firestoreSyncEnabled ? lastFirestoreError : null,
    vapidKeypairValid: vapid.valid,
    vapidError: vapid.valid ? null : vapid.error || null,
    missingEnv: getMissingPushEnv(),
  };
}

async function deliverSingleNotification(
  sub: PushSubscriptionRecord,
  jsonBody: string
): Promise<{ status: 'SENT' | 'REMOVED' | 'FAILED'; error?: string }> {
  const sendOnce = () =>
    webpush.sendNotification(
      {
        endpoint: sub.endpoint,
        expirationTime: sub.expirationTime,
        keys: sub.keys,
      },
      jsonBody,
      // 24h TTL + high urgency so sleeping/closed/offline devices receive alerts immediately when awake
      { TTL: 86400, urgency: 'high' }
    );

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await sendOnce();
      return { status: 'SENT' };
    } catch (err: unknown) {
      const statusCode =
        err && typeof err === 'object' && 'statusCode' in err
          ? Number((err as { statusCode?: unknown }).statusCode)
          : 0;
      const bodyStr =
        err && typeof err === 'object' && 'body' in err && typeof (err as { body?: unknown }).body === 'string'
          ? (err as { body: string }).body.slice(0, 140)
          : err instanceof Error
            ? err.message.slice(0, 140)
            : '';
      if (statusCode === 404 || statusCode === 410) {
        return { status: 'REMOVED', error: `HTTP ${statusCode} (expired subscription)` };
      }
      if (attempt === 0 && (statusCode === 429 || statusCode >= 500 || statusCode === 0)) {
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }
      const detail = `Device ${sub.id.slice(0, 6)}: HTTP ${statusCode || 'ERR'} ${bodyStr}`.trim();
      console.warn(`[Push] Delivery failed — ${detail}`);
      return { status: 'FAILED', error: detail };
    }
  }
  return { status: 'FAILED', error: `Device ${sub.id.slice(0, 6)}: retry exhausted` };
}

export async function sendPushToAll(
  payload: {
    title: string;
    body: string;
    tag?: string;
    url?: string;
    data?: Record<string, unknown>;
  },
  opts?: { bypassCache?: boolean }
): Promise<PushDeliveryResult> {
  loadSubscriptionsLocal();
  const firestoreSyncEnabled = Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim());
  const missingEnv = getMissingPushEnv();
  const vapidCheck = ensureVapidReady();

  if (!vapidCheck.ok) {
    return {
      sent: 0,
      failed: 0,
      removed: 0,
      errorDetails: vapidCheck.error ? [vapidCheck.error] : [],
      subscriptionCount: Object.keys(subscriptions).length,
      configured: false,
      publicKey: getPublicVapidKey(),
      firestoreSyncEnabled,
      firestoreConnected: lastFirestoreOk,
      firestoreError: lastFirestoreError,
      vapidKeypairValid: false,
      vapidError: vapidCheck.error,
      missingEnv,
    };
  }

  const targetsMap = new Map<string, PushSubscriptionRecord>();
  for (const rec of Object.values(subscriptions)) {
    targetsMap.set(rec.endpoint, rec);
  }
  if (firestoreSyncEnabled) {
    const remote = await fetchSubscriptionsFromFirestore(Boolean(opts?.bypassCache));
    for (const rec of remote) {
      targetsMap.set(rec.endpoint, rec);
      subscriptions[rec.id] = rec;
    }
  }

  const targets = Array.from(targetsMap.values());
  if (targets.length === 0) {
    return {
      sent: 0,
      failed: 0,
      removed: 0,
      errorDetails: lastFirestoreError ? [lastFirestoreError] : [],
      subscriptionCount: 0,
      configured: true,
      publicKey: getPublicVapidKey(),
      firestoreSyncEnabled,
      firestoreConnected: firestoreSyncEnabled ? lastFirestoreOk : false,
      firestoreError: lastFirestoreError,
      vapidKeypairValid: true,
      vapidError: null,
      missingEnv,
    };
  }

  const jsonBody = JSON.stringify({
    title: payload.title,
    body: payload.body,
    tag: payload.tag || `callput-${Date.now()}`,
    url: payload.url || '/tips',
    icon: '/logo.jpg',
    badge: '/logo.jpg',
    timestamp: Date.now(),
    data: payload.data || {},
  });

  let sent = 0;
  let failed = 0;
  let removed = 0;
  const removedIds: string[] = [];
  const errorDetails: string[] = [];

  await Promise.allSettled(
    targets.map(async (sub) => {
      const outcome = await deliverSingleNotification(sub, jsonBody);
      if (outcome.status === 'SENT') {
        sent += 1;
      } else if (outcome.status === 'REMOVED') {
        delete subscriptions[sub.id];
        removedIds.push(sub.id);
        removed += 1;
        if (outcome.error) errorDetails.push(outcome.error);
      } else {
        failed += 1;
        if (outcome.error) errorDetails.push(outcome.error);
      }
    })
  );

  if (removed > 0) {
    saveSubscriptionsLocal();
    if (firestoreSyncEnabled) {
      await Promise.allSettled(removedIds.map((id) => deleteSubscriptionFromFirestore(id)));
    }
  }

  return {
    sent,
    failed,
    removed,
    errorDetails: errorDetails.slice(0, 5),
    subscriptionCount: targets.length - removed,
    configured: true,
    publicKey: getPublicVapidKey(),
    firestoreSyncEnabled,
    firestoreConnected: firestoreSyncEnabled ? lastFirestoreOk : false,
    firestoreError: lastFirestoreError,
    vapidKeypairValid: true,
    vapidError: null,
    missingEnv,
  };
}

/**
 * Enqueues a push notification and tracks its promise so Vercel serverless
 * routes can await flushPendingPushes() before returning HTTP responses.
 */
export function queuePushToAll(payload: {
  title: string;
  body: string;
  tag?: string;
  url?: string;
  data?: Record<string, unknown>;
}): void {
  const p = sendPushToAll(payload)
    .catch((err) => {
      console.warn('[Push] Queue error:', err instanceof Error ? err.message : err);
    })
    .finally(() => {
      pendingPushPromises.delete(p);
    });
  pendingPushPromises.add(p);
}

export async function flushPendingPushes(timeoutMs = 9000): Promise<void> {
  if (pendingPushPromises.size === 0) return;
  const pending = Array.from(pendingPushPromises);
  await Promise.race([
    Promise.allSettled(pending),
    new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}
