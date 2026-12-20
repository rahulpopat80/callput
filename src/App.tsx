import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Bell,
  CalendarDays,
  History,
  Maximize2,
  MessageSquare,
  X,
} from 'lucide-react';
import {
  IndicatorEngineType,
  MassageEntry,
  SegmentType,
  ThemeMode,
  TickerQuote,
  TradeSignal,
  UniversalSearchItem,
} from '../shared/types';
import { useMarketStream } from './hooks/useMarketStream';
import { Header } from './components/Header';
import { SidebarNav, NavTab } from './components/SidebarNav';
import { IndexTickerStrip } from './components/IndexTickerStrip';
import { OptionDepthStrip } from './components/OptionDepthStrip';
import { DashboardChartCard } from './components/DashboardChartCard';
import { AccuracyMeter } from './components/AccuracyMeter';
import { NotificationTable } from './components/NotificationTable';
import { ContractOverTable } from './components/ContractOverTable';
import { DailyPositionTable } from './components/DailyPositionTable';
import { MassagesTab } from './components/MassagesTab';
import { FullScreenChartModal } from './components/FullScreenChartModal';
import { UniversalChartModal } from './components/UniversalChartModal';
import { SettingsModal } from './components/SettingsModal';
import { ToastAlerts } from './components/ToastAlerts';
import { LoginPage } from './components/LoginPage';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { formatNumber } from './utils/format';
import { authFetch, clearAuthToken, getAuthToken } from './utils/auth';
import { initFirebaseAnalytics, signOutFirebase } from './lib/firebase';
import {
  loadFirestoreBundle,
  syncSnapshotToFirestore,
} from './lib/firestoreStore';
import {
  getExistingPushSubscription,
  registerAppServiceWorker,
  sendTestWebPush,
  subscribeToWebPush,
  unsubscribeFromWebPush,
} from './lib/webPush';
import { apiUrl } from './utils/auth';

export function App() {
  const [authToken, setAuthTokenState] = useState<string | null>(() => getAuthToken());
  const [authLoginId, setAuthLoginId] = useState<string>('RAHUL');
  const [authEmail, setAuthEmail] = useState<string | null>(null);
  const [authChecking, setAuthChecking] = useState<boolean>(() => Boolean(getAuthToken()));
  const [changePwdOpen, setChangePwdOpen] = useState(false);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [firestoreHydrated, setFirestoreHydrated] = useState(false);

  const {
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
  } = useMarketStream(authChecking ? null : authToken);

  useEffect(() => {
    const existing = getAuthToken();
    if (!existing) {
      setAuthChecking(false);
      return;
    }
    let active = true;
    void (async () => {
      try {
        const res = await authFetch('/api/auth/me');
        if (res.ok && active) {
          const j = (await res.json()) as {
            ok?: boolean;
            loginId?: string;
            email?: string;
          };
          if (j.ok && j.loginId) {
            setAuthLoginId(j.loginId);
            setAuthEmail(j.email ?? null);
            setAuthTokenState(existing);
          } else {
            clearAuthToken();
            setAuthTokenState(null);
          }
        } else if (active) {
          clearAuthToken();
          setAuthTokenState(null);
        }
      } catch {
        if (active) {
          clearAuthToken();
          setAuthTokenState(null);
        }
      } finally {
        if (active) setAuthChecking(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Register Service Worker, Analytics & check existing Web Push subscription once
  useEffect(() => {
    initFirebaseAnalytics();
    void registerAppServiceWorker();
    void getExistingPushSubscription().then((sub) => {
      setPushSubscribed(Boolean(sub));
    });
  }, []);

  // Hydrate server memory from Firestore (call-put DB) when signed in with Firebase Auth
  useEffect(() => {
    if (!authToken || !authEmail || firestoreHydrated) return;
    let active = true;
    void (async () => {
      const bundle = await loadFirestoreBundle();
      if (!active) return;
      if (bundle) {
        try {
          await authFetch('/api/store/hydrate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(bundle),
          });
        } catch {
          // ignore transient hydration error
        }
      }
      if (active) setFirestoreHydrated(true);
    })();
    return () => {
      active = false;
    };
  }, [authToken, authEmail, firestoreHydrated]);

  // Debounced sync of settings, signals, daily positions, massages & lifetime stats into Firestore
  useEffect(() => {
    if (!authToken || !authEmail || !snapshot) return;
    const t = setTimeout(() => {
      void syncSnapshotToFirestore(snapshot);
    }, 2200);
    return () => clearTimeout(t);
  }, [
    authToken,
    authEmail,
    snapshot?.openSignals,
    snapshot?.contractOverSignals,
    snapshot?.massages,
    snapshot?.settings,
    snapshot?.lifetimeBest,
  ]);

  const handleTogglePush = async () => {
    if (!authToken || pushBusy) return;
    setPushBusy(true);
    try {
      if (pushSubscribed) {
        await unsubscribeFromWebPush({ apiBase: apiUrl(''), authToken });
        setPushSubscribed(false);
        pushToast({
          kind: 'INFO',
          title: 'Background Push Disabled',
          message: 'This device will no longer receive closed-app trading alerts.',
        });
        return;
      }
      const res = await subscribeToWebPush({ apiBase: apiUrl(''), authToken });
      if (!res.ok) {
        pushToast({
          kind: 'SL',
          title: 'Push Alerts Unavailable',
          message: res.error || 'Could not enable push notifications.',
        });
        return;
      }
      setPushSubscribed(true);
      if (res.serverConfigured) {
        await sendTestWebPush({ apiBase: apiUrl(''), authToken });
      }
      pushToast({
        kind: 'WIN',
        title: 'Background Push Alerts Active',
        message: res.serverConfigured
          ? 'This device will receive live alerts even when the app is closed.'
          : 'Subscribed! Add VAPID_PRIVATE_KEY on Vercel env vars to deliver closed-app pushes.',
      });
    } finally {
      setPushBusy(false);
    }
  };

  const handleLogout = async () => {
    try {
      await authFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error
    }
    await signOutFirebase();
    clearAuthToken();
    setAuthTokenState(null);
    setAuthEmail(null);
    setFirestoreHydrated(false);
    setChangePwdOpen(false);
    setSettingsOpen(false);
  };

  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem('rcpm_theme');
      // Default to Image-3 Dark Theme unless user toggled Light Mode
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('rcpm_theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const [activeTab, setActiveTab] = useState<NavTab>('NOTIFICATION');
  const [segmentFilter, setSegmentFilter] = useState<'ALL' | SegmentType>('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | IndicatorEngineType>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tabsMaximized, setTabsMaximized] = useState(false);

  useEffect(() => {
    if (!tabsMaximized) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setTabsMaximized(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tabsMaximized]);

  // Selected card for the Bento Dashboard Chart (default live GOLDM)
  const [dashboardScriptId, setDashboardScriptId] = useState<string>('GOLDM');
  // Active script for the 5-level Call/Put ITM/OTM Volume & OI strip (default NIFTY50)
  const [depthScriptId, setDepthScriptId] = useState<string>('NIFTY50');

  // Full-screen chart selection
  const [selectedSignalId, setSelectedSignalId] = useState<string | null>(null);
  const [selectedMassageSignal, setSelectedMassageSignal] = useState<TradeSignal | null>(null);
  const [selectedTickerId, setSelectedTickerId] = useState<string | null>(null);
  const [selectedSearchItem, setSelectedSearchItem] = useState<UniversalSearchItem | null>(null);

  const allSignals = useMemo(() => {
    if (!snapshot) return [];
    return [...snapshot.openSignals, ...snapshot.contractOverSignals];
  }, [snapshot]);

  const activeSelectedSignal = useMemo(() => {
    if (selectedSignalId) {
      const liveMatch = allSignals.find((s) => s.id === selectedSignalId);
      if (liveMatch) return liveMatch;
    }
    return selectedMassageSignal;
  }, [selectedSignalId, allSignals, selectedMassageSignal]);

  const activeSelectedTicker = useMemo(() => {
    if (!snapshot || !selectedTickerId) return null;
    return snapshot.tickers.find((t) => t.id === selectedTickerId) ?? null;
  }, [snapshot, selectedTickerId]);

  const dashboardTicker = useMemo(() => {
    if (!snapshot) return undefined;
    return (
      snapshot.tickers.find((t) => t.id === dashboardScriptId) ??
      snapshot.tickers.find((t) => t.isTopIndex) ??
      snapshot.tickers[0]
    );
  }, [snapshot, dashboardScriptId]);

  const dashboardMatchedSignal = useMemo(() => {
    if (!snapshot || !dashboardTicker) return null;
    return (
      snapshot.openSignals.find((s) => s.scriptId === dashboardTicker.id) ??
      snapshot.contractOverSignals.find((s) => s.scriptId === dashboardTicker.id) ??
      null
    );
  }, [snapshot, dashboardTicker]);

  const universalMatchedSignal = useMemo(() => {
    if (!snapshot || !selectedSearchItem) return null;
    const key = selectedSearchItem.builtInScriptId || selectedSearchItem.symbol;
    return (
      snapshot.openSignals.find(
        (s) => s.scriptId === key || s.scriptName.toUpperCase() === key.toUpperCase()
      ) ??
      snapshot.contractOverSignals.find(
        (s) => s.scriptId === key || s.scriptName.toUpperCase() === key.toUpperCase()
      ) ??
      null
    );
  }, [snapshot, selectedSearchItem]);

  const filterSignals = (list: TradeSignal[]) => {
    const q = searchQuery.trim().toLowerCase();
    return list.filter((s) => {
      if (segmentFilter !== 'ALL' && s.segment !== segmentFilter) return false;
      if (typeFilter !== 'ALL' && (s.signalType || "Rahul's Ind 2") !== typeFilter) return false;
      if (
        q &&
        !s.scriptName.toLowerCase().includes(q) &&
        !s.strikeLabel.toLowerCase().includes(q) &&
        !s.suggestion.toLowerCase().includes(q) &&
        !(s.signalType || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  };

  if (authChecking) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center px-4 text-center">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-emerald-500/20 border-t-emerald-500" />
        <p className="mt-3 text-xs font-semibold text-gray-500 dark:text-slate-400">
          Verifying session...
        </p>
      </div>
    );
  }

  if (!authToken) {
    return (
      <LoginPage
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
        onLoginSuccess={(id, token, meta) => {
          setAuthLoginId(id);
          setAuthEmail(meta?.email ?? null);
          setFirestoreHydrated(false);
          setAuthTokenState(token);
        }}
      />
    );
  }

  if (!snapshot) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center px-4 text-center">
        <div className="h-11 w-11 animate-spin rounded-full border-4 border-emerald-500/20 border-t-emerald-500" />
        <h2 className="font-display mt-4 text-xl font-extrabold text-gray-900 dark:text-white">
          Loading Rahul’s Call-Put Module...
        </h2>
        <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">
          Connecting to Groww, NSE, BSE, MCX, Swissquote &amp; TradingView feeds
        </p>
      </div>
    );
  }

  const filteredOpen = filterSignals(snapshot.openSignals);
  const filteredOver = filterSignals(snapshot.contractOverSignals);
  const filteredMassages = snapshot.massages.filter((m) => {
    if (segmentFilter !== 'ALL' && m.segment !== segmentFilter) return false;
    if (typeFilter !== 'ALL' && (m.signalType || "Rahul's Ind 2") !== typeFilter) return false;
    const q = searchQuery.trim().toLowerCase();
    if (
      q &&
      !m.scriptName.toLowerCase().includes(q) &&
      !m.fullMessage.toLowerCase().includes(q) &&
      !(m.signalType || '').toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });
  const stockTickers = snapshot.tickers.filter((t) => t.segment === 'STOCK');

  const handleOpenSignal = (sig: TradeSignal) => {
    setSelectedSearchItem(null);
    setTabsMaximized(false);
    setSelectedTickerId(null);
    setSelectedMassageSignal(null);
    setSelectedSignalId(sig.id);
  };

  const handleOpenTickerFull = (t: TickerQuote) => {
    setSelectedSearchItem(null);
    setTabsMaximized(false);
    setSelectedSignalId(null);
    setSelectedMassageSignal(null);
    setSelectedTickerId(t.id);
  };

  const handleOpenMassage = (msg: MassageEntry) => {
    setSelectedSearchItem(null);
    setTabsMaximized(false);
    setSelectedTickerId(null);
    if (msg.signalSnapshot) {
      setSelectedSignalId(msg.signalSnapshot.id);
      setSelectedMassageSignal(msg.signalSnapshot);
    } else {
      setSelectedSignalId(null);
      setSelectedMassageSignal(null);
      setSelectedTickerId(msg.scriptId);
    }
  };

  return (
    <div className="flex min-h-screen flex-col">
      <Header
        connected={connected}
        ticksPerSec={ticksPerSec}
        feedMode={snapshot.feedMode}
        soundEnabled={snapshot.settings.execution.soundEnabled}
        dataSourceLabel={snapshot.dataSourceLabel}
        tradingStatus={snapshot.tradingStatus}
        theme={theme}
        openCount={snapshot.openSignals.length}
        netPnlRs={snapshot.accuracy.netPnlRs}
        searchQuery={searchQuery}
        authEmail={authEmail}
        pushSubscribed={pushSubscribed}
        pushBusy={pushBusy}
        onTogglePush={() => void handleTogglePush()}
        onSearchChange={setSearchQuery}
        onJumpToNotifications={() => setActiveTab('NOTIFICATION')}
        onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
        onToggleFeedMode={() =>
          void setFeedMode(
            snapshot.feedMode === 'LIVE_HYBRID' ? 'ACTIVE_SIMULATOR' : 'LIVE_HYBRID'
          )
        }
        onToggleSound={() =>
          void saveSettings({
            ...snapshot.settings,
            execution: {
              ...snapshot.settings.execution,
              soundEnabled: !snapshot.settings.execution.soundEnabled,
            },
          })
        }
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenChangePassword={() => setChangePwdOpen(true)}
        onLogout={() => void handleLogout()}
        onTriggerScan={() => void triggerScan()}
        onSelectSearchItem={(item) => {
          if (item.builtInScriptId) {
            const builtIn = snapshot.tickers.find((t) => t.id === item.builtInScriptId);
            if (builtIn) {
              handleOpenTickerFull(builtIn);
              return;
            }
          }
          setSelectedSignalId(null);
          setSelectedMassageSignal(null);
          setSelectedTickerId(null);
          setSelectedSearchItem(item);
        }}
      />

      <div className="flex flex-1">
        {/* Image-3 Left Vertical Icon Navigation Rail (Desktop) */}
        <SidebarNav
          activeTab={activeTab}
          theme={theme}
          onSelectTab={setActiveTab}
          onOpenFullChart={() => {
            if (dashboardTicker) handleOpenTickerFull(dashboardTicker);
          }}
          onOpenSettings={() => setSettingsOpen(true)}
          onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
        />

        <main className="mx-auto min-w-0 flex-1 max-w-[1600px] space-y-3 px-2.5 pb-20 pt-3 sm:space-y-4 sm:px-5 sm:py-4 lg:pb-4">
          {snapshot.feedMode === 'LIVE_HYBRID' &&
            snapshot.tradingStatus &&
            (snapshot.tradingStatus.isTradingHoliday ||
              snapshot.tradingStatus.isWeekend ||
              !snapshot.tradingStatus.isInd2WindowOpen) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/50 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 dark:border-amber-500/35 dark:bg-amber-500/10 dark:text-amber-200">
                <span>
                  {snapshot.tradingStatus.ind2BlockReason ||
                    "Rahul's Ind 2 suggestions run strictly 9:00 AM – 11:30 PM IST (no suggestions on holidays)."}
                </span>
                <span className="font-mono-num shrink-0 text-[10px] font-bold opacity-80">
                  Ind 2 Window: {snapshot.tradingStatus.ind2WindowLabel}
                </span>
              </div>
            )}

          {/* 1. Top 7 Live Index Cards in One Single Row */}
          <IndexTickerStrip
            tickers={snapshot.tickers}
            activeTickerId={dashboardTicker?.id ?? 'GOLDM'}
            onSelectTicker={(t) => {
              setDashboardScriptId(t.id);
              if (!t.isReferenceOnly && t.segment !== 'COMEX') {
                setDepthScriptId(t.id);
              }
            }}
            onExpandTicker={handleOpenTickerFull}
          />

          {/* 1B. Live 5-Level Call / Put ITM & OTM Volume + OI Summary (5 Hz) */}
          <OptionDepthStrip
            summary={
              snapshot.optionDepth?.[depthScriptId] ??
              snapshot.optionDepth?.NIFTY50 ??
              null
            }
            availableScripts={['NIFTY50', 'BANKNIFTY', 'SENSEX', 'GOLDM', 'SILVERM']
              .map((id) => snapshot.tickers.find((t) => t.id === id))
              .filter((t): t is TickerQuote => Boolean(t))
              .map((t) => ({ id: t.id, displayName: t.displayName }))}
            onPickScript={setDepthScriptId}
          />

          {/* 2. Image-3 Upper Bento Grid: Left Live Chart + Right Strategy Accuracy Meter */}
          <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="lg:col-span-7 xl:col-span-8">
              <DashboardChartCard
                ticker={dashboardTicker}
                signal={dashboardMatchedSignal}
                theme={theme}
                onExpandFullScreen={handleOpenTickerFull}
              />
            </div>
            <div className="lg:col-span-5 xl:col-span-4">
              <AccuracyMeter
                accuracy={snapshot.accuracy}
                accuracyInd1={snapshot.accuracyInd1}
                accuracyInd2={snapshot.accuracyInd2}
                lifetimeBest={snapshot.lifetimeBest}
                breadth={snapshot.breadth}
                mcxStatus={snapshot.mcxStatus}
                onTriggerScan={() => void triggerScan()}
              />
            </div>
          </section>

          {/* Compact NSE F&O Watchlist Strip */}
          {stockTickers.length > 0 && (
            <div className="classic-card no-scrollbar flex items-center gap-2 overflow-x-auto rounded-xl px-3 py-2">
              <span className="flex shrink-0 items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400">
                <Activity className="h-3.5 w-3.5 text-emerald-500" />
                NSE Stocks (5m ORB/RVOL):
              </span>
              {stockTickers.map((st) => {
                const isPos = st.change >= 0;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => handleOpenTickerFull(st)}
                    className="classic-subtle font-mono-num flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] transition hover:border-emerald-500/50"
                  >
                    <span className="font-sans font-bold text-gray-900 dark:text-slate-200">
                      {st.displayName}
                    </span>
                    <span className="font-bold text-gray-900 dark:text-white">
                      {formatNumber(st.price, 2)}
                    </span>
                    <span
                      className={
                        isPos
                          ? 'font-bold text-green-600 dark:text-emerald-400'
                          : 'font-bold text-red-600 dark:text-red-400'
                      }
                    >
                      {isPos ? '+' : ''}
                      {st.changePct.toFixed(2)}%
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* 3. Lower Multi-Panel Workspace: Tips Tab | CONTRACT OVER | Daily Position | Massages */}
          <section
            className={
              tabsMaximized
                ? 'fixed inset-0 z-50 flex flex-col gap-3 overflow-y-auto bg-gray-50 p-3 dark:bg-[#0b0f0e] sm:p-5'
                : 'space-y-3'
            }
          >
            <div className="classic-card flex flex-col justify-between gap-2.5 rounded-xl p-2 sm:p-2.5 xl:flex-row xl:items-center">
              <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible sm:pb-0">
                <button
                  type="button"
                  onClick={() => setActiveTab('NOTIFICATION')}
                  className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-extrabold transition sm:gap-2 sm:px-3.5 ${
                    activeTab === 'NOTIFICATION'
                      ? 'bg-emerald-500 text-slate-950 shadow-xs'
                      : 'text-gray-600 hover:bg-gray-100 dark:text-slate-400 dark:hover:bg-[#1a2420] dark:hover:text-slate-200'
                  }`}
                >
                  <Bell className="h-3.5 w-3.5" />
                  <span>Tips Tab</span>
                  <span
                    className={`font-mono-num rounded-full px-2 py-0.5 text-[10px] ${
                      activeTab === 'NOTIFICATION'
                        ? 'bg-black/15 text-slate-950'
                        : 'bg-gray-200 text-gray-700 dark:bg-[#1c2622] dark:text-slate-300'
                    }`}
                  >
                    {filteredOpen.length} OPEN
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('CONTRACT_OVER')}
                  className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-extrabold transition sm:gap-2 sm:px-3.5 ${
                    activeTab === 'CONTRACT_OVER'
                      ? 'bg-emerald-500 text-slate-950 shadow-xs'
                      : 'text-gray-600 hover:bg-gray-100 dark:text-slate-400 dark:hover:bg-[#1a2420] dark:hover:text-slate-200'
                  }`}
                >
                  <History className="h-3.5 w-3.5" />
                  <span>CONTRACT OVER</span>
                  <span
                    className={`font-mono-num rounded-full px-2 py-0.5 text-[10px] ${
                      activeTab === 'CONTRACT_OVER'
                        ? 'bg-black/15 text-slate-950'
                        : 'bg-gray-200 text-gray-700 dark:bg-[#1c2622] dark:text-slate-300'
                    }`}
                  >
                    {filteredOver.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('DAILY_POSITION')}
                  className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-extrabold transition sm:gap-2 sm:px-3.5 ${
                    activeTab === 'DAILY_POSITION'
                      ? 'bg-emerald-500 text-slate-950 shadow-xs'
                      : 'text-gray-600 hover:bg-gray-100 dark:text-slate-400 dark:hover:bg-[#1a2420] dark:hover:text-slate-200'
                  }`}
                >
                  <CalendarDays className="h-3.5 w-3.5" />
                  <span>Daily Position</span>
                  <span
                    className={`font-mono-num rounded-full px-2 py-0.5 text-[10px] ${
                      activeTab === 'DAILY_POSITION'
                        ? 'bg-black/15 text-slate-950'
                        : 'bg-gray-200 text-gray-700 dark:bg-[#1c2622] dark:text-slate-300'
                    }`}
                  >
                    {snapshot.dailyPositions.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('MASSAGES')}
                  className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-extrabold transition sm:gap-2 sm:px-3.5 ${
                    activeTab === 'MASSAGES'
                      ? 'bg-emerald-500 text-slate-950 shadow-xs'
                      : 'text-gray-600 hover:bg-gray-100 dark:text-slate-400 dark:hover:bg-[#1a2420] dark:hover:text-slate-200'
                  }`}
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  <span>Massages</span>
                  <span
                    className={`font-mono-num rounded-full px-2 py-0.5 text-[10px] ${
                      activeTab === 'MASSAGES'
                        ? 'bg-black/15 text-slate-950'
                        : 'bg-gray-200 text-gray-700 dark:bg-[#1c2622] dark:text-slate-300'
                    }`}
                  >
                    {filteredMassages.length}
                  </span>
                </button>
              </div>

              <div className="no-scrollbar flex max-w-full items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:gap-2 sm:overflow-visible sm:pb-0">
                {activeTab !== 'DAILY_POSITION' && (
                  <>
                    <div className="inline-flex shrink-0 rounded-lg border border-gray-300 bg-gray-100 p-0.5 text-[11px] font-bold dark:border-[#222e2a] dark:bg-[#17201d]">
                      {(['ALL', "Rahul's Ind 1", "Rahul's Ind 2"] as const).map((tp) => (
                        <button
                          key={tp}
                          type="button"
                          onClick={() => setTypeFilter(tp)}
                          className={`rounded-md px-2 py-1 whitespace-nowrap transition sm:px-2.5 ${
                            typeFilter === tp
                              ? tp === "Rahul's Ind 1"
                                ? 'bg-amber-400 text-slate-950 shadow-xs'
                                : tp === "Rahul's Ind 2"
                                  ? 'bg-cyan-400 text-slate-950 shadow-xs'
                                  : 'bg-white text-gray-900 shadow-xs dark:bg-emerald-500 dark:text-slate-950'
                              : 'text-gray-500 hover:text-gray-800 dark:text-slate-400 dark:hover:text-slate-200'
                          }`}
                        >
                          {tp === 'ALL' ? 'All Types' : tp}
                        </button>
                      ))}
                    </div>
                    <div className="inline-flex shrink-0 rounded-lg border border-gray-300 bg-gray-100 p-0.5 text-[11px] font-bold dark:border-[#222e2a] dark:bg-[#17201d]">
                      {(['ALL', 'INDEX', 'MCX', 'STOCK'] as const).map((seg) => (
                        <button
                          key={seg}
                          type="button"
                          onClick={() => setSegmentFilter(seg)}
                          className={`rounded-md px-2 py-1 transition sm:px-2.5 ${
                            segmentFilter === seg
                              ? 'bg-white text-gray-900 shadow-xs dark:bg-emerald-500 dark:text-slate-950'
                              : 'text-gray-500 hover:text-gray-800 dark:text-slate-400 dark:hover:text-slate-200'
                          }`}
                        >
                          {seg}
                        </button>
                      ))}
                    </div>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setTabsMaximized((prev) => !prev)}
                  className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-[11px] font-extrabold transition ${
                    tabsMaximized
                      ? 'border-red-400/70 bg-red-500/15 text-red-700 hover:bg-red-500/25 dark:text-red-300'
                      : 'border-emerald-500/50 bg-emerald-500/10 text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-300'
                  }`}
                  title={tabsMaximized ? 'Close Full Screen (Esc)' : 'Maximize All Tabs'}
                >
                  {tabsMaximized ? (
                    <>
                      <X className="h-3.5 w-3.5" />
                      <span>Close</span>
                    </>
                  ) : (
                    <>
                      <Maximize2 className="h-3.5 w-3.5" />
                      <span>Maximize</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {activeTab === 'NOTIFICATION' && (
              <NotificationTable
                signals={filteredOpen}
                onTogglePin={(id) => void togglePin(id)}
                onSelectSignal={handleOpenSignal}
                onManualClose={(id, outcome) => void closeSignal(id, outcome)}
              />
            )}

            {activeTab === 'CONTRACT_OVER' && (
              <ContractOverTable
                signals={filteredOver}
                retentionDays={snapshot.settings.execution.contractOverRetentionDays}
                onSelectSignal={handleOpenSignal}
              />
            )}

            {activeTab === 'DAILY_POSITION' && (
              <DailyPositionTable
                rows={snapshot.dailyPositions}
                allSignals={allSignals}
                lifetimeBest={snapshot.lifetimeBest}
                onSelectSignal={handleOpenSignal}
              />
            )}

            {activeTab === 'MASSAGES' && (
              <MassagesTab
                massages={filteredMassages}
                onSelectMassage={handleOpenMassage}
              />
            )}
          </section>
        </main>
      </div>

      {/* Full-Screen Chart Overlay for Any Searched NSE Stock / MCX Future / CE-PE Option */}
      {selectedSearchItem && (
        <UniversalChartModal
          item={selectedSearchItem}
          signal={universalMatchedSignal}
          theme={theme}
          onClose={() => setSelectedSearchItem(null)}
        />
      )}

      {/* Full-Screen Chart Overlay with Movable/Zoomable Locked Suggestion Box */}
      {(activeSelectedSignal || activeSelectedTicker) && (
        <FullScreenChartModal
          signal={activeSelectedSignal}
          ticker={activeSelectedTicker}
          allTickers={snapshot.tickers}
          openSignals={snapshot.openSignals}
          theme={theme}
          onClose={() => {
            setSelectedSignalId(null);
            setSelectedMassageSignal(null);
            setSelectedTickerId(null);
          }}
        />
      )}

      {/* Editable Indicator & Rules Modal */}
      {settingsOpen && (
        <SettingsModal
          settings={snapshot.settings}
          onClose={() => setSettingsOpen(false)}
          onSave={saveSettings}
          onReset={resetSettings}
        />
      )}

      {/* Change Password Modal */}
      {changePwdOpen && (
        <ChangePasswordModal
          loginId={authLoginId}
          onClose={() => setChangePwdOpen(false)}
        />
      )}

      {/* Screen Toast Notifications */}
      <ToastAlerts
        toasts={toasts}
        onDismiss={dismissToast}
        onSelectSignal={handleOpenSignal}
      />
    </div>
  );
}

export default App;
