import { RefreshCw, Save, Sparkles, Timer, Trash2, Users } from "lucide-react";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { PageLoading } from "@/components/layout/AppShell";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/toast-context";
import {
  adminKeys,
  useAdminDemoConfig,
  usePurgeDemos,
  useUpdateDemoConfig,
} from "@/features/admin/hooks";
import { errorMessage } from "@/lib/errors";
import { logError } from "@/lib/logger";
import type { AdminDemoConfig } from "@/lib/types";

const TTL_MIN = 30;
const TTL_MAX = 120;
const MAX_ACTIVE_MIN = 1;
const MAX_ACTIVE_MAX = 1000;

function SettingsForm({ config }: { config: AdminDemoConfig }) {
  const toast = useToast();
  const update = useUpdateDemoConfig();
  const [ttl, setTtl] = useState(String(config.ttl_minutes));
  const [maxActive, setMaxActive] = useState(String(config.max_active));
  const [applyToActive, setApplyToActive] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setError(null);
    const ttlMinutes = Number(ttl);
    const maxActiveValue = Number(maxActive);

    if (
      !Number.isInteger(ttlMinutes) ||
      ttlMinutes < TTL_MIN ||
      ttlMinutes > TTL_MAX
    ) {
      setError(`Demo duration must be a whole number between ${TTL_MIN} and ${TTL_MAX} minutes.`);
      return;
    }
    if (
      !Number.isInteger(maxActiveValue) ||
      maxActiveValue < MAX_ACTIVE_MIN ||
      maxActiveValue > MAX_ACTIVE_MAX
    ) {
      setError(
        `The concurrent demo cap must be between ${MAX_ACTIVE_MIN} and ${MAX_ACTIVE_MAX}.`,
      );
      return;
    }

    try {
      const result = await update.mutateAsync({
        ttl_minutes: ttlMinutes,
        max_active: maxActiveValue,
        apply_to_active: applyToActive,
      });
      setApplyToActive(false);
      toast.success(
        applyToActive
          ? `Demo settings saved — live demos now expire in ${result.ttl_minutes} minutes`
          : `Demo settings saved — new demos expire in ${result.ttl_minutes} minutes`,
      );
    } catch (err) {
      logError("admin:update-demo-config", err);
      setError(errorMessage(err));
    }
  };

  return (
    <Card className="space-y-4">
      <div className="flex items-center gap-2">
        <span className="flex size-9 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
          <Timer className="size-4.5" aria-hidden />
        </span>
        <div>
          <h3 className="font-semibold tracking-tight text-slate-900">Runtime controls</h3>
          <p className="text-xs text-slate-500">Applied instantly to every new demo account.</p>
        </div>
      </div>

      {error && <Alert variant="error">{error}</Alert>}

      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Demo duration (minutes)"
          type="number"
          min={TTL_MIN}
          max={TTL_MAX}
          value={ttl}
          onChange={(event) => setTtl(event.target.value)}
          hint={`Between ${TTL_MIN} and ${TTL_MAX} minutes.`}
        />
        <Input
          label="Concurrent demo cap"
          type="number"
          min={MAX_ACTIVE_MIN}
          max={MAX_ACTIVE_MAX}
          value={maxActive}
          onChange={(event) => setMaxActive(event.target.value)}
          hint="Maximum unexpired demo accounts at once."
        />
      </div>

      <label className="flex items-start gap-2.5 text-sm text-slate-700">
        <input
          type="checkbox"
          checked={applyToActive}
          onChange={(event) => setApplyToActive(event.target.checked)}
          className="mt-0.5 size-4 rounded border-slate-300 accent-brand-600"
        />
        <span>
          Also re-time accounts that are already live
          <span className="block text-xs text-slate-500">
            Each active demo gets a fresh window of the new duration, counted from now.
          </span>
        </span>
      </label>

      <div className="flex justify-end">
        <Button
          onClick={save}
          loading={update.isPending}
          icon={<Save className="size-4" aria-hidden />}
        >
          Save demo settings
        </Button>
      </div>
    </Card>
  );
}

function ReadOnlySettings({ config }: { config: AdminDemoConfig }) {
  const rows = [
    {
      label: "Demo mode",
      value: (
        <Badge variant={config.enabled ? "success" : "neutral"} dot>
          {config.enabled ? "Enabled" : "Disabled"}
        </Badge>
      ),
      hint: "Boot-time setting (DEMO_ACCOUNTS_ENABLED).",
    },
    {
      label: "Per-IP creation limit",
      value: `${config.max_per_ip_per_hour} / hour`,
      hint: "Boot-time rate limit; restart the API to change it.",
    },
    {
      label: "Self-signup mode",
      value: config.self_signup_mode,
      hint: "Controlled by the server environment.",
    },
  ];

  return (
    <Card className="space-y-4">
      <div className="flex items-center gap-2">
        <span className="flex size-9 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
          <Users className="size-4.5" aria-hidden />
        </span>
        <div>
          <h3 className="font-semibold tracking-tight text-slate-900">Server configuration</h3>
          <p className="text-xs text-slate-500">Read-only values that need a restart.</p>
        </div>
      </div>
      <dl className="space-y-3">
        {rows.map((row) => (
          <div key={row.label} className="rounded-lg border border-slate-200 p-3">
            <dt className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              {row.label}
            </dt>
            <dd className="mt-1 text-lg font-semibold tracking-tight text-slate-900">
              {row.value}
            </dd>
            <p className="mt-0.5 text-xs text-slate-400">{row.hint}</p>
          </div>
        ))}
      </dl>
    </Card>
  );
}

export function DemoTab() {
  const toast = useToast();
  const qc = useQueryClient();
  const config = useAdminDemoConfig();
  const purge = usePurgeDemos();
  const [purgeOpen, setPurgeOpen] = useState(false);

  if (config.isLoading) return <PageLoading />;
  if (config.isError || !config.data) {
    return <Alert variant="error">Couldn't load demo settings. Refresh and try again.</Alert>;
  }

  const data = config.data;

  const onPurge = async () => {
    try {
      const result = await purge.mutateAsync();
      setPurgeOpen(false);
      toast.success(
        result.purged === 0
          ? "No demo accounts were running"
          : `Removed ${result.purged} demo account${result.purged === 1 ? "" : "s"}`,
      );
    } catch (error) {
      logError("admin:purge-demos", error);
      toast.error(errorMessage(error));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900">
            Demo &amp; signup settings
          </h2>
          <p className="text-sm text-slate-500">
            Tune demo access at runtime. New demo accounts pick up these values immediately.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            void qc.invalidateQueries({ queryKey: adminKeys.demoConfig });
            void qc.invalidateQueries({ queryKey: adminKeys.stats });
          }}
          icon={<RefreshCw className="size-3.5" aria-hidden />}
        >
          Refresh
        </Button>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <SettingsForm
          key={`${data.ttl_minutes}-${data.max_active}`}
          config={data}
        />
        <ReadOnlySettings config={data} />
      </div>

      <Card className="border-red-200 bg-red-50/40">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-red-100 text-red-600">
              <Sparkles className="size-4.5" aria-hidden />
            </span>
            <div>
              <h3 className="font-semibold tracking-tight text-slate-900">Purge demo accounts</h3>
              <p className="text-sm text-slate-600">
                Instantly delete every demo user and demo workspace, freeing all slots. Permanent
                accounts are untouched.
              </p>
            </div>
          </div>
          <Button
            variant="danger"
            onClick={() => setPurgeOpen(true)}
            icon={<Trash2 className="size-4" aria-hidden />}
          >
            Purge demos
          </Button>
        </div>
      </Card>

      <Alert variant="info">
        Demo mode and the per-IP creation limit are wired at process start, so changing them needs a
        backend restart. Duration and the concurrency cap are stored in the database and apply
        without a restart.
      </Alert>

      <Dialog
        open={purgeOpen}
        onClose={() => setPurgeOpen(false)}
        title="Purge all demo accounts?"
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setPurgeOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={purge.isPending}
              onClick={onPurge}
              icon={<Trash2 className="size-4" aria-hidden />}
            >
              Purge demos
            </Button>
          </>
        }
      >
        <Alert variant="error" title="This cannot be undone">
          Every demo account and its demo workspace will be deleted immediately. Anyone using a demo
          session is signed out.
        </Alert>
      </Dialog>
    </div>
  );
}
