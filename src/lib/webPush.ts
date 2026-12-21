import { PushSubscriptionRecord } from '../../shared/types';
import { DEFAULT_PUBLIC_VAPID_KEY } from './firebaseConfig';
import { savePushSubscriptionToFirestore } from './firestoreStore';

export type PushSupportState = 'supported' | 'unsupported' | 'denied';

export interface PushDiagnosticsClient {
  publicKey: string;
  configured: boolean;
  subscriptionCount: number;
  firestoreSyncEnabled: boolean;
  firestoreConnected: boolean;
  firestoreError: string | null;
  vapidKeypairValid: boolean;
  vapidError: string | null;
  missingEnv: string[];
}

export interface PushTestResult {
  ok: boolean;
  sent?: number;
  failed?: number;
  removed?: number;
  subscriptionCount?: number;
  configured?: boolean;
  firestoreSyncEnabled?: boolean;
  firestoreConnected?: boolean;
  firestoreError?: string | null;
  vapidKeypairValid?: boolean;
  vapidError?: string | null;
  missingEnv?: string[];
  errorDetails?: string[];
  error?: string;
}

export function getPushSupportState(): PushSupportState {
  if (
    typeof window === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window) ||
    !('Notification' in window)
  ) {
    return 'unsupported';
  }
  if (Notification.permission === 'denied') return 'denied';
  return 'supported';
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function applicationKeysMatch(
  existing: ArrayBuffer | null,
  expected: Uint8Array<ArrayBuffer>
): boolean {
  if (!existing) return false;
  const bytes = new Uint8Array(existing);
  if (bytes.length !== expected.length) return false;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] !== expected[i]) return false;
  }
  return true;
}

export async function registerAppServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    if (reg.waiting) {
      reg.waiting.postMessage({ type: 'SKIP_WAITING' });
    }
    void reg.update().catch(() => {});
    return reg;
  } catch (err) {
    console.warn('[Push] Service worker registration failed:', err);
    return null;
  }
}

export async function getExistingPushSubscription(): Promise<PushSubscription | null> {
  if (getPushSupportState() !== 'supported') return null;
  try {
    const reg = await navigator.serviceWorker.ready;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function fetchPushDiagnostics(
  apiBase: string,
  refresh = false,
  fallbackPublicKey?: string
): Promise<PushDiagnosticsClient> {
  const defaults: PushDiagnosticsClient = {
    publicKey: fallbackPublicKey || DEFAULT_PUBLIC_VAPID_KEY,
    configured: false,
    subscriptionCount: 0,
    firestoreSyncEnabled: false,
    firestoreConnected: false,
    firestoreError: null,
    vapidKeypairValid: false,
    vapidError: null,
    missingEnv: [],
  };
  try {
    const qs = refresh ? '?refresh=1' : '';
    const cfgRes = await fetch(`${apiBase}/api/push/config${qs}`);
    if (!cfgRes.ok) {
      return { ...defaults, vapidError: `Diagnostics endpoint returned HTTP ${cfgRes.status}` };
    }
    const cfg = (await cfgRes.json()) as Partial<PushDiagnosticsClient>;
    return {
      publicKey: cfg.publicKey || defaults.publicKey,
      configured: Boolean(cfg.configured),
      subscriptionCount: typeof cfg.subscriptionCount === 'number' ? cfg.subscriptionCount : 0,
      firestoreSyncEnabled: Boolean(cfg.firestoreSyncEnabled),
      firestoreConnected: Boolean(cfg.firestoreConnected),
      firestoreError: cfg.firestoreError ?? null,
      vapidKeypairValid: Boolean(cfg.vapidKeypairValid ?? cfg.configured),
      vapidError: cfg.vapidError ?? null,
      missingEnv: Array.isArray(cfg.missingEnv) ? cfg.missingEnv : [],
    };
  } catch (err) {
    return {
      ...defaults,
      vapidError: err instanceof Error ? err.message : 'Network error loading push config',
    };
  }
}

async function fetchPushServerConfig(
  apiBase: string,
  fallbackPublicKey?: string
): Promise<PushDiagnosticsClient> {
  return fetchPushDiagnostics(apiBase, false, fallbackPublicKey);
}

export async function subscribeToWebPush(opts: {
  apiBase: string;
  authToken: string;
  publicKey?: string;
}): Promise<{
  ok: boolean;
  error?: string;
  record?: PushSubscriptionRecord;
  serverConfigured?: boolean;
  firestoreSaved?: boolean;
  firestoreError?: string | null;
  vapidError?: string | null;
  missingEnv?: string[];
}> {
  const state = getPushSupportState();
  if (state === 'unsupported') {
    return {
      ok: false,
      error: 'Web Push requires HTTPS and a supported browser (on iOS, Add to Home Screen first).',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return { ok: false, error: 'Notification permission was denied in browser settings.' };
  }

  const reg = (await registerAppServiceWorker()) || (await navigator.serviceWorker.ready);
  if (!reg) {
    return { ok: false, error: 'Could not register background service worker.' };
  }

  const cfg = await fetchPushServerConfig(opts.apiBase, opts.publicKey);
  const expectedKeyBytes = urlBase64ToUint8Array(cfg.publicKey);

  let sub = await reg.pushManager.getSubscription();
  if (sub && !applicationKeysMatch(sub.options?.applicationServerKey ?? null, expectedKeyBytes)) {
    await sub.unsubscribe().catch(() => false);
    sub = null;
  }
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: expectedKeyBytes,
    });
  }

  const json = sub.toJSON();
  const keys = {
    p256dh: json.keys?.p256dh || '',
    auth: json.keys?.auth || '',
  };

  const res = await fetch(`${opts.apiBase}/api/push/subscribe`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${opts.authToken}`,
    },
    body: JSON.stringify({
      endpoint: sub.endpoint,
      expirationTime: sub.expirationTime,
      keys,
    }),
  });

  if (!res.ok) {
    return { ok: false, error: 'Failed to save push subscription on server.' };
  }
  const data = (await res.json()) as {
    subscription?: PushSubscriptionRecord;
    firestoreSaved?: boolean;
    firestoreError?: string | null;
    status?: Partial<PushDiagnosticsClient>;
  };
  let firestoreSaved = Boolean(data.firestoreSaved);
  if (data.subscription) {
    const clientSaved = await savePushSubscriptionToFirestore(data.subscription);
    firestoreSaved = firestoreSaved || clientSaved;
  }

  return {
    ok: true,
    record: data.subscription,
    serverConfigured: Boolean(data.status?.configured ?? cfg.configured),
    firestoreSaved,
    firestoreError: data.firestoreError ?? data.status?.firestoreError ?? cfg.firestoreError ?? null,
    vapidError: data.status?.vapidError ?? cfg.vapidError ?? null,
    missingEnv: data.status?.missingEnv ?? cfg.missingEnv,
  };
}

/**
 * Silently re-syncs this device's push subscription whenever the user is signed in
 * and browser notification permission is already granted (handles new domain, cleared /tmp, or VAPID key rotation).
 */
export async function syncExistingPushSubscription(opts: {
  apiBase: string;
  authToken: string;
}): Promise<boolean> {
  if (getPushSupportState() !== 'supported') return false;
  if (Notification.permission !== 'granted') return false;
  try {
    const reg = (await registerAppServiceWorker()) || (await navigator.serviceWorker.ready);
    if (!reg) return false;
    const cfg = await fetchPushServerConfig(opts.apiBase);
    const expectedKeyBytes = urlBase64ToUint8Array(cfg.publicKey);
    let sub = await reg.pushManager.getSubscription();
    if (sub && !applicationKeysMatch(sub.options?.applicationServerKey ?? null, expectedKeyBytes)) {
      await sub.unsubscribe().catch(() => false);
      sub = null;
    }
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: expectedKeyBytes,
      });
    }
    const json = sub.toJSON();
    const res = await fetch(`${opts.apiBase}/api/push/subscribe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${opts.authToken}`,
      },
      body: JSON.stringify({
        endpoint: sub.endpoint,
        expirationTime: sub.expirationTime,
        keys: {
          p256dh: json.keys?.p256dh || '',
          auth: json.keys?.auth || '',
        },
      }),
    });
    if (!res.ok) {
      console.warn(`[Push] Device sync failed with HTTP ${res.status}`);
      return false;
    }
    const data = (await res.json()) as {
      subscription?: PushSubscriptionRecord;
      firestoreSaved?: boolean;
      firestoreError?: string | null;
    };
    if (data.firestoreError) {
      console.warn('[Push] Firestore sync warning:', data.firestoreError);
    }
    if (data.subscription) {
      void savePushSubscriptionToFirestore(data.subscription);
    }
    return true;
  } catch (err) {
    console.warn('[Push] Device sync error:', err instanceof Error ? err.message : err);
    return false;
  }
}

export async function unsubscribeFromWebPush(opts: {
  apiBase: string;
  authToken: string;
}): Promise<boolean> {
  const sub = await getExistingPushSubscription();
  if (!sub) return true;
  const endpoint = sub.endpoint;
  try {
    await fetch(`${opts.apiBase}/api/push/unsubscribe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${opts.authToken}`,
      },
      body: JSON.stringify({ endpoint }),
    });
  } catch {
    // continue local unsubscribe
  }
  return await sub.unsubscribe().catch(() => false);
}

export async function sendTestWebPush(opts: {
  apiBase: string;
  authToken: string;
}): Promise<PushTestResult> {
  try {
    const res = await fetch(`${opts.apiBase}/api/push/test`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${opts.authToken}`,
      },
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    return (await res.json()) as PushTestResult;
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}

const NOTIF_DEDUP_KEY = 'rcpm_notif_tags_v1';
const NOTIF_DEDUP_TTL_MS = 10 * 60 * 1000;
const memoryShownTags = new Map<string, number>();

function markNotificationTagShown(tag: string): boolean {
  const now = Date.now();
  // Prune expired tags
  for (const [k, ts] of memoryShownTags.entries()) {
    if (now - ts > NOTIF_DEDUP_TTL_MS) memoryShownTags.delete(k);
  }
  try {
    const raw = localStorage.getItem(NOTIF_DEDUP_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, number>;
      for (const [k, ts] of Object.entries(parsed)) {
        if (typeof ts === 'number' && now - ts <= NOTIF_DEDUP_TTL_MS) {
          if (!memoryShownTags.has(k)) memoryShownTags.set(k, ts);
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  if (memoryShownTags.has(tag)) return false;
  memoryShownTags.set(tag, now);
  try {
    const obj: Record<string, number> = {};
    for (const [k, ts] of memoryShownTags.entries()) obj[k] = ts;
    localStorage.setItem(NOTIF_DEDUP_KEY, JSON.stringify(obj));
  } catch {
    // ignore storage errors
  }
  return true;
}

/**
 * Displays a real OS/device notification on mobile (Android Chrome/PWA) and desktop
 * whenever Notification permission is granted — works even when VAPID_PRIVATE_KEY isn't
 * configured yet and when the app runs on Vercel HTTP polling.
 * Deduplicated by `tag` so it never double-fires alongside background Web Push.
 */
export async function showLocalSignalNotification(opts: {
  title: string;
  body: string;
  tag: string;
  url?: string;
}): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;
  if (!markNotificationTagShown(opts.tag)) return false;

  const targetUrl = opts.url || '/tips';
  const notifOptions: NotificationOptions & {
    renotify?: boolean;
    vibrate?: number[];
  } = {
    body: opts.body,
    icon: '/logo.jpg',
    badge: '/logo.jpg',
    tag: opts.tag,
    renotify: false,
    requireInteraction: true,
    vibrate: [200, 100, 200, 100, 300],
    data: { url: targetUrl },
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg =
        (await navigator.serviceWorker.getRegistration('/')) ||
        (await navigator.serviceWorker.ready.catch(() => undefined));
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(opts.title, notifOptions);
        return true;
      }
    }
  } catch {
    // fall through to window Notification fallback
  }

  try {
    const n = new Notification(opts.title, {
      body: opts.body,
      icon: '/logo.jpg',
      tag: opts.tag,
    });
    n.onclick = () => {
      window.focus();
      if (targetUrl && window.location.pathname !== targetUrl) {
        window.history.pushState({}, '', targetUrl);
        window.dispatchEvent(new PopStateEvent('popstate'));
      }
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}
