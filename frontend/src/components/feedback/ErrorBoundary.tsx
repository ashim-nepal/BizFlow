import { Component, type ErrorInfo, type ReactNode } from "react";

import { Button } from "@/components/ui/Button";
import { logError } from "@/lib/logger";

interface BoundaryProps {
  children: ReactNode;
}

interface BoundaryState {
  error: Error | null;
}

/** Catches render crashes, logs them, and shows a recoverable page. */
export class ErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    logError("react:error-boundary", error, { componentStack: info.componentStack });
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8 text-center card-shadow animate-slide-up">
            <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-red-50 text-2xl" aria-hidden>
              !
            </div>
            <h1 className="mt-4 text-xl font-bold tracking-tight text-slate-900">
              Something went wrong
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-500">
              The page hit an unexpected error. Your data is safe — reloading usually fixes it.
            </p>
            <details className="mt-4 rounded-lg bg-slate-50 p-3 text-left">
              <summary className="cursor-pointer text-xs font-semibold text-slate-500">
                Technical details
              </summary>
              <pre className="mt-2 overflow-x-auto text-xs whitespace-pre-wrap text-slate-600">
                {this.state.error.message}
              </pre>
            </details>
            <div className="mt-6 flex justify-center gap-3">
              <Button variant="outline" onClick={() => this.setState({ error: null })}>
                Try again
              </Button>
              <Button onClick={() => window.location.reload()}>Reload page</Button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
