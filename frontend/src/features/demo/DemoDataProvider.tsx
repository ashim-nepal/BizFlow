import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

import { useMe } from "@/features/auth/hooks";
import {
  ensureDemoFixtures,
  loadDemoData,
  wipeDemoData,
  type DemoDataset,
} from "@/features/demo/demoStorage";
import { useActiveOrganizationId } from "@/features/workspace/WorkspaceContext";

interface DemoDataContextValue {
  /** Fixture dataset for the active demo workspace, or null when not a demo. */
  dataset: DemoDataset | null;
  isDemo: boolean;
}

const DemoDataContext = createContext<DemoDataContextValue>({
  dataset: null,
  isDemo: false,
});

/**
 * Swaps in the client-side showcase dataset (T-333) only while
 * `me.is_demo` — fixtures are loaded into namespaced browser storage on
 * demo start and never leave the browser.
 */
export function DemoDataProvider({ children }: { children: ReactNode }) {
  const { data: me } = useMe();
  const activeOrgId = useActiveOrganizationId();
  const isDemo = Boolean(me?.user.is_demo);
  const [dataset, setDataset] = useState<DemoDataset | null>(null);

  useEffect(() => {
    if (!isDemo || !activeOrgId || !me) {
      setDataset(null);
      return;
    }
    const flavor = me.user.demo_type === "demo_user" ? "demo_user" : "demo_admin";
    setDataset(ensureDemoFixtures(activeOrgId, flavor));
  }, [isDemo, activeOrgId, me]);

  // Belt-and-braces: purge demo browser data when the session is not a demo.
  useEffect(() => {
    if (!isDemo) wipeDemoData();
  }, [isDemo]);

  const value = useMemo(() => ({ dataset, isDemo }), [dataset, isDemo]);
  return <DemoDataContext.Provider value={value}>{children}</DemoDataContext.Provider>;
}

export function useDemoData(): DemoDataContextValue {
  return useContext(DemoDataContext);
}

/**
 * Reads the demo dataset for list pages. Returns `null` for regular users so
 * callers fall back to the API unchanged.
 */
export function useDemoDataset(): DemoDataset | null {
  const { dataset, isDemo } = useDemoData();
  return isDemo ? dataset : null;
}

/** Reload helper used after fixture-level interactions. */
export function useDemoDatasetRefresh(): () => void {
  const activeOrgId = useActiveOrganizationId();
  return () => {
    if (activeOrgId) loadDemoData(activeOrgId);
  };
}
