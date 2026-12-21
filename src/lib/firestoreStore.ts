import {
  collection,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  DailyPositionRow,
  DashboardSnapshot,
  LifetimeBestSummary,
  MassageEntry,
  ModuleSettings,
  PushSubscriptionRecord,
  TradeSignal,
} from '../../shared/types';
import { emailToDocId, isAllowedGoogleEmail, normalizeEmail } from '../../shared/authAllowlist';
import { isContractOverResult, isOpenForTipsTab } from '../../shared/tipsRules';
import { auth, db } from './firebase';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string
): void {
  const errMessage = error instanceof Error ? error.message : String(error);
  console.warn('[Firestore]', {
    operationType,
    path,
    uid: auth.currentUser?.uid ?? null,
    email: auth.currentUser?.email ?? null,
    error: errMessage,
  });
}

function stripUndefined<T>(value: T): T {
  if (value === null || value === undefined || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v !== undefined) {
      out[k] = stripUndefined(v);
    }
  }
  return out as T;
}

function hasAuthorizedFirebaseUser(): boolean {
  const user = auth.currentUser;
  return Boolean(user && user.email && isAllowedGoogleEmail(user.email));
}

export async function testFirestoreConnection(): Promise<boolean> {
  if (!hasAuthorizedFirebaseUser()) return false;
  try {
    await getDoc(doc(db, 'app_state', 'meta'));
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'app_state/meta');
    return false;
  }
}

export async function upsertAllowedUserProfile(): Promise<void> {
  if (!hasAuthorizedFirebaseUser()) return;
  const user = auth.currentUser!;
  const email = normalizeEmail(user.email);
  const path = `allowed_users/${emailToDocId(email)}`;
  try {
    await setDoc(
      doc(db, 'allowed_users', emailToDocId(email)),
      stripUndefined({
        email,
        displayName: user.displayName || email.split('@')[0],
        photoURL: user.photoURL || null,
        uid: user.uid,
        lastSignInAt: Date.now(),
        updatedAt: serverTimestamp(),
      }),
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function savePushSubscriptionToFirestore(
  sub: PushSubscriptionRecord
): Promise<boolean> {
  if (!hasAuthorizedFirebaseUser()) return false;
  const path = `push_subscriptions/${sub.id}`;
  try {
    await setDoc(
      doc(db, 'push_subscriptions', sub.id),
      stripUndefined({
        ...sub,
        userEmail: normalizeEmail(auth.currentUser?.email || sub.userEmail || ''),
        uid: auth.currentUser?.uid ?? null,
        updatedAt: Date.now(),
      }),
      { merge: true }
    );
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    return false;
  }
}

export interface FirestoreHydrationBundle {
  settings?: ModuleSettings;
  openSignals?: TradeSignal[];
  contractOverSignals?: TradeSignal[];
  dailyArchive?: Record<string, DailyPositionRow>;
  massages?: MassageEntry[];
  lifetime?: {
    recordedIds: string[];
    stats: Record<string, unknown>;
    lastUpdatedDate: string;
  };
}

export async function loadFirestoreBundle(): Promise<FirestoreHydrationBundle | null> {
  if (!hasAuthorizedFirebaseUser()) return null;
  try {
    const [settingsSnap, signalsSnap, dailySnap, massagesSnap, lifetimeSnap] =
      await Promise.all([
        getDoc(doc(db, 'app_state', 'settings')),
        getDocs(collection(db, 'signals')),
        getDocs(collection(db, 'daily_positions')),
        getDocs(collection(db, 'massages')),
        getDoc(doc(db, 'app_state', 'lifetime')),
      ]);

    const openSignals: TradeSignal[] = [];
    const contractOverSignals: TradeSignal[] = [];
    signalsSnap.forEach((d) => {
      const s = d.data() as TradeSignal;
      if (!s?.id) return;
      if (isContractOverResult(s.result)) contractOverSignals.push(s);
      else if (isOpenForTipsTab(s)) openSignals.push(s);
    });

    const dailyArchive: Record<string, DailyPositionRow> = {};
    dailySnap.forEach((d) => {
      const row = d.data() as DailyPositionRow;
      if (row?.date) dailyArchive[row.date] = row;
    });

    const massages: MassageEntry[] = [];
    massagesSnap.forEach((d) => {
      const m = d.data() as MassageEntry;
      if (m?.id) massages.push(m);
    });

    const settingsData = settingsSnap.exists()
      ? (settingsSnap.data()?.value as ModuleSettings | undefined)
      : undefined;

    const lifetimeData = lifetimeSnap.exists()
      ? (lifetimeSnap.data() as { value?: LifetimeBestSummary; lastUpdatedDate?: string })
      : undefined;

    const statsMap: Record<string, unknown> = {};
    if (lifetimeData?.value) {
      for (const r of [...(lifetimeData.value.ind1Ranking ?? []), ...(lifetimeData.value.ind2Ranking ?? [])]) {
        statsMap[`${r.signalType}::${r.scriptId}`] = r;
      }
    }

    return {
      settings: settingsData,
      openSignals,
      contractOverSignals,
      dailyArchive,
      massages,
      lifetime: lifetimeData?.value
        ? {
            recordedIds: contractOverSignals.map((s) => s.id),
            stats: statsMap,
            lastUpdatedDate: lifetimeData.value.lastUpdatedDate,
          }
        : undefined,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'bundle');
    return null;
  }
}

let lastSyncSignature = '';
let lastSyncAtMs = 0;

function computeSyncSignature(snapshot: DashboardSnapshot): string {
  const openIds = snapshot.openSignals.map((s) => `${s.id}:${s.t1Hit ? 1 : 0}:${s.pinned ? 1 : 0}:${s.result}`).join(',');
  const closedIds = snapshot.contractOverSignals.slice(0, 40).map((s) => s.id).join(',');
  const msgIds = snapshot.massages.slice(0, 30).map((m) => m.id).join(',');
  const settingsHash = JSON.stringify({
    feed: snapshot.feedMode,
    ind1: snapshot.settings.aiDigital.enabled,
    minChance: snapshot.settings.execution.minChanceThreshold,
    scripts: snapshot.settings.scripts.length,
  });
  return `${openIds}|${closedIds}|${msgIds}|${settingsHash}`;
}

export async function syncSnapshotToFirestore(
  snapshot: DashboardSnapshot,
  force = false
): Promise<boolean> {
  if (!hasAuthorizedFirebaseUser()) return false;
  const now = Date.now();
  const sig = computeSyncSignature(snapshot);
  if (!force && (sig === lastSyncSignature || now - lastSyncAtMs < 2000)) {
    return false;
  }

  lastSyncSignature = sig;
  lastSyncAtMs = now;

  try {
    const batch = writeBatch(db);
    const updatedBy = normalizeEmail(auth.currentUser?.email);

    batch.set(
      doc(db, 'app_state', 'meta'),
      {
        updatedAtMs: now,
        updatedBy,
        feedMode: snapshot.feedMode,
        openCount: snapshot.openSignals.length,
        closedCount: snapshot.contractOverSignals.length,
        dataSourceLabel: snapshot.dataSourceLabel,
      },
      { merge: true }
    );

    batch.set(
      doc(db, 'app_state', 'settings'),
      stripUndefined({
        value: snapshot.settings,
        updatedAtMs: now,
        updatedBy,
      })
    );

    batch.set(
      doc(db, 'app_state', 'lifetime'),
      stripUndefined({
        value: snapshot.lifetimeBest,
        updatedAtMs: now,
        updatedBy,
      })
    );

    const allSignals = [...snapshot.openSignals, ...snapshot.contractOverSignals.slice(0, 60)];
    for (const signal of allSignals) {
      batch.set(
        doc(db, 'signals', signal.id),
        stripUndefined({ ...signal, syncedAtMs: now }),
        { merge: true }
      );
    }

    for (const row of snapshot.dailyPositions.slice(0, 45)) {
      batch.set(
        doc(db, 'daily_positions', row.sortKey),
        stripUndefined({ ...row, syncedAtMs: now }),
        { merge: true }
      );
    }

    for (const msg of snapshot.massages.slice(0, 40)) {
      batch.set(
        doc(db, 'massages', msg.id),
        stripUndefined({ ...msg, syncedAtMs: now }),
        { merge: true }
      );
    }

    await batch.commit();
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'sync_snapshot');
    return false;
  }
}
