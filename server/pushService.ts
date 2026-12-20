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
  return (process.env.VAPID_PUBLIC_KEY || process.env.VITE_VAPID_PUBLIC_KEY || DEFAULT_PUBLIC_VAPID_KEY).trim();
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
    console.warn('[Push] Invalid VAPID configuration:', err instanceof Error ? err.message : err);
    return false;
  }
}

export function subscriptionIdFromEndpoint(endpoint: string): string {
  return crypto.createHash('sha256').update(endpoint).digest('hex').slice(0, 32);
}

/**
 * Optional server-side Firestore REST sync when FIREBASE_SERVICE_ACCOUNT_JSON
 * is provided ONLY via environment variables (never hardcoded in source).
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
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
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
    const signature = signer.sign(sa.private_key.replace(/\\n/g, '\n')).toString('base64url');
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
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      documents?: Array<{
        name?: string;
        fields?: Record<string, { stringValue?: string; integerValue?: string; mapValue?: { fields?: Record<string, { stringValue?: string }> } }>;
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

export function removePushSubscription(endpoint: string): boolean {
  loadSubscriptionsLocal();
  const id = subscriptionIdFromEndpoint(endpoint);
  if (!subscriptions[id]) return false;
  delete subscriptions[id];
  saveSubscriptionsLocal();
  return true;
}

export function getPushStatus(): {
  configured: boolean;
  publicKey: string;
  subscriptionCount: number;
  firestoreSyncEnabled: boolean;
} {
  loadSubscriptionsLocal();
  return {
    configured: isPushConfigured(),
    publicKey: getPublicVapidKey(),
    subscriptionCount: Object.keys(subscriptions).length,
    firestoreSyncEnabled: Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON),
  };
}

export async function sendPushToAll(payload: {
  title: string;
  body: string;
  tag?: string;
  url?: string;
  data?: Record<string, unknown>;
}): Promise<{ sent: number; failed: number; removed: number; configured: boolean }> {
  loadSubscriptionsLocal();
  if (!ensureVapidReady()) {
    return { sent: 0, failed: 0, removed: 0, configured: false };
  }

  const targetsMap = new Map<string, PushSubscriptionRecord>();
  for (const rec of Object.values(subscriptions)) {
    targetsMap.set(rec.endpoint, rec);
  }
  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    const remote = await fetchSubscriptionsFromFirestore();
    for (const rec of remote) {
      targetsMap.set(rec.endpoint, rec);
    }
  }

  const targets = Array.from(targetsMap.values());
  if (targets.length === 0) {
    return { sent: 0, failed: 0, removed: 0, configured: true };
  }

  const jsonBody = JSON.stringify({
    title: payload.title,
    body: payload.body,
    tag: payload.tag || 'callput-signal',
    url: payload.url || '/',
    icon: '/logo.jpg',
    badge: '/logo.jpg',
    timestamp: Date.now(),
    data: payload.data || {},
  });

  let sent = 0;
  let failed = 0;
  let removed = 0;

  await Promise.allSettled(
    targets.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            expirationTime: sub.expirationTime,
            keys: sub.keys,
          },
          jsonBody,
          { TTL: 3600, urgency: 'high' }
        );
        sent += 1;
      } catch (err: unknown) {
        const statusCode =
          err && typeof err === 'object' && 'statusCode' in err
            ? Number((err as { statusCode?: unknown }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          delete subscriptions[sub.id];
          removed += 1;
        } else {
          failed += 1;
        }
      }
    })
  );

  if (removed > 0) {
    saveSubscriptionsLocal();
  }
  return { sent, failed, removed, configured: true };
}
