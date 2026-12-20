import { useEffect, useState } from 'react';

/**
 * Lightweight shared clock tick so "1 Min ago" relative timestamps stay live.
 */
export function useNowTick(intervalMs = 15000): number {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return nowMs;
}
