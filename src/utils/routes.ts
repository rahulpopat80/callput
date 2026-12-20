import type { NavTab } from '../components/SidebarNav';

export type AppRouteView =
  | 'HOME'
  | 'TIPS'
  | 'OVER'
  | 'DAILY'
  | 'MSGS'
  | 'CHART'
  | 'SETTINGS'
  | 'CHANGE_PASSWORD';

export interface ParsedRoute {
  view: AppRouteView;
  tab: NavTab;
  chartScriptId: string | null;
  chartSignalId: string | null;
  path: string;
}

export const ROUTE_PATHS = {
  HOME: '/home',
  TIPS: '/tips',
  OVER: '/over',
  DAILY: '/daily',
  MSGS: '/msgs',
  CHART: '/chart',
  SETTINGS: '/settings',
  CHANGE_PASSWORD: '/change-password',
} as const;

export function tabToRoutePath(tab: NavTab): string {
  switch (tab) {
    case 'CONTRACT_OVER':
      return ROUTE_PATHS.OVER;
    case 'DAILY_POSITION':
      return ROUTE_PATHS.DAILY;
    case 'MASSAGES':
      return ROUTE_PATHS.MSGS;
    case 'NOTIFICATION':
    default:
      return ROUTE_PATHS.TIPS;
  }
}

export function buildChartPath(scriptId?: string | null, signalId?: string | null): string {
  const base = scriptId
    ? `${ROUTE_PATHS.CHART}/${encodeURIComponent(scriptId)}`
    : ROUTE_PATHS.CHART;
  if (signalId) {
    return `${base}?signal=${encodeURIComponent(signalId)}`;
  }
  return base;
}

export function parseAppRoute(pathname: string, search = ''): ParsedRoute {
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';
  const lower = cleanPath.toLowerCase();
  const params = new URLSearchParams(search || '');
  const signalId = params.get('signal') || null;
  const queryScript = params.get('script') || null;

  if (lower === '/' || lower === '/home' || lower === '/dashboard') {
    return {
      view: 'HOME',
      tab: 'NOTIFICATION',
      chartScriptId: null,
      chartSignalId: null,
      path: ROUTE_PATHS.HOME,
    };
  }
  if (lower === '/tips' || lower === '/notifications' || lower === '/notification') {
    return {
      view: 'TIPS',
      tab: 'NOTIFICATION',
      chartScriptId: null,
      chartSignalId: null,
      path: ROUTE_PATHS.TIPS,
    };
  }
  if (lower === '/over' || lower === '/contract-over' || lower === '/history') {
    return {
      view: 'OVER',
      tab: 'CONTRACT_OVER',
      chartScriptId: null,
      chartSignalId: null,
      path: ROUTE_PATHS.OVER,
    };
  }
  if (lower === '/daily' || lower === '/daily-position' || lower === '/positions') {
    return {
      view: 'DAILY',
      tab: 'DAILY_POSITION',
      chartScriptId: null,
      chartSignalId: null,
      path: ROUTE_PATHS.DAILY,
    };
  }
  if (lower === '/msgs' || lower === '/messages' || lower === '/massages') {
    return {
      view: 'MSGS',
      tab: 'MASSAGES',
      chartScriptId: null,
      chartSignalId: null,
      path: ROUTE_PATHS.MSGS,
    };
  }
  if (lower === '/settings') {
    return {
      view: 'SETTINGS',
      tab: 'NOTIFICATION',
      chartScriptId: null,
      chartSignalId: null,
      path: ROUTE_PATHS.SETTINGS,
    };
  }
  if (lower === '/change-password' || lower === '/password') {
    return {
      view: 'CHANGE_PASSWORD',
      tab: 'NOTIFICATION',
      chartScriptId: null,
      chartSignalId: null,
      path: ROUTE_PATHS.CHANGE_PASSWORD,
    };
  }
  if (lower === '/chart' || lower.startsWith('/chart/')) {
    const rawSeg = lower.startsWith('/chart/') ? cleanPath.slice('/chart/'.length) : '';
    const scriptId = rawSeg ? decodeURIComponent(rawSeg.split('/')[0]) : queryScript;
    return {
      view: 'CHART',
      tab: 'NOTIFICATION',
      chartScriptId: scriptId || null,
      chartSignalId: signalId,
      path: buildChartPath(scriptId, signalId),
    };
  }

  return {
    view: 'HOME',
    tab: 'NOTIFICATION',
    chartScriptId: null,
    chartSignalId: null,
    path: ROUTE_PATHS.HOME,
  };
}
