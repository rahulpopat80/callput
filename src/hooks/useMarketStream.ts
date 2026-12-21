import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccuracyMetrics,
  DashboardSnapshot,
  HeavyweightBreadth,
  McxSessionStatus,
  ModuleSettings,
  SignalEventPacket,
  TickUpdatePacket,
  TickerQuote,
  TradeSignal,
} from '../../shared/types';
import {
  isContractOverResult,
  isOpenForTipsTab,
  sortTipsSignals,
} from '../../shared/tipsRules';
import {
  mergeOpenSignalsStable,
  reconcileTickOpenSignals,
} from '../../shared/signalReconcile';
import { isDdMmmYyyyTradingDay } from '../../shared/marketHolidays';
import { showLocalSignalNotification } from '../lib/webPush';
import { playAlertChime } from '../utils/format';
import { authFetch, wsUrl } from '../utils/auth';

const OPEN_SIGNALS_CACHE_KEY = 'rcpm_open_signals_v8';
const SEEN_EVENTS_CACHE_KEY = 'rcpm_seen_events_v1';

function loadCachedOpenSignals(): TradeSignal[] {
  try {
    const raw = localStorage.getItem(OPEN_SIGNALS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (s: TradeSignal) =>
        s &&
        s.id &&
        isOpenForTipsTab(s) &&
        (!s.expDate || isDdMmmYyyyTradingDay(s.expDate))
    );
  } catch {
    return [];
  }
}

function saveCachedOpenSignals(list: readonly TradeSignal[]): void {
  try {
    localStorage.setItem(OPEN_SIGNALS_CACHE_KEY, JSON.stringify(list));
  } catch {
    // ignore quota errors
  }
}

function loadSeenEventIds(): Set<string> {
  try {
    const raw = localStorage.getItem(SEEN_EVENTS_CACHE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.slice(0, 200)) : new Set();
  } catch {
    return new Set();
  }
}

function saveSeenEventIds(ids: Set<string>): void {
  try {
    const arr = Array.from(ids).slice(-200);
    localStorage.setItem(SEEN_EVENTS_CACHE_KEY, JSON.stringify(arr));
  } catch {
    // ignore storage errors
  }
}

export interface ToastItem {
  id: string;
  kind: 'NEW' | 'WIN' | 'SL' | 'INFO';
  title: string;
  message: string;
  signal?: TradeSignal;
  timestamp: number;
}

export function useMarketStream(authToken: string | null) {
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [ticksPerSec, setTicksPerSec] = useState(0);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const soundEnabledRef = useRef(true);
  const tickCounterRef = useRef(0);
  const snapshotSeqRef = useRef(0);
  const lastBgSnapshotMsRef = useRef(0);
  const pinInFlightRef = useRef(false);
  const seenEventIdsRef = useRef<Set<string>>(loadSeenEventIds());

  const pushToast = useCallback((item: Omit<ToastItem, 'id' | 'timestamp'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [{ ...item, id, timestamp: Date.now() }, ...prev].slice(0, 6));
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 8500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const handleIncomingSignalEvent = useCallback(
    (evt: {
      eventId: string;
      type: 'NEW_SIGNAL' | 'SIGNAL_CLOSED' | 'SIGNAL_UPDATED';
      signal?: TradeSignal;
      alertTitle?: string;
      alertMessage?: string;
    }, onRefreshNeeded?: () => void) => {
      if (seenEventIdsRef.current.has(evt.eventId)) return;
      seenEventIdsRef.current.add(evt.eventId);
      saveSeenEventIds(seenEventIdsRef.current);

      const targetUrl = evt.signal?.scriptId
        ? `/chart/${encodeURIComponent(evt.signal.scriptId)}?signal=${encodeURIComponent(evt.signal.id)}`
        : '/tips';
      const notifTag = evt.signal ? `sig-${evt.signal.id}-${evt.type}` : evt.eventId;

      if (evt.type === 'NEW_SIGNAL' && evt.signal) {
        const newSig = evt.signal;
        if (newSig.expDate && !isDdMmmYyyyTradingDay(newSig.expDate)) return;
        const dedupKey = (s: { scriptId?: string; scriptName?: string; date?: string; time?: string; entry: number }) =>
          `${String(s.scriptId || s.scriptName || '').trim().toUpperCase().replace(/\s+/g, '')}|${String(s.date || '').trim()}|${String(s.time || '').trim().toUpperCase().replace(/\s+/g, ' ')}|${Number(s.entry).toFixed(2)}`;
        const newKey = dedupKey(newSig);
        setSnapshot((prev) => {
          if (!prev) return prev;
          if (
            prev.openSignals.some((s) => s.id === newSig.id || dedupKey(s) === newKey) ||
            prev.contractOverSignals.some((s) => s.id === newSig.id || dedupKey(s) === newKey)
          ) {
            return prev;
          }
          const nextOpen = sortTipsSignals([newSig, ...prev.openSignals].filter(isOpenForTipsTab));
          saveCachedOpenSignals(nextOpen);
          return { ...prev, openSignals: nextOpen };
        });
        const title = evt.alertTitle || `New ${newSig.callPut} Signal: ${newSig.scriptName}`;
        const message = evt.alertMessage || `Entry ₹${newSig.entry} | Tgt1 ₹${newSig.target1}`;
        if (soundEnabledRef.current) playAlertChime('NEW');
        pushToast({ kind: 'NEW', title, message, signal: newSig });
        void showLocalSignalNotification({ title, body: message, tag: notifTag, url: targetUrl });
      } else if (evt.type === 'SIGNAL_UPDATED' && evt.signal) {
        const updatedSig = evt.signal;
        setSnapshot((prev) => {
          if (!prev) return prev;
          const nextOpen = sortTipsSignals(
            prev.openSignals.map((s) =>
              s.id === updatedSig.id ? { ...s, ...updatedSig, t1Hit: true } : s
            )
          );
          saveCachedOpenSignals(nextOpen);
          return { ...prev, openSignals: nextOpen };
        });
        const title = evt.alertTitle || `Target 1 Hit • ${updatedSig.scriptName}`;
        const message = evt.alertMessage || `Hold for Target-2 ₹${updatedSig.target2}`;
        if (soundEnabledRef.current) playAlertChime('WIN');
        pushToast({ kind: 'WIN', title, message, signal: updatedSig });
        void showLocalSignalNotification({ title, body: message, tag: notifTag, url: targetUrl });
      } else if (evt.type === 'SIGNAL_CLOSED' && evt.signal) {
        const closedSig = evt.signal;
        const isWin = closedSig.result !== 'SL Hit';
        const title = evt.alertTitle || `${closedSig.result} • ${closedSig.scriptName}`;
        const message = evt.alertMessage || `Moved to CONTRACT OVER`;
        setSnapshot((prev) => {
          if (!prev) return prev;
          const nextOpen = prev.openSignals.filter((s) => s.id !== closedSig.id);
          const nextOver = prev.contractOverSignals.some((s) => s.id === closedSig.id)
            ? prev.contractOverSignals
            : [closedSig, ...prev.contractOverSignals];
          saveCachedOpenSignals(nextOpen);
          return { ...prev, openSignals: nextOpen, contractOverSignals: nextOver };
        });
        onRefreshNeeded?.();
        if (soundEnabledRef.current) playAlertChime(isWin ? 'WIN' : 'SL');
        pushToast({ kind: isWin ? 'WIN' : 'SL', title, message, signal: closedSig });
        void showLocalSignalNotification({ title, body: message, tag: notifTag, url: '/over' });
      }
    },
    [pushToast]
  );

  const fetchSnapshot = useCallback(async (authoritative = false) => {
    if (!authToken) return;
    const mySeq = ++snapshotSeqRef.current;
    try {
      const res = await authFetch('/api/snapshot');
      if (res.ok && mySeq === snapshotSeqRef.current) {
        const data = (await res.json()) as DashboardSnapshot;
        setSnapshot((prev) => {
          const validOver = data.contractOverSignals.filter(
            (s) => isContractOverResult(s.result) && (!s.expDate || isDdMmmYyyyTradingDay(s.expDate))
          );
          const validIncomingOpen = data.openSignals.filter(
            (s) => isOpenForTipsTab(s) && (!s.expDate || isDdMmmYyyyTradingDay(s.expDate))
          );
          const baseOpen = prev ? prev.openSignals : loadCachedOpenSignals();
          const mergedOpen = mergeOpenSignalsStable(
            baseOpen,
            validIncomingOpen,
            validOver,
            authoritative
          );
          saveCachedOpenSignals(mergedOpen);
          return {
            ...data,
            openSignals: mergedOpen,
            contractOverSignals: validOver,
          };
        });
        soundEnabledRef.current = data.settings.execution.soundEnabled;
      }
    } catch {
      // handled by WS / polling retry
    }
  }, [authToken]);

  useEffect(() => {
    const hzTimer = setInterval(() => {
      const count = tickCounterRef.current;
      tickCounterRef.current = 0;
      setTicksPerSec(count);
    }, 1000);
    return () => clearInterval(hzTimer);
  }, []);

  useEffect(() => {
    if (!authToken) {
      setSnapshot(null);
      setConnected(false);
      return;
    }

    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    let pollingActive = false;
    let pollingInFlight = false;
    let unmounted = false;

    const applyTickBatch = (msg: TickUpdatePacket) => {
      tickCounterRef.current += 1;
      let needsSnapshotRefresh = false;
      setSnapshot((prev) => {
        if (!prev) {
          needsSnapshotRefresh = true;
          return prev;
        }
        const reconciled = reconcileTickOpenSignals(prev.openSignals, msg.signalUpdates);
        if (reconciled.hasMismatch) {
          needsSnapshotRefresh = true;
        }

        saveCachedOpenSignals(reconciled.nextOpen);
        return {
          ...prev,
          tickers: msg.tickers as TickerQuote[],
          openSignals: reconciled.nextOpen,
          accuracy: msg.accuracy as AccuracyMetrics,
          accuracyInd1: msg.accuracyInd1 as AccuracyMetrics,
          accuracyInd2: msg.accuracyInd2 as AccuracyMetrics,
          mcxStatus: msg.mcxStatus as McxSessionStatus,
          tradingStatus: msg.tradingStatus ?? prev.tradingStatus,
          breadth: msg.breadth as HeavyweightBreadth[],
          optionDepth: msg.optionDepth ?? prev.optionDepth,
          serverTimeMs: msg.serverTimeMs,
        };
      });
      if (Array.isArray(msg.signalEvents) && msg.signalEvents.length > 0) {
        for (const evt of msg.signalEvents) {
          handleIncomingSignalEvent(evt, () => {
            void fetchSnapshot(false);
          });
        }
      }
      const nowMs = Date.now();
      if (
        needsSnapshotRefresh &&
        !pinInFlightRef.current &&
        nowMs - lastBgSnapshotMsRef.current >= 4000
      ) {
        lastBgSnapshotMsRef.current = nowMs;
        void fetchSnapshot(false);
      }
    };

    const scheduleNextPoll = () => {
      if (!pollingActive || unmounted) return;
      if (pollTimer) {
        clearTimeout(pollTimer);
        pollTimer = null;
      }
      const delayMs =
        typeof document !== 'undefined' && document.hidden ? 3000 : 250;
      pollTimer = setTimeout(() => {
        void runHttpPollTick();
      }, delayMs);
    };

    const runHttpPollTick = async () => {
      if (unmounted || pollingInFlight) {
        if (pollingActive) scheduleNextPoll();
        return;
      }
      pollingInFlight = true;
      try {
        const res = await authFetch('/api/tick');
        if (res.ok) {
          const pkt = (await res.json()) as TickUpdatePacket;
          if (!unmounted && pkt.type === 'TICK_BATCH') {
            setConnected(true);
            applyTickBatch(pkt);
          }
        } else if (!unmounted && res.status === 401) {
          setConnected(false);
        }
      } catch {
        if (!unmounted) setConnected(false);
      } finally {
        pollingInFlight = false;
        if (pollingActive && !unmounted) scheduleNextPoll();
      }
    };

    const startPolling = () => {
      if (pollingActive || unmounted) return;
      pollingActive = true;
      void runHttpPollTick();
    };

    const stopPolling = () => {
      pollingActive = false;
      if (pollTimer) {
        clearTimeout(pollTimer);
        pollTimer = null;
      }
    };

    const handleVisibilityChange = () => {
      if (unmounted) return;
      if (typeof document !== 'undefined' && !document.hidden && pollingActive) {
        if (pollTimer) {
          clearTimeout(pollTimer);
          pollTimer = null;
        }
        void runHttpPollTick();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    const connectWebSocket = () => {
      if (unmounted) return;
      const url = wsUrl(`/ws?token=${encodeURIComponent(authToken)}`);
      try {
        ws = new WebSocket(url);
      } catch {
        startPolling();
        return;
      }

      ws.onopen = () => {
        stopPolling();
        setConnected(true);
      };

      ws.onclose = () => {
        setConnected(false);
        if (!unmounted) {
          startPolling();
          reconnectTimer = setTimeout(connectWebSocket, 4000);
        }
      };

      ws.onerror = () => {
        if (!unmounted) startPolling();
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as TickUpdatePacket | SignalEventPacket;
          if (msg.type === 'SNAPSHOT' && msg.snapshot) {
            const incoming = msg.snapshot;
            setSnapshot((prev) => {
              const validOver = incoming.contractOverSignals.filter(
                (s) => isContractOverResult(s.result) && (!s.expDate || isDdMmmYyyyTradingDay(s.expDate))
              );
              const validIncomingOpen = incoming.openSignals.filter(
                (s) => isOpenForTipsTab(s) && (!s.expDate || isDdMmmYyyyTradingDay(s.expDate))
              );
              const baseOpen = prev ? prev.openSignals : loadCachedOpenSignals();
              const mergedOpen = mergeOpenSignalsStable(baseOpen, validIncomingOpen, validOver, false);
              saveCachedOpenSignals(mergedOpen);
              return {
                ...incoming,
                openSignals: mergedOpen,
                contractOverSignals: validOver,
              };
            });
            soundEnabledRef.current = incoming.settings.execution.soundEnabled;
          } else if (msg.type === 'TICK_BATCH') {
            applyTickBatch(msg);
          } else if (msg.type === 'NEW_SIGNAL' && msg.signal) {
            handleIncomingSignalEvent({
              eventId: `NEW_SIGNAL-${msg.signal.id}-once`,
              type: 'NEW_SIGNAL',
              signal: msg.signal,
              alertTitle: msg.alertTitle,
              alertMessage: msg.alertMessage,
            });
          } else if (msg.type === 'SIGNAL_CLOSED' && msg.signal) {
            handleIncomingSignalEvent(
              {
                eventId: `SIGNAL_CLOSED-${msg.signal.id}-once`,
                type: 'SIGNAL_CLOSED',
                signal: msg.signal,
                alertTitle: msg.alertTitle,
                alertMessage: msg.alertMessage,
              },
              () => {
                void fetchSnapshot(false);
              }
            );
          } else if (msg.type === 'NEW_MASSAGE' && msg.massage) {
            const m = msg.massage;
            setSnapshot((prev) => {
              if (!prev) return prev;
              if (prev.massages.some((x) => x.id === m.id)) return prev;
              return { ...prev, massages: [m, ...prev.massages].slice(0, 200) };
            });
          } else if (msg.type === 'SIGNAL_UPDATED') {
            if (msg.signal) {
              const bucket = Math.floor(Date.now() / 10_000);
              handleIncomingSignalEvent({
                eventId: `SIGNAL_UPDATED-${msg.signal.id}-${bucket}`,
                type: 'SIGNAL_UPDATED',
                signal: msg.signal,
                alertTitle: msg.alertTitle,
                alertMessage: msg.alertMessage,
              });
            }
            void fetchSnapshot(false);
          }
        } catch {
          // ignore malformed frames
        }
      };
    };

    void (async () => {
      await fetchSnapshot();
      if (unmounted) return;
      try {
        const res = await authFetch('/api/health');
        if (res.ok) {
          const health = (await res.json()) as { mode?: string };
          if (health.mode === 'serverless') {
            startPolling();
            return;
          }
        }
      } catch {
        // fallback to WS attempt then polling
      }
      connectWebSocket();
    })();

    return () => {
      unmounted = true;
      stopPolling();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) ws.close();
    };
  }, [authToken, fetchSnapshot, handleIncomingSignalEvent]);

  const togglePin = useCallback(async (signalId: string) => {
    let previousPinned: boolean | null = null;
    pinInFlightRef.current = true;
    setSnapshot((prev) => {
      if (!prev) return prev;
      const target = prev.openSignals.find((s) => s.id === signalId);
      if (!target) return prev;
      previousPinned = Boolean(target.pinned);
      const nextOpen = sortTipsSignals(
        prev.openSignals.map((s) =>
          s.id === signalId ? { ...s, pinned: !s.pinned } : s
        )
      );
      return { ...prev, openSignals: nextOpen };
    });

    try {
      const res = await authFetch(`/api/signals/${encodeURIComponent(signalId)}/pin`, {
        method: 'POST',
      });
      if (res.ok) {
        const updated = (await res.json()) as TradeSignal;
        if (updated && updated.id) {
          setSnapshot((prev) => {
            if (!prev) return prev;
            const nextOpen = sortTipsSignals(
              prev.openSignals.map((s) =>
                s.id === updated.id ? { ...s, pinned: Boolean(updated.pinned) } : s
              )
            );
            return { ...prev, openSignals: nextOpen };
          });
        }
      } else if (previousPinned !== null) {
        const revert = previousPinned;
        setSnapshot((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            openSignals: sortTipsSignals(
              prev.openSignals.map((s) =>
                s.id === signalId ? { ...s, pinned: revert } : s
              )
            ),
          };
        });
      }
    } catch {
      if (previousPinned !== null) {
        const revert = previousPinned;
        setSnapshot((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            openSignals: sortTipsSignals(
              prev.openSignals.map((s) =>
                s.id === signalId ? { ...s, pinned: revert } : s
              )
            ),
          };
        });
      }
    } finally {
      pinInFlightRef.current = false;
    }
  }, []);

  const closeSignal = useCallback(
    async (signalId: string, outcome: 'TGT1' | 'EXIT' = 'EXIT') => {
      const res = await authFetch(`/api/signals/${encodeURIComponent(signalId)}/close`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ outcome }),
      });
      if (res.ok) {
        await fetchSnapshot();
      }
    },
    [fetchSnapshot]
  );

  const saveSettings = useCallback(async (next: ModuleSettings) => {
    const res = await authFetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(next),
    });
    if (res.ok) {
      const data = (await res.json()) as DashboardSnapshot;
      setSnapshot((prev) => {
        const validOver = data.contractOverSignals.filter((s) => isContractOverResult(s.result));
        const mergedOpen = mergeOpenSignalsStable(prev?.openSignals ?? [], data.openSignals, validOver, false);
        saveCachedOpenSignals(mergedOpen);
        return { ...data, openSignals: mergedOpen, contractOverSignals: validOver };
      });
      soundEnabledRef.current = data.settings.execution.soundEnabled;
    }
  }, []);

  const resetSettings = useCallback(async () => {
    const res = await authFetch('/api/settings/reset', { method: 'POST' });
    if (res.ok) {
      const data = (await res.json()) as DashboardSnapshot;
      setSnapshot((prev) => {
        const validOver = data.contractOverSignals.filter((s) => isContractOverResult(s.result));
        const mergedOpen = mergeOpenSignalsStable(prev?.openSignals ?? [], data.openSignals, validOver, false);
        saveCachedOpenSignals(mergedOpen);
        return { ...data, openSignals: mergedOpen, contractOverSignals: validOver };
      });
      soundEnabledRef.current = data.settings.execution.soundEnabled;
    }
  }, []);

  const triggerScan = useCallback(async () => {
    const res = await authFetch('/api/scan', { method: 'POST' });
    if (res.ok) {
      const data = await res.json();
      if (data.snapshot) {
        const snap = data.snapshot as DashboardSnapshot;
        setSnapshot((prev) => {
          const validOver = snap.contractOverSignals.filter((s) => isContractOverResult(s.result));
          const mergedOpen = mergeOpenSignalsStable(prev?.openSignals ?? [], snap.openSignals, validOver, false);
          saveCachedOpenSignals(mergedOpen);
          return { ...snap, openSignals: mergedOpen, contractOverSignals: validOver };
        });
      }
      if (Array.isArray(data.created)) {
        for (const sig of data.created as TradeSignal[]) {
          handleIncomingSignalEvent({
            eventId: `NEW_SIGNAL-${sig.id}-once`,
            type: 'NEW_SIGNAL',
            signal: sig,
            alertTitle: `[${sig.signalType}] ${sig.callPut} • ${sig.scriptName} (${sig.strikeLabel})`,
            alertMessage: `Entry ₹${sig.entry} | T1 ₹${sig.target1} | T2 ₹${sig.target2} | SL ₹${sig.sl}`,
          });
        }
      }
      pushToast({
        kind: 'INFO',
        title: 'Indicator Scan Complete',
        message:
          data.createdCount > 0
            ? `${data.createdCount} new aligned signal(s) added to Tips Tab!`
            : 'All active scripts scanned — monitoring for next 100% aligned breakout.',
      });
    }
  }, [pushToast, handleIncomingSignalEvent]);

  const setFeedMode = useCallback(async (feedMode: 'LIVE_HYBRID' | 'ACTIVE_SIMULATOR') => {
    const res = await authFetch('/api/feed-mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ feedMode }),
    });
    if (res.ok) {
      const data = (await res.json()) as DashboardSnapshot;
      setSnapshot((prev) => {
        const validOver = data.contractOverSignals.filter((s) => isContractOverResult(s.result));
        const mergedOpen = mergeOpenSignalsStable(prev?.openSignals ?? [], data.openSignals, validOver, false);
        saveCachedOpenSignals(mergedOpen);
        return { ...data, openSignals: mergedOpen, contractOverSignals: validOver };
      });
      pushToast({
        kind: 'INFO',
        title:
          feedMode === 'ACTIVE_SIMULATOR'
            ? 'Active Signal Simulator Enabled'
            : 'Live Market Hybrid Anchor Enabled',
        message:
          feedMode === 'ACTIVE_SIMULATOR'
            ? 'Streaming fast 5m candles + live signals at 4.5 Hz.'
            : 'Anchored to live market spots & 4.5 Hz micro-ticks.',
      });
    }
  }, [pushToast]);

  return {
    snapshot,
    connected,
    ticksPerSec,
    toasts,
    pushToast,
    dismissToast,
    togglePin,
    closeSignal,
    saveSettings,
    resetSettings,
    triggerScan,
    setFeedMode,
  };
}
