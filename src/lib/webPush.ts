import { PushSubscriptionRecord } from '../../shared/types';
import { DEFAULT_PUBLIC_VAPID_KEY } from './firebaseConfig';
import { savePushSubscriptionToFirestore } from './firestoreStore';

export type PushSupportState = 'supported' | 'unsupported' | 'denied';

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

export async function registerAppServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    return await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  } catch {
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

export async function subscribeToWebPush(opts: {
  apiBase: string;
  authToken: string;
  publicKey?: string;
}): Promise<{ ok: boolean; error?: string; record?: PushSubscriptionRecord; serverConfigured?: boolean }> {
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

  let publicKey = opts.publicKey || DEFAULT_PUBLIC_VAPID_KEY;
  let serverConfigured = false;
  try {
    const cfgRes = await fetch(`${opts.apiBase}/api/push/config`);
    if (cfgRes.ok) {
      const cfg = (await cfgRes.json()) as { publicKey?: string; configured?: boolean };
      if (cfg.publicKey) publicKey = cfg.publicKey;
      serverConfigured = Boolean(cfg.configured);
    }
  } catch {
    // keep default public key
  }

  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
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
    status?: { configured?: boolean };
  };
  if (data.subscription) {
    await savePushSubscriptionToFirestore(data.subscription);
  }

  return {
    ok: true,
    record: data.subscription,
    serverConfigured: Boolean(data.status?.configured ?? serverConfigured),
  };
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
}): Promise<{ ok: boolean; sent?: number; configured?: boolean; error?: string }> {
  try {
    const res = await fetch(`${opts.apiBase}/api/push/test`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${opts.authToken}`,
      },
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    return (await res.json()) as { ok: boolean; sent?: number; configured?: boolean };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}
