import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Download,
  Fingerprint,
  FolderKanban,
  Gauge,
  KeyRound,
  ListTodo,
  Lock,
  Quote,
  Receipt,
  Rocket,
  ScrollText,
  ShieldCheck,
  Sparkles,
  Star,
  UserPlus,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/toast-context";
import { env } from "@/config/env";
import { useDemoConfig, useDemoLogin, useMe } from "@/features/auth/hooks";
import { errorMessage } from "@/lib/errors";
import { usePageTitle } from "@/lib/usePageTitle";

type DemoType = "demo_admin" | "demo_user";

const YEAR = new Date().getFullYear();

const NAV_LINKS = [
  { label: "Features", href: "#features" },
  { label: "How it works", href: "#how-it-works" },
  { label: "Security", href: "#security" },
  { label: "Testimonials", href: "#testimonials" },
] as const;

const SOCIAL_PROOF = [
  "Northwind",
  "Acme Corp",
  "Lumen Labs",
  "Vertex Studio",
  "Harbor Co",
  "PixelWorks",
] as const;

interface Feature {
  icon: LucideIcon;
  title: string;
  text: string;
}

const FEATURES: Feature[] = [
  {
    icon: FolderKanban,
    title: "Projects & tasks",
    text: "Plan work, assign owners, and track what's due this week — projects and tasks stay in one shared view for the whole workspace.",
  },
  {
    icon: Receipt,
    title: "Invoices & collections",
    text: "Send professional invoices with server-calculated totals, record payments, and see outstanding balances at a glance. No calculator required.",
  },
  {
    icon: Users,
    title: "Team & roles",
    text: "Invite teammates by email and assign owner, admin, or member roles. Permissions are enforced on the server, not just hidden in the UI.",
  },
  {
    icon: ScrollText,
    title: "Activity audit trail",
    text: "Every critical action — sign-ins, invoice changes, member invites — is written to an append-only audit log your team can review.",
  },
  {
    icon: Download,
    title: "Privacy & export",
    text: "Your data stays your data. Export your workspace or account data on demand, and delete your account whenever you're ready to leave.",
  },
  {
    icon: Sparkles,
    title: "Demo mode",
    text: "Explore a full sandbox workspace in seconds — no signup, no credit card. Demo data resets automatically when the session ends.",
  },
];

const STEPS = [
  {
    icon: Rocket,
    step: "01",
    title: "Create your workspace",
    text: "Sign up in under a minute and get a private workspace for your business — customers, projects, and billing included from day one.",
  },
  {
    icon: UserPlus,
    step: "02",
    title: "Invite your team",
    text: "Add customers and teammates, set their roles, and organise work into projects with clear owners and due dates.",
  },
  {
    icon: Wallet,
    step: "03",
    title: "Deliver & get paid",
    text: "Track progress in the dashboard, invoice for the work, record payments, and follow up on anything outstanding.",
  },
] as const;

const SECURITY_ITEMS: Feature[] = [
  {
    icon: Building2,
    title: "Tenant isolation",
    text: "Every query is scoped to your workspace. One customer's data is never visible to another — enforced on the server.",
  },
  {
    icon: KeyRound,
    title: "Revocable sessions",
    text: "Server-side sessions you can review and revoke anywhere. Sign out everywhere with one click if a device is lost.",
  },
  {
    icon: ShieldCheck,
    title: "CSRF protection",
    text: "State-changing requests require a CSRF token tied to your session, blocking forged cross-site actions.",
  },
  {
    icon: ScrollText,
    title: "Audit logs",
    text: "Security-sensitive actions are recorded in an append-only activity feed — who did what, and when.",
  },
  {
    icon: Fingerprint,
    title: "Argon2id passwords",
    text: "Passwords are hashed with Argon2id, the current industry standard for credential storage, and never stored in plain text.",
  },
  {
    icon: Gauge,
    title: "Rate limiting & validation",
    text: "Auth and write endpoints are rate-limited and every payload is validated server-side before it touches your data.",
  },
];

const TESTIMONIALS = [
  {
    quote:
      "We replaced three spreadsheets and a shared inbox with BizFlow. Month-end invoicing went from a full afternoon to about fifteen minutes.",
    name: "Maya Chen",
    role: "Operations Manager, Northwind",
    initials: "MC",
  },
  {
    quote:
      "The audit trail is the feature I didn't know I needed. When a client asks who changed an invoice, I can answer in seconds.",
    name: "Daniel Okafor",
    role: "Founder, Harbor Co",
    initials: "DO",
  },
  {
    quote:
      "Roles actually mean something here. My team sees exactly what they're meant to see — and nothing else. That peace of mind is rare.",
    name: "Priya Nair",
    role: "Finance Lead, Lumen Labs",
    initials: "PN",
  },
] as const;

const CHART_BARS = [38, 54, 44, 68, 58, 82] as const;

/** Decorative product preview built from divs — hidden from assistive tech. */
function MockDashboardPreview() {
  return (
    <div aria-hidden="true" className="relative mx-auto w-full max-w-xl lg:mx-0">
      <div className="brand-gradient-soft absolute -inset-6 rounded-[2rem] opacity-25 blur-2xl" />
      <div className="card-shadow relative overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {/* Window chrome */}
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
          <div className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-full bg-slate-200" />
            <span className="size-2.5 rounded-full bg-slate-200" />
            <span className="size-2.5 rounded-full bg-slate-200" />
          </div>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-500">
            Acme Workspace
          </span>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600">
            <span className="glow-dot size-1.5 rounded-full bg-emerald-400" />
            Live
          </span>
        </div>

        <div className="space-y-4 p-5 sm:p-6">
          {/* KPI row */}
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-xl bg-slate-50 p-3.5">
              <p className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
                Collected
              </p>
              <p className="mt-1 text-base font-bold text-slate-900 sm:text-lg">$48,290</p>
              <p className="mt-0.5 text-[11px] font-semibold text-emerald-600">▲ 12.4%</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3.5">
              <p className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
                Open invoices
              </p>
              <p className="mt-1 text-base font-bold text-slate-900 sm:text-lg">8</p>
              <p className="mt-0.5 text-[11px] font-medium text-slate-400">$6,240 due</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3.5">
              <p className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
                Due this week
              </p>
              <p className="mt-1 text-base font-bold text-slate-900 sm:text-lg">14</p>
              <p className="mt-0.5 text-[11px] font-semibold text-amber-600">3 overdue</p>
            </div>
          </div>

          {/* Mini chart */}
          <div className="rounded-xl border border-slate-100 p-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-700">Collections</p>
              <p className="text-[11px] text-slate-400">Last 6 months</p>
            </div>
            <div className="mt-3 flex h-24 items-end gap-2 sm:gap-3">
              {CHART_BARS.map((height, index) => (
                <div
                  key={index}
                  style={{ height: `${height}%` }}
                  className={`flex-1 rounded-t-md ${
                    index === CHART_BARS.length - 1
                      ? "brand-gradient"
                      : "bg-gradient-to-t from-brand-600/70 to-cyan-300/70"
                  }`}
                />
              ))}
            </div>
          </div>

          {/* Activity rows */}
          <ul className="space-y-2.5 text-[13px]">
            <li className="flex items-center justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2.5">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                  <CheckCircle2 className="size-4" />
                </span>
                <span className="truncate font-medium text-slate-700">
                  Invoice INV-1042 paid
                </span>
              </span>
              <span className="shrink-0 font-semibold text-slate-900">$2,400</span>
            </li>
            <li className="flex items-center justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2.5">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                  <ListTodo className="size-4" />
                </span>
                <span className="truncate font-medium text-slate-700">
                  Website redesign — homepage draft
                </span>
              </span>
              <span className="shrink-0 rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700">
                In progress
              </span>
            </li>
            <li className="flex items-center justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2.5">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-violet-50 text-violet-600">
                  <Users className="size-4" />
                </span>
                <span className="truncate font-medium text-slate-700">
                  Sara joined as Member
                </span>
              </span>
              <span className="shrink-0 text-[11px] text-slate-400">2h ago</span>
            </li>
          </ul>
        </div>
      </div>

      {/* Floating confirmation card */}
      <div className="card-shadow absolute -bottom-5 left-4 hidden items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 sm:flex lg:-left-6">
        <span className="flex size-9 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
          <CheckCircle2 className="size-5" />
        </span>
        <span>
          <span className="block text-sm font-semibold text-slate-900">Payment received</span>
          <span className="block text-xs text-slate-500">INV-1042 · $2,400 · just now</span>
        </span>
      </div>
    </div>
  );
}

export function LandingPage() {
  usePageTitle("BizFlow — Run your business, not your spreadsheets");
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const meQuery = useMe();
  const me = meQuery.data ?? null;
  const demoConfig = useDemoConfig();
  const demoLogin = useDemoLogin();
  const [pendingDemo, setPendingDemo] = useState<DemoType | null>(null);

  const showDemo = !me && env.demoMode && Boolean(demoConfig.data?.enabled);
  const slotsFull = demoConfig.data?.slots_free === false;
  const maxActive = demoConfig.data?.max_active ?? 50;
  const retryAfterSeconds = demoConfig.data?.retry_after_seconds ?? null;
  const retryMinutes = retryAfterSeconds
    ? Math.max(1, Math.ceil(retryAfterSeconds / 60))
    : null;
  const slotsMessage = `All ${maxActive} demo spots are taken — ${
    retryMinutes ? `free in ~${retryMinutes} min` : "free in a few min"
  }`;

  // `useDemoConfig` already refetches every 45s (features/auth/hooks.ts);
  // while demo is full we also invalidate on the same cadence so a freed
  // slot appears without a manual refresh on slow connections.
  useEffect(() => {
    if (!slotsFull) return;
    const id = window.setInterval(() => {
      void queryClient.invalidateQueries({ queryKey: ["auth", "demo-config"] });
    }, 45_000);
    return () => window.clearInterval(id);
  }, [slotsFull, queryClient]);

  const startDemo = async (type: DemoType) => {
    setPendingDemo(type);
    try {
      await demoLogin.mutateAsync(type);
      toast.success(
        type === "demo_admin"
          ? "Welcome! You're exploring as a demo admin."
          : "Welcome! You're exploring as a demo user.",
      );
      navigate("/", { replace: true });
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPendingDemo(null);
    }
  };

  const renderDemoButtons = () => {
    if (!showDemo) return null;

    if (slotsFull) {
      return (
        <Button
          variant="outline"
          size="md"
          disabled
          className="w-full max-w-full sm:w-auto"
          aria-label={slotsMessage}
        >
          {slotsMessage}
        </Button>
      );
    }

    return (
      <>
        <Button
          variant="outline"
          size="lg"
          loading={pendingDemo === "demo_admin"}
          disabled={pendingDemo !== null && pendingDemo !== "demo_admin"}
          icon={<Sparkles className="size-4 text-brand-500" aria-hidden />}
          onClick={() => void startDemo("demo_admin")}
        >
          Try as Demo Admin
        </Button>
        <Button
          variant="outline"
          size="lg"
          loading={pendingDemo === "demo_user"}
          disabled={pendingDemo !== null && pendingDemo !== "demo_user"}
          onClick={() => void startDemo("demo_user")}
        >
          Try as Demo User
        </Button>
      </>
    );
  };

  const openDashboard = () => navigate("/dashboard");

  return (
    <div className="min-h-screen bg-white text-slate-800">
      {/* ------------------------------------------------------------------ */}
      {/* Sticky nav                                                          */}
      {/* ------------------------------------------------------------------ */}
      <header className="sticky top-0 z-50 border-b border-slate-200/70 bg-white/85 backdrop-blur">
        <nav
          aria-label="Primary"
          className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:gap-4 sm:px-6 lg:px-8"
        >
          <Link to="/" aria-label="BizFlow home" className="shrink-0">
            <img src="/appLogo/app-full-logo.png" alt="BizFlow" className="h-8 w-auto sm:h-9" />
          </Link>

          <div className="hidden items-center gap-1 lg:flex">
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="rounded-lg px-3.5 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
              >
                {link.label}
              </a>
            ))}
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            {me ? (
              <Button
                size="md"
                icon={<ArrowRight className="size-4" aria-hidden />}
                iconPosition="right"
                onClick={openDashboard}
              >
                Open dashboard
              </Button>
            ) : (
              <>
                <Link
                  to="/login"
                  className="inline-flex items-center rounded-lg px-2 py-2 text-sm font-semibold whitespace-nowrap text-slate-700 transition-colors hover:text-brand-700 sm:px-3"
                >
                  Sign in
                </Link>
                <Button size="md" onClick={() => navigate("/register")}>
                  Get started
                </Button>
              </>
            )}
          </div>
        </nav>
      </header>

      <main>
        {/* ---------------------------------------------------------------- */}
        {/* Hero                                                              */}
        {/* ---------------------------------------------------------------- */}
        <section className="relative overflow-hidden bg-gradient-to-b from-brand-50/80 via-white to-white">
          <div
            className="brand-gradient-soft pointer-events-none absolute -top-32 right-[-10%] size-96 rounded-full opacity-20 blur-3xl"
            aria-hidden
          />
          <div className="relative mx-auto grid max-w-7xl items-center gap-14 px-4 pt-14 pb-20 sm:px-6 lg:grid-cols-2 lg:px-8 lg:pt-20 lg:pb-28">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-white/80 px-3.5 py-1.5 text-xs font-semibold tracking-wide text-brand-700 uppercase">
                <span className="glow-dot size-1.5 rounded-full bg-emerald-400" aria-hidden />
                Security-first business platform
              </span>

              <h1 className="mt-6 text-4xl leading-[1.08] font-bold tracking-tight text-slate-900 sm:text-5xl">
                Run your business,
                <br />
                <span className="brand-text-gradient">not your spreadsheets.</span>
              </h1>

              <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-500 sm:text-lg">
                Customers, projects, tasks and invoicing in one secure workspace — so your team
                spends less time chasing updates across tabs and more time delivering work and
                getting paid.
              </p>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                {me ? (
                  <Button
                    size="lg"
                    icon={<ArrowRight className="size-4" aria-hidden />}
                    iconPosition="right"
                    onClick={openDashboard}
                  >
                    Open dashboard
                  </Button>
                ) : (
                  <Button
                    size="lg"
                    icon={<ArrowRight className="size-4" aria-hidden />}
                    iconPosition="right"
                    onClick={() => navigate("/register")}
                  >
                    Get started free
                  </Button>
                )}
                {renderDemoButtons()}
                {me && (
                  <a
                    href="#features"
                    className="inline-flex h-12 items-center justify-center rounded-lg border border-slate-300 bg-white px-6 text-[15px] font-semibold tracking-tight text-slate-700 transition-all hover:border-slate-400 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
                  >
                    Explore features
                  </a>
                )}
              </div>

              <div className="mt-5 space-y-1.5 text-sm">
                {!me && (
                  <p className="text-slate-500">
                    Free to start · No credit card required
                  </p>
                )}
                {showDemo && !slotsFull && (
                  <p className="text-xs text-slate-400">
                    No signup needed · {demoConfig.data?.ttl_minutes ?? 40}-minute demo sandbox ·
                    Demo data resets automatically
                  </p>
                )}
                {me && (
                  <p className="text-slate-500">
                    Signed in as{" "}
                    <span className="font-semibold text-slate-700">{me.user.email}</span>
                  </p>
                )}
              </div>
            </div>

            <MockDashboardPreview />
          </div>
        </section>

        {/* ---------------------------------------------------------------- */}
        {/* Social proof                                                      */}
        {/* ---------------------------------------------------------------- */}
        <section aria-label="Trusted by teams" className="border-y border-slate-100 bg-slate-50/60">
          <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
            <p className="text-center text-xs font-semibold tracking-widest text-slate-400 uppercase">
              Trusted by operations, finance and delivery teams at
            </p>
            <ul
              className="mt-5 flex flex-wrap items-center justify-center gap-x-8 gap-y-3"
              aria-label="Customer logos"
            >
              {SOCIAL_PROOF.map((name) => (
                <li
                  key={name}
                  className="text-base font-bold tracking-tight text-slate-400/90 sm:text-lg"
                >
                  {name}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ---------------------------------------------------------------- */}
        {/* Features                                                          */}
        {/* ---------------------------------------------------------------- */}
        <section id="features" className="scroll-mt-24 bg-white">
          <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 sm:py-24 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-sm font-bold tracking-widest text-brand-600 uppercase">
                Everything in one place
              </p>
              <h2 className="mt-3 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
                One workspace for the business side of work
              </h2>
              <p className="mt-4 text-base leading-relaxed text-slate-500">
                Stop stitching together spreadsheets, inboxes and side conversations. BizFlow
                keeps every customer, project and invoice connected.
              </p>
            </div>

            <ul className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((feature) => (
                <li
                  key={feature.title}
                  className="card-shadow rounded-2xl border border-slate-200 bg-white p-6 transition-all duration-150 hover:-translate-y-0.5 hover:border-brand-200"
                >
                  <span className="flex size-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                    <feature.icon className="size-5" aria-hidden />
                  </span>
                  <h3 className="mt-4 text-base font-bold tracking-tight text-slate-900">
                    {feature.title}
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-500">{feature.text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ---------------------------------------------------------------- */}
        {/* How it works                                                      */}
        {/* ---------------------------------------------------------------- */}
        <section id="how-it-works" className="scroll-mt-24 border-y border-slate-100 bg-slate-50/60">
          <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 sm:py-24 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-sm font-bold tracking-widest text-brand-600 uppercase">
                How it works
              </p>
              <h2 className="mt-3 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
                Up and running in three steps
              </h2>
              <p className="mt-4 text-base leading-relaxed text-slate-500">
                From signup to your first paid invoice — without a migration project.
              </p>
            </div>

            <ol className="relative mt-12 grid gap-5 md:grid-cols-3">
              <span
                className="absolute top-10 right-[16%] left-[16%] hidden border-t border-dashed border-slate-300 md:block"
                aria-hidden
              />
              {STEPS.map((step) => (
                <li
                  key={step.step}
                  className="card-shadow relative rounded-2xl border border-slate-200 bg-white p-6"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex size-11 items-center justify-center rounded-xl bg-ink-900 text-white">
                      <step.icon className="size-5" aria-hidden />
                    </span>
                    <span className="text-sm font-bold tracking-widest text-slate-300" aria-hidden>
                      {step.step}
                    </span>
                  </div>
                  <h3 className="mt-4 text-base font-bold tracking-tight text-slate-900">
                    {step.title}
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-500">{step.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ---------------------------------------------------------------- */}
        {/* Security                                                          */}
        {/* ---------------------------------------------------------------- */}
        <section id="security" className="dark-panel relative scroll-mt-24 overflow-hidden text-white">
          <div className="dark-grid absolute inset-0" aria-hidden />
          <div className="relative mx-auto max-w-7xl px-4 py-20 sm:px-6 sm:py-24 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3.5 py-1.5 text-xs font-semibold tracking-wide text-slate-300 uppercase">
                <Lock className="size-3.5" aria-hidden />
                Security by design
              </span>
              <h2 className="mt-5 text-3xl font-bold tracking-tight sm:text-4xl">
                Built like access control actually matters
              </h2>
              <p className="mt-4 text-base leading-relaxed text-slate-300/90">
                Your business data deserves more than a login form. BizFlow enforces tenant
                isolation, session security and auditability on the server — on every single
                request.
              </p>
            </div>

            <ul className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {SECURITY_ITEMS.map((item) => (
                <li
                  key={item.title}
                  className="rounded-2xl border border-white/10 bg-white/[0.06] p-6 backdrop-blur"
                >
                  <span className="flex size-11 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] text-brand-300">
                    <item.icon className="size-5" aria-hidden />
                  </span>
                  <h3 className="mt-4 text-base font-bold tracking-tight text-white">
                    {item.title}
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-400">{item.text}</p>
                </li>
              ))}
            </ul>

            <p className="mt-10 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-center text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <Lock className="size-3.5" aria-hidden />
                TLS-encrypted transport
              </span>
              <span aria-hidden>·</span>
              <span>Multi-tenant isolation on every query</span>
              <span aria-hidden>·</span>
              <span>Append-only audit logs</span>
            </p>
          </div>
        </section>

        {/* ---------------------------------------------------------------- */}
        {/* Testimonials                                                      */}
        {/* ---------------------------------------------------------------- */}
        <section id="testimonials" className="scroll-mt-24 bg-white">
          <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 sm:py-24 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-sm font-bold tracking-widest text-brand-600 uppercase">
                Loved by busy teams
              </p>
              <h2 className="mt-3 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
                Teams that closed the spreadsheet tabs
              </h2>
            </div>

            <ul className="mt-12 grid gap-5 md:grid-cols-3">
              {TESTIMONIALS.map((testimonial) => (
                <li
                  key={testimonial.name}
                  className="card-shadow flex flex-col rounded-2xl border border-slate-200 bg-slate-50/60 p-6"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex text-amber-400" aria-label="Rated 5 out of 5 stars">
                      {Array.from({ length: 5 }).map((_, index) => (
                        <Star key={index} className="size-4 fill-current" aria-hidden />
                      ))}
                    </span>
                    <Quote className="size-5 text-brand-200" aria-hidden />
                  </div>
                  <blockquote className="mt-4 flex-1">
                    <p className="text-sm leading-relaxed text-slate-600">“{testimonial.quote}”</p>
                  </blockquote>
                  <footer className="mt-5 flex items-center gap-3 border-t border-slate-200/70 pt-4">
                    <span
                      className="brand-gradient flex size-10 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                      aria-hidden
                    >
                      {testimonial.initials}
                    </span>
                    <span>
                      <span className="block text-sm font-semibold text-slate-900">
                        {testimonial.name}
                      </span>
                      <span className="block text-xs text-slate-500">{testimonial.role}</span>
                    </span>
                  </footer>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ---------------------------------------------------------------- */}
        {/* Final CTA                                                         */}
        {/* ---------------------------------------------------------------- */}
        <section aria-label="Get started with BizFlow" className="bg-slate-50/60">
          <div className="mx-auto max-w-7xl px-4 pb-20 sm:px-6 sm:pb-24 lg:px-8">
            <div className="dark-panel relative overflow-hidden rounded-[2rem] px-6 py-14 text-center text-white sm:px-12 sm:py-16">
              <div className="dark-grid absolute inset-0" aria-hidden />
              <div className="relative mx-auto max-w-2xl">
                <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
                  Ready to run your business,
                  <br className="hidden sm:block" />{" "}
                  <span className="brand-text-gradient">not your spreadsheets?</span>
                </h2>
                <p className="mt-4 text-base leading-relaxed text-slate-300/90">
                  Create your workspace in under a minute — or take the demo for a spin first. No
                  credit card, no sales call.
                </p>
                <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row sm:flex-wrap">
                  {me ? (
                    <Button
                      size="lg"
                      icon={<ArrowRight className="size-4" aria-hidden />}
                      iconPosition="right"
                      onClick={openDashboard}
                    >
                      Open dashboard
                    </Button>
                  ) : (
                    <Button
                      size="lg"
                      icon={<ArrowRight className="size-4" aria-hidden />}
                      iconPosition="right"
                      onClick={() => navigate("/register")}
                    >
                      Get started free
                    </Button>
                  )}
                  {renderDemoButtons()}
                </div>
                {showDemo && !slotsFull && (
                  <p className="mt-4 text-xs text-slate-400">
                    {demoConfig.data?.ttl_minutes ?? 40}-minute sandbox · No signup needed
                  </p>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* ------------------------------------------------------------------ */}
      {/* Footer                                                              */}
      {/* ------------------------------------------------------------------ */}
      <footer className="dark-panel text-slate-400">
        <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
          <div className="grid gap-10 md:grid-cols-[1.4fr_1fr_1fr]">
            <div>
              <Link to="/" aria-label="BizFlow home" className="inline-flex items-center gap-3">
                <img
                  src="/appLogo/app-logo.png"
                  alt=""
                  className="size-10 drop-shadow-[0_0_18px_rgba(59,130,246,0.45)]"
                />
                <span className="text-xl font-bold tracking-tight text-white">
                  Biz<span className="text-brand-400">Flow</span>
                </span>
              </Link>
              <p className="mt-4 max-w-sm text-sm leading-relaxed text-slate-400">
                Customers, projects, tasks and invoicing in one secure workspace — built for
                teams that take access control seriously.
              </p>
            </div>

            <nav aria-label="Product">
              <h3 className="text-sm font-bold tracking-wide text-white uppercase">Product</h3>
              <ul className="mt-4 space-y-2.5 text-sm">
                {NAV_LINKS.map((link) => (
                  <li key={link.href}>
                    <a href={link.href} className="transition-colors hover:text-white">
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>

            <nav aria-label="Account">
              <h3 className="text-sm font-bold tracking-wide text-white uppercase">Account</h3>
              <ul className="mt-4 space-y-2.5 text-sm">
                {me ? (
                  <li>
                    <Link to="/dashboard" className="transition-colors hover:text-white">
                      Open dashboard
                    </Link>
                  </li>
                ) : (
                  <>
                    <li>
                      <Link to="/register" className="transition-colors hover:text-white">
                        Get started free
                      </Link>
                    </li>
                    <li>
                      <Link to="/login" className="transition-colors hover:text-white">
                        Sign in
                      </Link>
                    </li>
                  </>
                )}
                <li>
                  <a href="#security" className="transition-colors hover:text-white">
                    Security
                  </a>
                </li>
              </ul>
            </nav>
          </div>

          <div className="mt-12 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-white/10 pt-6 text-xs text-slate-500">
            <p>© {YEAR} BizFlow. All rights reserved.</p>
            <p className="inline-flex items-center gap-1.5">
              <ShieldCheck className="size-3.5" aria-hidden />
              Protected by enterprise-grade session security
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default LandingPage;
