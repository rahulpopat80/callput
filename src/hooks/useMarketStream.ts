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
import { playAlertChime } from '../utils/format';
import { authFetch, wsUrl } from '../utils/auth';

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

  const fetchSnapshot = useCallback(async (authoritative = false) => {
    if (!authToken) return;
    const mySeq = ++snapshotSeqRef.current;
    try {
      const res = await authFetch('/api/snapshot');
      if (res.ok && mySeq === snapshotSeqRef.current) {
        const data = (await res.json()) as DashboardSnapshot;
        setSnapshot((prev) => {
          const validOver = data.contractOverSignals.filter((s) =>
            isContractOverResult(s.result)
          );
          const mergedOpen = prev
            ? mergeOpenSignalsStable(prev.openSignals, data.openSignals, validOver, authoritative)
            : sortTipsSignals(data.openSignals.filter(isOpenForTipsTab));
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
    let pollTimer: ReturnType<typeof setInterval> | null = null;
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

    const runHttpPollTick = async () => {
      if (unmounted || pollingInFlight || (typeof document !== 'undefined' && document.hidden)) {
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
      }
    };

    const startPolling = () => {
      if (pollTimer || unmounted) return;
      void runHttpPollTick();
      pollTimer = setInterval(() => {
        void runHttpPollTick();
      }, 250);
    };

    const stopPolling = () => {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };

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
              const validOver = incoming.contractOverSignals.filter((s) =>
                isContractOverResult(s.result)
              );
              const mergedOpen = prev
                ? mergeOpenSignalsStable(prev.openSignals, incoming.openSignals, validOver, false)
                : sortTipsSignals(incoming.openSignals.filter(isOpenForTipsTab));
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
            const newSig = msg.signal;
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
              return { ...prev, openSignals: nextOpen };
            });
            if (soundEnabledRef.current) playAlertChime('NEW');
            pushToast({
              kind: 'NEW',
              title: msg.alertTitle || `New ${newSig.callPut} Signal: ${newSig.scriptName}`,
              message: msg.alertMessage || `Entry ₹${newSig.entry} | Tgt1 ₹${newSig.target1}`,
              signal: newSig,
            });
          } else if (msg.type === 'SIGNAL_CLOSED' && msg.signal) {
            const closedSig = msg.signal;
            void fetchSnapshot();
            const isWin = closedSig.result !== 'SL Hit';
            if (soundEnabledRef.current) playAlertChime(isWin ? 'WIN' : 'SL');
            pushToast({
              kind: isWin ? 'WIN' : 'SL',
              title: msg.alertTitle || `${closedSig.result} • ${closedSig.scriptName}`,
              message: msg.alertMessage || `Moved to CONTRACT OVER`,
              signal: closedSig,
            });
          } else if (msg.type === 'NEW_MASSAGE' && msg.massage) {
            const m = msg.massage;
            setSnapshot((prev) => {
              if (!prev) return prev;
              if (prev.massages.some((x) => x.id === m.id)) return prev;
              return { ...prev, massages: [m, ...prev.massages].slice(0, 200) };
            });
          } else if (msg.type === 'SIGNAL_UPDATED') {
            void fetchSnapshot();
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
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) ws.close();
    };
  }, [authToken, fetchSnapshot, pushToast]);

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
      setSnapshot(data);
      soundEnabledRef.current = data.settings.execution.soundEnabled;
    }
  }, []);

  const resetSettings = useCallback(async () => {
    const res = await authFetch('/api/settings/reset', { method: 'POST' });
    if (res.ok) {
      const data = (await res.json()) as DashboardSnapshot;
      setSnapshot(data);
      soundEnabledRef.current = data.settings.execution.soundEnabled;
    }
  }, []);

  const triggerScan = useCallback(async () => {
    const res = await authFetch('/api/scan', { method: 'POST' });
    if (res.ok) {
      const data = await res.json();
      if (data.snapshot) setSnapshot(data.snapshot);
      pushToast({
        kind: 'INFO',
        title: 'Indicator Scan Complete',
        message:
          data.createdCount > 0
            ? `${data.createdCount} new aligned signal(s) added to Tips Tab!`
            : 'All active scripts scanned — monitoring for next 100% aligned breakout.',
      });
    }
  }, [pushToast]);

  const setFeedMode = useCallback(async (feedMode: 'LIVE_HYBRID' | 'ACTIVE_SIMULATOR') => {
    const res = await authFetch('/api/feed-mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ feedMode }),
    });
    if (res.ok) {
      const data = (await res.json()) as DashboardSnapshot;
      setSnapshot(data);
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
