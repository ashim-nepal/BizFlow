import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  Lock,
  LogIn,
  LogOut,
  Mail,
  User,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate, useParams } from "react-router-dom";
import { z } from "zod";

import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { Spinner } from "@/components/ui/Spinner";
import { useToast } from "@/components/ui/toast-context";
import { AuthShell } from "@/features/auth/AuthShell";
import { authKeys, useLogin, useLogout, useMe } from "@/features/auth/hooks";
import { api } from "@/lib/api";
import { ApiError, errorMessage } from "@/lib/errors";
import type { AuthContext, InvitationPreview } from "@/lib/types";
import { usePageTitle } from "@/lib/usePageTitle";
import { inviteAcceptSchema, type InviteAcceptValues } from "@/lib/validation";

/**
 * Inline sign-in for invitees who already have an account: the email comes
 * from the (public) preview and is shown read-only, so only the password is
 * collected here. On success the invite is accepted immediately.
 */
const inviteLoginSchema = z.object({
  password: z.string().min(1, "Enter your password").max(128),
});

type InviteLoginValues = z.infer<typeof inviteLoginSchema>;

interface AcceptInvitationInput {
  token: string;
  full_name?: string;
  password?: string;
}

type BadgeVariant = "brand" | "neutral" | "purple";

const ROLE_BADGE_VARIANTS: Record<string, BadgeVariant> = {
  admin: "purple",
  owner: "brand",
  member: "neutral",
};

function formatRole(role: string): string {
  return role ? role.charAt(0).toUpperCase() + role.slice(1) : role;
}

function formatExpiryDate(expiresAt: string): string {
  const date = new Date(expiresAt);
  return Number.isNaN(date.getTime()) ? expiresAt : date.toLocaleDateString();
}

interface ProblemCopy {
  title: string;
  message: string;
  guidance: string;
}

/** Map a preview fetch failure (ApiError code / HTTP status) to friendly copy. */
function previewErrorCopy(error: unknown): ProblemCopy {
  if (error instanceof ApiError) {
    if (error.code === "INVITATION_INVALID" || error.status === 404) {
      return {
        title: "Invalid invitation",
        message: "This invitation link is invalid.",
        guidance:
          "Check that you copied the full link from the email you received, or ask the sender to send a new invitation.",
      };
    }
    if (error.code === "INVITATION_REVOKED") {
      return {
        title: "Invitation revoked",
        message: "This invitation was revoked.",
        guidance: "Ask the workspace owner or admin to send you a new invitation link.",
      };
    }
    if (error.code === "INVITATION_EXPIRED") {
      return {
        title: "Invitation expired",
        message: "This invitation has expired.",
        guidance: "Ask the workspace owner or admin to send you a new invitation link.",
      };
    }
    if (error.code === "INVITATION_USED") {
      return {
        title: "Invitation already accepted",
        message: "This invitation has already been accepted.",
        guidance: "Sign in to open the workspace you were invited to.",
      };
    }
    if (error.status === 410) {
      return {
        title: "Invitation no longer valid",
        message: "This invitation link is no longer valid.",
        guidance: "Ask the workspace owner or admin to send you a new invitation link.",
      };
    }
  }
  return {
    title: "Could not load invitation",
    message: errorMessage(error),
    guidance: "Please try again in a moment, or contact the person who invited you.",
  };
}

/** Copy for a preview that resolved but is no longer pending. */
function statusCopy(status: string): ProblemCopy {
  switch (status) {
    case "accepted":
      return {
        title: "Invitation already accepted",
        message: "This invitation has already been accepted.",
        guidance: "Sign in to open the workspace you were invited to.",
      };
    case "revoked":
      return {
        title: "Invitation revoked",
        message: "This invitation was revoked.",
        guidance: "Ask the workspace owner or admin to send you a new invitation link.",
      };
    case "expired":
      return {
        title: "Invitation expired",
        message: "This invitation has expired.",
        guidance: "Ask the workspace owner or admin to send you a new invitation link.",
      };
    default:
      return {
        title: "Invitation unavailable",
        message: "This invitation is no longer pending.",
        guidance: "Ask the workspace owner or admin to send you a new invitation link.",
      };
  }
}

function InvitationSummary({ preview }: { preview: InvitationPreview }) {
  const expiresLabel = formatExpiryDate(preview.expires_at);
  const roleVariant = ROLE_BADGE_VARIANTS[preview.role.toLowerCase()] ?? "neutral";

  return (
    <div className="rounded-xl border border-brand-100 bg-brand-50/60 px-4 py-3.5">
      <p className="flex items-start gap-2 text-sm leading-relaxed text-slate-700">
        <Building2 className="mt-0.5 size-4 shrink-0 text-brand-600" aria-hidden />
        <span>
          <span className="font-semibold text-slate-900">{preview.organization_name}</span>{" "}
          invited <span className="font-semibold text-slate-900">{preview.email}</span> to join
          as {formatRole(preview.role).toLowerCase()}.
        </span>
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Badge variant={roleVariant}>{formatRole(preview.role)}</Badge>
        <Badge variant="neutral">
          <Clock className="size-3" aria-hidden />
          Expires {expiresLabel}
        </Badge>
      </div>
      <p className="mt-2.5 flex items-start gap-1.5 text-xs text-slate-500">
        <CalendarClock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        <span>
          This invitation expires on {expiresLabel}. Accept it before then to join the workspace.
        </span>
      </p>
    </div>
  );
}

function ProblemState({
  title,
  message,
  guidance,
  actions,
}: ProblemCopy & { actions?: ReactNode }) {
  return (
    <AuthShell>
      <Card className="p-6 sm:p-8">
        <span className="flex size-12 items-center justify-center rounded-full bg-red-50 text-red-500">
          <AlertCircle className="size-6" aria-hidden />
        </span>
        <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
        <p className="mt-2 text-sm leading-relaxed font-medium text-slate-700">{message}</p>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-500">{guidance}</p>
        {actions && <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">{actions}</div>}
      </Card>
    </AuthShell>
  );
}

export function InvitePage() {
  usePageTitle("Accept invitation — BizFlow");
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const meQuery = useMe();
  const me = meQuery.data ?? null;
  const login = useLogin();
  const logout = useLogout();
  const [actionError, setActionError] = useState<string | null>(null);
  const [loginRequired, setLoginRequired] = useState(false);

  const previewQuery = useQuery({
    queryKey: ["invite-preview", token],
    queryFn: async (): Promise<InvitationPreview> => {
      const { data } = await api.get<InvitationPreview>("/invitations/preview", {
        params: { token },
        silentError: true,
      });
      return data;
    },
    enabled: Boolean(token),
    retry: false,
  });
  const preview = previewQuery.data;

  const registerForm = useForm<InviteAcceptValues>({
    resolver: zodResolver(inviteAcceptSchema),
    defaultValues: { full_name: "", password: "", confirm: "" },
  });

  const loginForm = useForm<InviteLoginValues>({
    resolver: zodResolver(inviteLoginSchema),
    defaultValues: { password: "" },
  });

  const acceptMutation = useMutation({
    mutationFn: async (input: AcceptInvitationInput) => {
      const { data } = await api.post<AuthContext>("/invitations/accept", input);
      return data;
    },
  });

  const acceptBusy = acceptMutation.isPending;
  const invitePath = token ? `/invite/${token}` : "/";

  /** POST accept, sync the session cache, toast, and land on the workspace home. */
  const doAccept = async (input: AcceptInvitationInput): Promise<void> => {
    const data = await acceptMutation.mutateAsync(input);
    queryClient.setQueryData(authKeys.me, data);
    if (token) {
      void queryClient.invalidateQueries({ queryKey: ["invite-preview", token] });
    }
    toast.success(`Welcome to ${preview?.organization_name ?? "BizFlow"}!`);
    navigate("/", { replace: true });
  };

  const handleAcceptError = (error: unknown, apply?: (message: string) => void): void => {
    if (error instanceof ApiError && error.code === "INVITE_LOGIN_REQUIRED") {
      const message = "Sign in to accept this invitation.";
      setLoginRequired(true);
      setActionError(message);
      apply?.(message);
      return;
    }
    if (error instanceof ApiError && error.code === "INVITE_EMAIL_MISMATCH") {
      const message =
        "This invitation was sent to a different email address. Sign out and open the link again with the invited account.";
      setActionError(message);
      apply?.(message);
      return;
    }
    const message = errorMessage(error);
    setActionError(message);
    apply?.(message);
  };

  const resetActionState = () => {
    setActionError(null);
    setLoginRequired(false);
  };

  const onRegisterSubmit = async (values: InviteAcceptValues) => {
    if (!token) return;
    resetActionState();
    try {
      await doAccept({
        token,
        full_name: values.full_name.trim(),
        password: values.password,
      });
    } catch (error) {
      handleAcceptError(error, (message) =>
        registerForm.setError("root", { message }),
      );
    }
  };

  const onLoginSubmit = async (values: InviteLoginValues) => {
    if (!token || !preview) return;
    resetActionState();
    try {
      await login.mutateAsync({ email: preview.email, password: values.password });
      await doAccept({ token });
    } catch (error) {
      handleAcceptError(error, (message) => loginForm.setError("root", { message }));
    }
  };

  const onAcceptAsCurrentUser = async () => {
    if (!token) return;
    resetActionState();
    try {
      await doAccept({ token });
    } catch (error) {
      handleAcceptError(error);
    }
  };

  const onSignOutAndSwitch = async () => {
    resetActionState();
    try {
      await logout.mutateAsync();
      // Return here after signing in with the invited account (LoginPage
      // honours `location.state.from`) so the accept button is one click away.
      navigate("/login", { replace: true, state: { from: invitePath } });
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  // ------------------------------------------------------------------------
  // Missing token
  // ------------------------------------------------------------------------
  if (!token) {
    return (
      <ProblemState
        title="Missing invite token"
        message="This invitation link is incomplete — it doesn't include an invitation token."
        guidance="Open the full link from your invitation email, or ask the sender to resend it."
        actions={
          <>
            <Button
              variant="outline"
              className="flex-1"
              onClick={() => navigate("/login", { replace: true })}
            >
              Go to sign in
            </Button>
            <Button className="flex-1" onClick={() => navigate("/register")}>
              Create account
            </Button>
          </>
        }
      />
    );
  }

  // ------------------------------------------------------------------------
  // Loading (preview + session state, so we never flash the wrong form)
  // ------------------------------------------------------------------------
  if (previewQuery.isPending || meQuery.isPending) {
    return (
      <AuthShell>
        <Card className="flex flex-col items-center px-6 py-14 text-center sm:px-8">
          <Spinner className="size-8 text-brand-600" label="Loading invitation" />
          <p className="mt-4 text-sm font-medium text-slate-500">Loading your invitation…</p>
        </Card>
      </AuthShell>
    );
  }

  // ------------------------------------------------------------------------
  // Preview failed (404 invalid / 410 revoked-expired / 409 already used…)
  // ------------------------------------------------------------------------
  if (previewQuery.error) {
    const copy = previewErrorCopy(previewQuery.error);
    return (
      <ProblemState
        {...copy}
        actions={
          <>
            <Button
              variant="outline"
              className="flex-1"
              onClick={() => navigate("/login", { replace: true })}
            >
              Go to sign in
            </Button>
            <Button className="flex-1" onClick={() => navigate("/register")}>
              Create account
            </Button>
          </>
        }
      />
    );
  }

  if (!preview) {
    return (
      <AuthShell>
        <Card className="flex flex-col items-center px-6 py-14 text-center sm:px-8">
          <Spinner className="size-8 text-brand-600" label="Loading invitation" />
          <p className="mt-4 text-sm font-medium text-slate-500">Loading your invitation…</p>
        </Card>
      </AuthShell>
    );
  }

  // ------------------------------------------------------------------------
  // Preview resolved but no longer pending (defensive: the backend usually
  // rejects these with 409/410 before returning a preview at all)
  // ------------------------------------------------------------------------
  if (preview.status !== "pending") {
    const copy = statusCopy(preview.status);
    return (
      <ProblemState
        {...copy}
        actions={
          <Button className="flex-1" onClick={() => navigate("/login", { replace: true })}>
            Go to sign in
          </Button>
        }
      />
    );
  }

  const emailMatches =
    Boolean(me) && me!.user.email.toLowerCase() === preview.email.toLowerCase();
  const emailMismatch = Boolean(me) && !emailMatches;

  const loginRequiredAlert = loginRequired && (
    <Alert variant="warning" title="Sign in to accept this invitation">
      An account already exists for {preview.email}. Sign in first, then reopen this invitation
      link — or use the{" "}
      <Link
        to="/login"
        state={{ from: invitePath }}
        className="font-semibold underline underline-offset-2"
      >
        sign-in page
      </Link>{" "}
      and come back here.
    </Alert>
  );

  // ------------------------------------------------------------------------
  // Signed in as someone else
  // ------------------------------------------------------------------------
  if (emailMismatch && me) {
    return (
      <AuthShell>
        <Card className="space-y-5 p-6 sm:p-8">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Wrong account for this invite
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-500">
              You&apos;ve been invited to join{" "}
              <span className="font-semibold text-slate-700">{preview.organization_name}</span>{" "}
              as {formatRole(preview.role).toLowerCase()}.
            </p>
          </div>

          <InvitationSummary preview={preview} />

          <Alert variant="warning" title="Email mismatch">
            You&apos;re signed in as <strong>{me.user.email}</strong> but this invite is for{" "}
            <strong>{preview.email}</strong>.
          </Alert>

          <p className="text-sm leading-relaxed text-slate-500">
            Sign out, then sign in with the invited account and reopen this link — we&apos;ll keep
            you pointed back here after sign-in.
          </p>

          <div className="flex flex-col gap-2.5">
            <Button
              variant="outline"
              size="lg"
              className="w-full"
              loading={logout.isPending}
              icon={<LogOut className="size-4" aria-hidden />}
              onClick={() => void onSignOutAndSwitch()}
            >
              Sign out and switch accounts
            </Button>
            <Button
              variant="ghost"
              className="w-full"
              onClick={() => navigate("/dashboard")}
            >
              Go to my dashboard instead
            </Button>
          </div>
        </Card>
      </AuthShell>
    );
  }

  // ------------------------------------------------------------------------
  // Signed in as the invited user → one-click accept
  // ------------------------------------------------------------------------
  if (me && emailMatches) {
    return (
      <AuthShell>
        <Card className="space-y-5 p-6 sm:p-8">
          <div>
            <span className="flex size-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="size-6" aria-hidden />
            </span>
            <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900">
              Accept invitation
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-500">
              You&apos;ve been invited to join{" "}
              <span className="font-semibold text-slate-700">{preview.organization_name}</span> as{" "}
              {formatRole(preview.role).toLowerCase()}. You&apos;re signed in as{" "}
              <span className="font-semibold text-slate-700">{me.user.email}</span> — accepting
              adds this workspace to your account right away.
            </p>
          </div>

          <InvitationSummary preview={preview} />

          <div className="space-y-3">
            {loginRequiredAlert}
            {actionError && !loginRequired && (
              <Alert variant="error" onDismiss={() => setActionError(null)}>
                {actionError}
              </Alert>
            )}
          </div>

          <Button
            size="lg"
            className="w-full"
            loading={acceptBusy}
            icon={<ArrowRight className="size-4" aria-hidden />}
            iconPosition="right"
            onClick={() => void onAcceptAsCurrentUser()}
          >
            Accept invitation
          </Button>

          <p className="text-center text-xs text-slate-400">
            You&apos;ll join {preview.organization_name} as {formatRole(preview.role).toLowerCase()}{" "}
            immediately. You can leave or be removed by a workspace admin at any time.
          </p>
        </Card>
      </AuthShell>
    );
  }

  // ------------------------------------------------------------------------
  // New account → create credentials, then accept (201 sets the session)
  // ------------------------------------------------------------------------
  if (preview.requires_registration) {
    return (
      <AuthShell>
        <Card className="space-y-5 p-6 sm:p-8">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              You&apos;ve been invited to join {preview.organization_name}
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-500">
              Create your account as {formatRole(preview.role).toLowerCase()} to accept this
              invitation — it only takes a moment.
            </p>
          </div>

          <InvitationSummary preview={preview} />

          <div className="space-y-3">
            {loginRequiredAlert}
            {registerForm.formState.errors.root?.message && (
              <Alert
                variant="error"
                onDismiss={() => registerForm.setError("root", { message: "" })}
              >
                {registerForm.formState.errors.root.message}
              </Alert>
            )}
          </div>

          <form
            onSubmit={registerForm.handleSubmit(onRegisterSubmit)}
            noValidate
            className="space-y-4"
          >
            <Input
              label="Email address"
              type="email"
              value={preview.email}
              readOnly
              icon={<Mail className="size-4" aria-hidden />}
              hint="This is the address you were invited with."
            />
            <Input
              {...registerForm.register("full_name")}
              label="Full name"
              autoComplete="name"
              placeholder="Ada Lovelace"
              icon={<User className="size-4" aria-hidden />}
              error={registerForm.formState.errors.full_name?.message}
              autoFocus
            />
            <PasswordInput
              {...registerForm.register("password")}
              label="Password"
              autoComplete="new-password"
              placeholder="At least 8 characters"
              icon={<Lock className="size-4" aria-hidden />}
              error={registerForm.formState.errors.password?.message}
              hint="Minimum 8 characters."
            />
            <PasswordInput
              {...registerForm.register("confirm")}
              label="Confirm password"
              autoComplete="new-password"
              placeholder="Repeat your password"
              icon={<Lock className="size-4" aria-hidden />}
              error={registerForm.formState.errors.confirm?.message}
            />

            <Button
              type="submit"
              size="lg"
              className="w-full"
              loading={acceptBusy}
              icon={<ArrowRight className="size-4" aria-hidden />}
              iconPosition="right"
            >
              Accept invitation
            </Button>
          </form>

          <p className="text-center text-sm text-slate-500">
            Already have an account?{" "}
            <Link
              to="/login"
              state={{ from: invitePath }}
              className="font-semibold text-brand-600 transition-colors hover:text-brand-700"
            >
              Sign in instead
            </Link>
          </p>
        </Card>
      </AuthShell>
    );
  }

  // ------------------------------------------------------------------------
  // Existing account, signed out → inline sign-in, then auto-accept
  // ------------------------------------------------------------------------
  return (
    <AuthShell>
      <Card className="space-y-5 p-6 sm:p-8">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Sign in to accept this invitation
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-500">
            An account already exists for{" "}
            <span className="font-semibold text-slate-700">{preview.email}</span>. Sign in below
            and we&apos;ll accept your invitation to join {preview.organization_name}{" "}
            automatically.
          </p>
        </div>

        <InvitationSummary preview={preview} />

        <div className="space-y-3">
          {loginRequiredAlert}
          {loginForm.formState.errors.root?.message && (
            <Alert
              variant="error"
              onDismiss={() => loginForm.setError("root", { message: "" })}
            >
              {loginForm.formState.errors.root.message}
            </Alert>
          )}
        </div>

        <form
          onSubmit={loginForm.handleSubmit(onLoginSubmit)}
          noValidate
          className="space-y-4"
        >
          <Input
            label="Email address"
            type="email"
            value={preview.email}
            readOnly
            icon={<Mail className="size-4" aria-hidden />}
            hint="This invitation was sent to this address."
          />
          <div>
            <PasswordInput
              {...loginForm.register("password")}
              label="Password"
              autoComplete="current-password"
              placeholder="••••••••"
              icon={<Lock className="size-4" aria-hidden />}
              error={loginForm.formState.errors.password?.message}
              autoFocus
            />
            <div className="mt-2 flex justify-end">
              <Link
                to="/forgot-password"
                className="text-sm font-semibold text-brand-600 transition-colors hover:text-brand-700"
              >
                Forgot password?
              </Link>
            </div>
          </div>

          <Button
            type="submit"
            size="lg"
            className="w-full"
            loading={login.isPending || acceptBusy}
            icon={<LogIn className="size-4" aria-hidden />}
          >
            Sign in and accept invitation
          </Button>
        </form>

        <p className="text-center text-sm text-slate-500">
          Prefer the full sign-in page?{" "}
          <Link
            to="/login"
            state={{ from: invitePath }}
            className="font-semibold text-brand-600 transition-colors hover:text-brand-700"
          >
            Go to sign in
          </Link>
        </p>
      </Card>
    </AuthShell>
  );
}

export default InvitePage;
