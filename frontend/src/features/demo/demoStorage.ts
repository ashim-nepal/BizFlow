import adminFixtures from "./fixtures/demo_admin.json";
import userFixtures from "./fixtures/demo_user.json";

/**
 * Demo data layer (T-333): showcase fixtures live ONLY in namespaced
 * browser storage under `bizflow:demo:<orgId>` — never sent to the API and
 * never written to the database. Size-capped with quota fallback.
 */

const PREFIX = "bizflow:demo:";
/** Per-dataset JSON cap (T-333): 1 MB. */
const MAX_JSON_BYTES = 1_000_000;
/** Total demo storage budget across all orgs: 10 MB. */
const MAX_TOTAL_BYTES = 10_000_000;

export type DemoFlavor = "demo_admin" | "demo_user";

export interface DemoDataset {
  meta: { flavor: DemoFlavor; note?: string };
  customers: unknown[];
  projects: unknown[];
  tasks: unknown[];
  invoices: unknown[];
}

function demoKey(orgId: string): string {
  return `${PREFIX}${orgId}`;
}

function byteLength(value: string): number {
  // Approximate UTF-8 size without allocating a TextEncoder per call site.
  return new Blob([value]).size;
}

function allDemoKeys(): string[] {
  const keys: string[] = [];
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (key?.startsWith(PREFIX)) keys.push(key);
  }
  return keys;
}

export function demoStorageUsage(): number {
  return allDemoKeys().reduce((sum, key) => {
    const value = localStorage.getItem(key);
    return sum + (value ? byteLength(value) : 0);
  }, 0);
}

/** Read a demo dataset for the given workspace, if present. */
export function loadDemoData(orgId: string): DemoDataset | null {
  try {
    const raw = localStorage.getItem(demoKey(orgId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DemoDataset;
    if (!parsed || !Array.isArray(parsed.customers)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** Persist a dataset with the per-dataset and total size caps (quota-safe). */
export function saveDemoData(orgId: string, data: DemoDataset): boolean {
  const key = demoKey(orgId);
  let serialized: string;
  try {
    serialized = JSON.stringify(data);
  } catch {
    return false;
  }
  if (byteLength(serialized) > MAX_JSON_BYTES) return false;

  const evictOthers = () => {
    // Free budget from other demo workspaces before giving up.
    for (const otherKey of allDemoKeys()) {
      if (otherKey !== key) localStorage.removeItem(otherKey);
    }
  };

  const tryWrite = () => {
    try {
      localStorage.setItem(key, serialized);
      return true;
    } catch {
      return false;
    }
  };

  if (tryWrite()) return true;
  if (demoStorageUsage() > MAX_TOTAL_BYTES) {
    evictOthers();
    return tryWrite();
  }
  return false;
}

/** Remove one workspace's demo data, or everything when orgId is omitted. */
export function wipeDemoData(orgId?: string): void {
  if (orgId) {
    localStorage.removeItem(demoKey(orgId));
    return;
  }
  for (const key of allDemoKeys()) localStorage.removeItem(key);
}

/**
 * Load the flavor fixtures into storage on demo start (idempotent — an
 * already-stored dataset is left untouched so wipes/expiry stay authoritative).
 */
export function ensureDemoFixtures(orgId: string, flavor: DemoFlavor): DemoDataset | null {
  const existing = loadDemoData(orgId);
  if (existing) return existing;
  const fixtures =
    flavor === "demo_user"
      ? (userFixtures as unknown as DemoDataset)
      : (adminFixtures as unknown as DemoDataset);
  saveDemoData(orgId, fixtures);
  return loadDemoData(orgId) ?? fixtures;
}
