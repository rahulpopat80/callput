import { ChartIndicatorSeries } from '../../shared/types';

interface CacheEntry<T> {
  data: T;
  ts: number;
}

const CHART_CACHE = new Map<string, CacheEntry<ChartIndicatorSeries>>();
const DEFAULT_TTL_MS = 6000;
const MAX_CACHE_ENTRIES = 24;

export function getCachedChart(key: string, ttlMs = DEFAULT_TTL_MS): ChartIndicatorSeries | null {
  const hit = CHART_CACHE.get(key);
  if (!hit) return null;
  if (Date.now() - hit.ts > ttlMs) {
    return hit.data; // Return stale-while-revalidate so mobile charts appear immediately
  }
  return hit.data;
}

export function isCachedChartFresh(key: string, ttlMs = DEFAULT_TTL_MS): boolean {
  const hit = CHART_CACHE.get(key);
  if (!hit) return false;
  return Date.now() - hit.ts <= ttlMs;
}

export function setCachedChart(key: string, data: ChartIndicatorSeries): void {
  if (CHART_CACHE.size >= MAX_CACHE_ENTRIES && !CHART_CACHE.has(key)) {
    const oldestKey = CHART_CACHE.keys().next().value;
    if (oldestKey) CHART_CACHE.delete(oldestKey);
  }
  CHART_CACHE.set(key, { data, ts: Date.now() });
}
