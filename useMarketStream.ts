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
import { playAlertChime } from '../utils/format';
import { authFetch } from '../utils/auth';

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

  const fetchSnapshot = useCallback(async () => {
    if (!authToken) return;
    try {
      const res = await authFetch('/api/snapshot');
      if (res.ok) {
        const data = (await res.json()) as DashboardSnapshot;
        setSnapshot(data);
        soundEnabledRef.current = data.settings.execution.soundEnabled;
      }
    } catch {
      // handled by WS reconnect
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
    void fetchSnapshot();
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let unmounted = false;

    const connect = () => {
      if (unmounted) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws?token=${encodeURIComponent(authToken)}`;
      ws = new WebSocket(url);

      ws.onopen = () => {
        setConnected(true);
      };

      ws.onclose = () => {
        setConnected(false);
        if (!unmounted) {
          reconnectTimer = setTimeout(connect, 1500);
        }
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as TickUpdatePacket | SignalEventPacket;
          if (msg.type === 'SNAPSHOT' && msg.snapshot) {
            setSnapshot(msg.snapshot);
            soundEnabledRef.current = msg.snapshot.settings.execution.soundEnabled;
          } else if (msg.type === 'TICK_BATCH') {
            tickCounterRef.current += 1;
            setSnapshot((prev) => {
              if (!prev) return prev;
              const updateMap = new Map(msg.signalUpdates.map((u) => [u.id, u]));
              const nextOpen = prev.openSignals.map((sig) => {
                const u = updateMap.get(sig.id);
                if (!u) return sig;
                return {
                  ...sig,
                  liveRate: u.liveRate,
                  pnl: u.pnl,
                  underlyingLivePrice: u.underlyingLivePrice,
                  suggestion: u.suggestion,
                  trailingSl: u.trailingSl,
                  t1Hit: u.t1Hit,
                  chancePct: u.chancePct,
                };
              });

              return {
                ...prev,
                tickers: msg.tickers as TickerQuote[],
                openSignals: nextOpen,
                accuracy: msg.accuracy as AccuracyMetrics,
                accuracyInd1: msg.accuracyInd1 as AccuracyMetrics,
                accuracyInd2: msg.accuracyInd2 as AccuracyMetrics,
                mcxStatus: msg.mcxStatus as McxSessionStatus,
                breadth: msg.breadth as HeavyweightBreadth[],
                optionDepth: msg.optionDepth ?? prev.optionDepth,
                serverTimeMs: msg.serverTimeMs,
              };
            });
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
              const nextOpen = [newSig, ...prev.openSignals].sort((a, b) => {
                if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
                return b.createdAt - a.createdAt;
              });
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
            void fetchSnapshot(); // refresh Contract Over & Daily Position cleanly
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

    connect();
    return () => {
      unmounted = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) ws.close();
    };
  }, [authToken, fetchSnapshot, pushToast]);

  const togglePin = useCallback(async (signalId: string) => {
    const res = await authFetch(`/api/signals/${encodeURIComponent(signalId)}/pin`, {
      method: 'POST',
    });
    if (res.ok) {
      await fetchSnapshot();
    }
  }, [fetchSnapshot]);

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
    dismissToast,
    togglePin,
    closeSignal,
    saveSettings,
    resetSettings,
    triggerScan,
    setFeedMode,
  };
}
