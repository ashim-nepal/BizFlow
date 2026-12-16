import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

import { useMe } from "@/features/auth/hooks";
import { getOrganizationId, setOrganizationId as persistOrganizationId } from "@/lib/api";

interface WorkspaceContextValue {
  selectedOrganizationId: string | null;
  setSelectedOrganizationId: (id: string | null) => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

/**
 * Single source of truth for the active workspace (T-348 portal hardening).
 * The selection is persisted to localStorage (via the api helper, which also
 * stamps the X-Organization-Id header) and mirrored into React state so every
 * org-scoped query key can include it — switching workspaces therefore swaps
 * to that workspace's data only, never a blend of the previous one.
 */
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [selectedOrganizationId, setSelected] = useState<string | null>(() => getOrganizationId());

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      selectedOrganizationId,
      setSelectedOrganizationId: (id: string | null) => {
        setSelected(id);
        persistOrganizationId(id);
      },
    }),
    [selectedOrganizationId],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error("useWorkspace must be used within WorkspaceProvider");
  return ctx;
}

/**
 * The workspace every portal query must scope to. Prefers the explicit
 * selection (validated against the user's memberships, so a stale id from a
 * previous session/user can never leak), then the backend-resolved active
 * organization, then the first membership. Superadmins may select any org.
 */
export function useActiveOrganizationId(): string | null {
  const { selectedOrganizationId } = useWorkspace();
  const { data } = useMe();

  if (!data) return selectedOrganizationId;

  const memberships = data.memberships ?? [];
  const isSelectedMember = memberships.some(
    (m) => m.organization_id === selectedOrganizationId,
  );
  if (
    selectedOrganizationId &&
    (isSelectedMember || data.user.platform_role === "superadmin")
  ) {
    return selectedOrganizationId;
  }

  return (
    data.active_organization?.organization_id ??
    memberships[0]?.organization_id ??
    null
  );
}
