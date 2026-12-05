import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { ROLE_LABELS, type Role } from "@/lib/domain/contracts";

export function ForbiddenView({
  role,
  route,
}: {
  role: Role;
  route: string;
}) {
  return (
    <div className="surface-panel p-8 max-w-xl mx-auto mt-8 space-y-5">
      <div className="flex items-center justify-between hairline-b pb-4">
        <div className="flex items-center gap-2.5">
          <ShieldAlert
            className="h-5 w-5 text-[var(--accent-red)]"
            strokeWidth={1.5}
          />
          <span className="font-mono-tech text-xs uppercase tracking-widest text-[var(--accent-red)]">
            HTTP 403 // ACCESS DENIED
          </span>
        </div>
        <span className="font-dot text-xs text-[var(--ink-secondary)]">
          RBAC GUARD
        </span>
      </div>

      <div className="space-y-2">
        <h1 className="text-lg font-medium tracking-tight">
          Route Restricted for Current Role
        </h1>
        <p className="text-sm text-[var(--ink-secondary)] leading-relaxed">
          Your authenticated role ({" "}
          <span className="font-mono-tech text-[var(--ink-primary)]">
            {ROLE_LABELS[role]}
          </span>{" "}
          ) does not have server-side permission to access{" "}
          <span className="font-mono-tech text-[var(--ink-primary)]">
            {route}
          </span>
          .
        </p>
      </div>

      <div className="pt-2">
        <Link
          href="/dashboard"
          className="inline-flex items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--ink-primary)] text-[var(--bg-canvas)] px-5 py-2 text-xs font-mono-tech uppercase tracking-wider font-medium hover:opacity-90 transition-opacity"
        >
          Return to Dashboard
        </Link>
      </div>
    </div>
  );
}
