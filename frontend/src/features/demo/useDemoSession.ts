import { useEffect, useMemo, useRef, useState } from "react";

import { useMe } from "@/features/auth/hooks";
import { wipeDemoData } from "@/features/demo/demoStorage";

export type DemoLevel = "off" | "normal" | "warning" | "critical" | "expired";

export interface DemoSessionState {
  isDemo: boolean;
  /** Milliseconds remaining; 0 when expired. */
  remainingMs: number;
  minutes: number;
  seconds: number;
  level: DemoLevel;
}

const TICK_MS = 1_000;

/**
 * Live demo countdown (T-331): ticks once per second while a demo session is
 * active, escalates amber at ≤5 min and red at ≤1 min, and reports expiry so
 * the banner can wipe browser demo storage and route to the restart screen.
 */
export function useDemoSession(): DemoSessionState {
  const { data: me } = useMe();
  const isDemo = Boolean(me?.user.is_demo);
  const expiresAt = me?.user.expires_at ?? null;
  const expiryMs = useMemo(() => {
    if (!expiresAt) return 0;
    const parsed = Date.parse(expiresAt);
    return Number.isNaN(parsed) ? 0 : parsed;
  }, [expiresAt]);

  const [remainingMs, setRemainingMs] = useState(() =>
    expiryMs ? Math.max(0, expiryMs - Date.now()) : 0,
  );
  const expiredRef = useRef(false);

  useEffect(() => {
    if (!isDemo || !expiryMs) {
      setRemainingMs(0);
      expiredRef.current = false;
      return;
    }
    const compute = () => Math.max(0, expiryMs - Date.now());
    setRemainingMs(compute());
    const timer = window.setInterval(() => setRemainingMs(compute()), TICK_MS);
    return () => window.clearInterval(timer);
  }, [isDemo, expiryMs]);

  const expired = isDemo && expiryMs > 0 && remainingMs <= 0;
  useEffect(() => {
    if (expired && !expiredRef.current) {
      expiredRef.current = true;
      wipeDemoData();
    }
    if (!expired) expiredRef.current = false;
  }, [expired]);

  const level: DemoLevel = !isDemo
    ? "off"
    : expired
      ? "expired"
      : remainingMs <= 60_000
        ? "critical"
        : remainingMs <= 5 * 60_000
          ? "warning"
          : "normal";

  return {
    isDemo,
    remainingMs,
    minutes: Math.floor(remainingMs / 60_000),
    seconds: Math.floor((remainingMs % 60_000) / 1_000),
    level,
  };
}
