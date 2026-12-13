import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { env } from "@/config/env";

const YEAR = new Date().getFullYear();

interface AuthShellProps {
  children: ReactNode;
  footer?: ReactNode;
}

/** Centered light layout shared by register / forgot / reset pages. */
export function AuthShell({ children, footer }: AuthShellProps) {
  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <header className="flex items-center justify-between gap-4 bg-white px-6 py-4 sm:px-8">
        <Link to="/login" aria-label={`${env.appName} home`}>
          <img src="/appLogo/app-full-logo.png" alt={env.appName} className="h-8 w-auto" />
        </Link>
        <Link
          to="/login"
          className="text-sm font-semibold text-brand-600 transition-colors hover:text-brand-700"
        >
          Sign in
        </Link>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-10 sm:px-6">
        <div className="w-full max-w-[440px] animate-slide-up">{children}</div>
      </main>

      <footer className="px-6 py-5 text-center text-xs text-slate-400">
        {footer ?? `© ${YEAR} ${env.appName} · Secure business management`}
      </footer>
    </div>
  );
}
