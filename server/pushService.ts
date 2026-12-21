import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as webpush from 'web-push';
import { PushSubscriptionRecord } from '../shared/types.ts';

const DEFAULT_PUBLIC_VAPID_KEY =
  'BA8JuuW1HTJ38kNtC3ke1ne8wkbFEVnusYwyKMxYxehq2LcdWARrtm-QRjShIQ1qgelERt3z0VefF3QnIvJLf4o';

const DATA_DIR =
  process.env.DATA_DIR ||
  (process.env.VERCEL
    ? path.join('/tmp', 'callput-data')
    : path.resolve(process.cwd(), 'data'));
const SUBS_PATH = path.join(DATA_DIR, 'push_subscriptions.json');
const FIRESTORE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'rahulcallput';
const FIRESTORE_DATABASE_ID = process.env.FIREBASE_DATABASE_ID || 'call-put';

let subscriptions: Record<string, PushSubscriptionRecord> = {};
let loaded = false;
let vapidConfigured = false;
let cachedAccessToken: { token: string; expMs: number } | null = null;
const pendingPushPromises = new Set<Promise<unknown>>();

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
    process.env.VAPID_PUBLIC_KEY ||
    process.env.VITE_VAPID_PUBLIC_KEY ||
    DEFAULT_PUBLIC_VAPID_KEY
  ).trim();
}

function getPrivateVapidKey(): string {
  return (process.env.VAPID_PRIVATE_KEY || '').trim();
}

function getVapidSubject(): string {
  const s = (process.env.VAPID_SUBJECT || 'mailto:rahuljcombank@gmail.com').trim();
  return s.startsWith('mailto:') || s.startsWith('https://') ? s : `mailto:${s}`;
}

export function isPushConfigured(): boolean {
  return Boolean(getPublicVapidKey() && getPrivateVapidKey());
}

export function getMissingPushEnv(): string[] {
  const missing: string[] = [];
  if (!getPrivateVapidKey()) missing.push('VAPID_PRIVATE_KEY');
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    missing.push('FIREBASE_SERVICE_ACCOUNT_JSON');
  }
  return missing;
}

function ensureVapidReady(): boolean {
  if (vapidConfigured) return true;
  const pub = getPublicVapidKey();
  const priv = getPrivateVapidKey();
  if (!pub || !priv) return false;
  try {
    webpush.setVapidDetails(getVapidSubject(), pub, priv);
    vapidConfigured = true;
    return true;
  } catch (err) {
    console.warn(
      '[Push] Invalid VAPID configuration:',
      err instanceof Error ? err.message : err
    );
    return false;
  }
}

export function subscriptionIdFromEndpoint(endpoint: string): string {
  return crypto.createHash('sha256').update(endpoint).digest('hex').slice(0, 32);
}

/**
 * Server-side Firestore REST auth using FIREBASE_SERVICE_ACCOUNT_JSON
 * provided strictly via environment variables (never hardcoded in source).
 */
async function getGoogleServiceAccountAccessToken(): Promise<string | null> {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!rawJson) return null;
  if (cachedAccessToken && Date.now() < cachedAccessToken.expMs - 60_000) {
    return cachedAccessToken.token;
  }
  try {
    const sa = JSON.parse(rawJson) as {
      client_email?: string;
      private_key?: string;
      token_uri?: string;
    };
    if (!sa.client_email || !sa.private_key) return null;
    const nowSec = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString(
      'base64url'
    );
    const claim = Buffer.from(
      JSON.stringify({
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/datastore',
        aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
        exp: nowSec + 3600,
        iat: nowSec,
      })
    ).toString('base64url');
    const unsigned = `${header}.${claim}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(unsigned);
    signer.end();
    const signature = signer
      .sign(sa.private_key.replace(/\\n/g, '\n'))
      .toString('base64url');
    const res = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${unsigned}.${signature}`,
      }),
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!json.access_token) return null;
    cachedAccessToken = {
      token: json.access_token,
      expMs: Date.now() + (json.expires_in ?? 3600) * 1000,
    };
    return json.access_token;
  } catch {
    return null;
  }
}

function firestoreDocUrl(id: string): string {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    FIRESTORE_PROJECT_ID
  )}/databases/${encodeURIComponent(
    FIRESTORE_DATABASE_ID
  )}/documents/push_subscriptions/${encodeURIComponent(id)}`;
}

async function fetchSubscriptionsFromFirestore(): Promise<PushSubscriptionRecord[]> {
  const token = await getGoogleServiceAccountAccessToken();
  if (!token) return [];
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      FIRESTORE_PROJECT_ID
    )}/databases/${encodeURIComponent(
      FIRESTORE_DATABASE_ID
    )}/documents/push_subscriptions?pageSize=200`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];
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
      const auth = f.keys?.mapValue?.fields?.auth?.stringValue;
      if (!p256dh || !auth) continue;
      out.push({
        id: f.id?.stringValue || subscriptionIdFromEndpoint(f.endpoint.stringValue),
        endpoint: f.endpoint.stringValue,
        expirationTime: null,
        keys: { p256dh, auth },
        userEmail: f.userEmail?.stringValue,
        loginId: f.loginId?.stringValue,
        userAgent: f.userAgent?.stringValue,
        createdAt: Number(f.createdAt?.integerValue ?? Date.now()),
        updatedAt: Number(f.updatedAt?.integerValue ?? Date.now()),
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function writeSubscriptionToFirestore(rec: PushSubscriptionRecord): Promise<boolean> {
  const token = await getGoogleServiceAccountAccessToken();
  if (!token) return false;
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

    const res = await fetch(firestoreDocUrl(rec.id), {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fields }),
      signal: AbortSignal.timeout(5000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function deleteSubscriptionFromFirestore(id: string): Promise<void> {
  const token = await getGoogleServiceAccountAccessToken();
  if (!token) return;
  try {
    await fetch(firestoreDocUrl(id), {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(4500),
    });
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
}): Promise<{ record: PushSubscriptionRecord; firestoreSaved: boolean }> {
  const record = savePushSubscription(input);
  const firestoreSaved = process.env.FIREBASE_SERVICE_ACCOUNT_JSON
    ? await writeSubscriptionToFirestore(record)
    : false;
  return { record, firestoreSaved };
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
  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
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

  if (!oldRec && process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    const remote = await fetchSubscriptionsFromFirestore();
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

export function getPushStatus(): {
  configured: boolean;
  publicKey: string;
  subscriptionCount: number;
  firestoreSyncEnabled: boolean;
  missingEnv: string[];
} {
  loadSubscriptionsLocal();
  return {
    configured: isPushConfigured(),
    publicKey: getPublicVapidKey(),
    subscriptionCount: Object.keys(subscriptions).length,
    firestoreSyncEnabled: Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON),
    missingEnv: getMissingPushEnv(),
  };
}

export async function getPushStatusAsync(): Promise<{
  configured: boolean;
  publicKey: string;
  subscriptionCount: number;
  firestoreSyncEnabled: boolean;
  missingEnv: string[];
}> {
  loadSubscriptionsLocal();
  const map = new Map<string, PushSubscriptionRecord>();
  for (const r of Object.values(subscriptions)) {
    map.set(r.endpoint, r);
  }
  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    const remote = await fetchSubscriptionsFromFirestore();
    for (const r of remote) {
      map.set(r.endpoint, r);
    }
  }
  return {
    configured: isPushConfigured(),
    publicKey: getPublicVapidKey(),
    subscriptionCount: map.size,
    firestoreSyncEnabled: Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON),
    missingEnv: getMissingPushEnv(),
  };
}

async function deliverSingleNotification(
  sub: PushSubscriptionRecord,
  jsonBody: string
): Promise<'SENT' | 'REMOVED' | 'FAILED'> {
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
      return 'SENT';
    } catch (err: unknown) {
      const statusCode =
        err && typeof err === 'object' && 'statusCode' in err
          ? Number((err as { statusCode?: unknown }).statusCode)
          : 0;
      if (statusCode === 404 || statusCode === 410) {
        return 'REMOVED';
      }
      if (attempt === 0 && (statusCode === 429 || statusCode >= 500 || statusCode === 0)) {
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }
      console.warn(
        `[Push] Delivery failed (HTTP ${statusCode || 'ERR'}) for ${sub.id.slice(0, 8)}`
      );
      return 'FAILED';
    }
  }
  return 'FAILED';
}

export async function sendPushToAll(payload: {
  title: string;
  body: string;
  tag?: string;
  url?: string;
  data?: Record<string, unknown>;
}): Promise<{
  sent: number;
  failed: number;
  removed: number;
  subscriptionCount: number;
  configured: boolean;
  firestoreSyncEnabled: boolean;
  missingEnv: string[];
}> {
  loadSubscriptionsLocal();
  const firestoreSyncEnabled = Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
  const missingEnv = getMissingPushEnv();

  if (!ensureVapidReady()) {
    return {
      sent: 0,
      failed: 0,
      removed: 0,
      subscriptionCount: Object.keys(subscriptions).length,
      configured: false,
      firestoreSyncEnabled,
      missingEnv,
    };
  }

  const targetsMap = new Map<string, PushSubscriptionRecord>();
  for (const rec of Object.values(subscriptions)) {
    targetsMap.set(rec.endpoint, rec);
  }
  if (firestoreSyncEnabled) {
    const remote = await fetchSubscriptionsFromFirestore();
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
      subscriptionCount: 0,
      configured: true,
      firestoreSyncEnabled,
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

  await Promise.allSettled(
    targets.map(async (sub) => {
      const outcome = await deliverSingleNotification(sub, jsonBody);
      if (outcome === 'SENT') {
        sent += 1;
      } else if (outcome === 'REMOVED') {
        delete subscriptions[sub.id];
        removedIds.push(sub.id);
        removed += 1;
      } else {
        failed += 1;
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
    subscriptionCount: targets.length - removed,
    configured: true,
    firestoreSyncEnabled,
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

export async function flushPendingPushes(timeoutMs = 8000): Promise<void> {
  if (pendingPushPromises.size === 0) return;
  const pending = Array.from(pendingPushPromises);
  await Promise.race([
    Promise.allSettled(pending),
    new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}
