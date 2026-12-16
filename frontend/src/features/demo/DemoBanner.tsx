import { Clock3, Rocket } from "lucide-react";
import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/Button";
import { useLogout } from "@/features/auth/hooks";
import { wipeDemoData } from "@/features/demo/demoStorage";
import { useDemoSession } from "@/features/demo/useDemoSession";
import { cn } from "@/lib/cn";

const BANNER_HEIGHT = "44px";
const pad = (value: number) => String(value).padStart(2, "0");

/**
 * Fixed demo countdown bar (T-331): sits at z-50 above the app shell
 * (AppShell offsets itself via `--demo-banner-h`), amber at ≤5 min, red at
 * ≤1 min. On expiry it wipes browser demo storage and routes to the
 * demo-ended screen with a restart CTA.
 */
export function DemoBanner() {
  const session = useDemoSession();
  const navigate = useNavigate();
  const location = useLocation();
  const logout = useLogout();

  const visible = session.isDemo && !location.pathname.startsWith("/demo-ended");

  useEffect(() => {
    const root = document.documentElement;
    if (visible) {
      root.style.setProperty("--demo-banner-h", BANNER_HEIGHT);
    } else {
      root.style.removeProperty("--demo-banner-h");
    }
    return () => {
      root.style.removeProperty("--demo-banner-h");
    };
  }, [visible]);

  useEffect(() => {
    if (session.level !== "expired") return;
    wipeDemoData();
    if (!location.pathname.startsWith("/demo-ended")) {
      navigate("/demo-ended", { replace: true });
    }
    // One-shot per expiry (session.level stays "expired" until sign-out).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.level]);

  if (!visible || session.level === "off" || session.level === "expired") return null;

  const critical = session.level === "critical";

  const onEndEarly = async () => {
    wipeDemoData();
    try {
      await logout.mutateAsync();
    } finally {
      navigate("/", { replace: true });
    }
  };

  return (
    <div
      role="timer"
      aria-live="polite"
      aria-label="Demo session countdown"
      className={cn(
        "fixed inset-x-0 top-0 z-50 flex items-center justify-between gap-3 px-4 text-sm font-medium shadow-sm sm:px-6",
        critical
          ? "bg-rose-600 text-white"
          : session.level === "warning"
            ? "bg-amber-500 text-amber-950"
            : "bg-ink-900 text-white",
      )}
      style={{ height: BANNER_HEIGHT }}
    >
      <p className="flex min-w-0 items-center gap-2">
        <Clock3 className="size-4 shrink-0" aria-hidden />
        <span className="truncate">
          Demo session ends in{" "}
          <strong className="tabular-nums">
            {session.minutes}:{pad(session.seconds)}
          </strong>
          {critical ? " — save your work!" : " — this is a sandbox, nothing is saved."}
        </span>
      </p>
      <div className="flex shrink-0 items-center gap-2">
        <Button
          variant="ghost"
          size="sm"
          className={cn(
            "text-white hover:bg-white/15",
            session.level === "warning" && "text-amber-950 hover:bg-amber-950/10",
          )}
          onClick={() => void onEndEarly()}
        >
          End demo
        </Button>
        <span className="hidden items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 text-xs font-semibold sm:inline-flex">
          <Rocket className="size-3.5" aria-hidden />
          Sandbox
        </span>
      </div>
    </div>
  );
}
