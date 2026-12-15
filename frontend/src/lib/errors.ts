/**
 * API error normalization + user-facing message mapping.
 *
 * The backend returns a stable envelope:
 *   { error: { code, message, details?, request_id } }
 * `ApiError` carries that through so UI code can branch on `code`
 * instead of parsing strings.
 */

export interface ApiErrorDetail {
  field: string;
  message: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: ApiErrorDetail[];
  readonly requestId?: string;
  readonly retryAfter?: number;

  constructor(
    status: number,
    code: string,
    message: string,
    options: { details?: ApiErrorDetail[]; requestId?: string; retryAfter?: number } = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = options.details ?? [];
    this.requestId = options.requestId;
    this.retryAfter = options.retryAfter;
  }
}

/** Stable codes → friendly copy. Falls back to the server message. */
const CODE_MESSAGES: Record<string, string> = {
  AUTH_REQUIRED: "Please sign in to continue.",
  SESSION_EXPIRED: "Your session has expired. Please sign in again.",
  INVALID_CREDENTIALS: "That email and password combination doesn't match our records.",
  ACCOUNT_DISABLED: "This account has been deactivated. Contact your administrator.",
  CURRENT_PASSWORD_INCORRECT: "Your current password is incorrect.",
  DEMO_EXPIRED: "This demo session has expired. Start a new demo to keep exploring.",
  EMAIL_TAKEN: "An account with that email already exists.",
  SIGNUP_INVITE_ONLY: "Registration is invite-only — ask a workspace admin for an invitation link.",
  SIGNUP_CLOSED: "Self-registration is currently disabled.",
  RATE_LIMITED: "Too many attempts. Please wait a moment and try again.",
  CSRF_TOKEN_MISSING: "Security check failed. Refresh the page and try again.",
  CSRF_TOKEN_INVALID: "Security check failed. Refresh the page and try again.",
  CSRF_ORIGIN_REJECTED: "Security check failed. Refresh the page and try again.",
  INSUFFICIENT_ROLE: "You don't have permission to do that.",
  NOT_A_MEMBER: "You don't have access to that workspace.",
  ORG_REQUIRED: "Choose a workspace and try again.",
  ORG_INVALID: "That workspace selection is invalid.",
  SELF_DEACTIVATION: "You can't deactivate your own superadmin account.",
  ADMIN_NOT_FOUND: "That administrator account was not found.",
  USER_NOT_FOUND: "That user account was not found.",
  MEMBERSHIP_NOT_FOUND: "That workspace membership was not found.",
  PROJECT_NAME_EXISTS: "A project with that name already exists in this workspace.",
  ORG_NOT_FOUND: "That workspace was not found.",
  SESSION_NOT_FOUND: "That session was not found.",
  RESET_TOKEN_INVALID: "This reset link is invalid or has expired. Request a new one.",
  VALIDATION_ERROR: "Some of the values you entered aren't quite right.",
  INTERNAL_ERROR: "Something went wrong on our end. Please try again.",
  NETWORK_ERROR: "We couldn't reach the server. Check your connection and try again.",
};

export function messageForCode(code: string, fallback?: string): string {
  return CODE_MESSAGES[code] ?? fallback ?? "Something went wrong. Please try again.";
}

/** Extract a friendly message from any thrown value. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    // Prefer field-level details for validation errors.
    if (error.code === "VALIDATION_ERROR" && error.details.length > 0) {
      return error.details.map((d) => d.message).join(" ");
    }
    return messageForCode(error.code, error.message);
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return "Something went wrong. Please try again.";
}

/** First invalid field from a validation error, if any. */
export function firstErrorField(error: unknown): string | undefined {
  if (error instanceof ApiError && error.details.length > 0) {
    return error.details[0].field || undefined;
  }
  return undefined;
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}
