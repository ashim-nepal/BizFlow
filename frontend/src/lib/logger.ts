/**
 * Structured console logging for BizFlow.
 *
 * Every failure path funnels through `logError` so developers see a
 * consistent, greppable `[BizFlow]` prefix with context — and users only
 * ever see the friendly message we choose to render.
 */

type LogContext = Record<string, unknown>;

function fmt(scope: string, context?: LogContext): string {
  return context ? `[BizFlow] ${scope} ${JSON.stringify(context)}` : `[BizFlow] ${scope}`;
}

export function logInfo(scope: string, context?: LogContext): void {
  console.info(fmt(scope, context));
}

export function logWarn(scope: string, context?: LogContext): void {
  console.warn(fmt(scope, context));
}

export function logError(scope: string, error: unknown, context?: LogContext): void {
  console.error(fmt(scope, context), error);
}

/** Capture unhandled promise rejections / global errors with our prefix. */
export function installGlobalErrorHandlers(): void {
  window.addEventListener("unhandledrejection", (event) => {
    logError("unhandledrejection", event.reason);
  });
  window.addEventListener("error", (event) => {
    logError("window.onerror", event.error ?? event.message, {
      source: event.filename,
      line: event.lineno,
    });
  });
}
