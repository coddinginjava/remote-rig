"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut, Menu, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { signOut } from "firebase/auth";
import { getNavItemsForRole, type AppRoute } from "@/lib/auth/rbac";
import {
  ROLE_LABELS,
  type BillingStatus,
  type Role,
} from "@/lib/domain/contracts";
import { getFirebaseClientAuth, isFirebaseClientConfigured } from "@/lib/firebase/client";
import { CompanyLogo, RemoteRigMark } from "@/components/company-logo";
import { ThemeToggle } from "@/components/theme-toggle";

interface ConsoleShellProps {
  user: {
    name: string;
    email: string;
    role: Role;
  };
  customer: {
    customerId: string;
    companyName: string;
    country: string;
    orgType?: "customer" | "service_provider";
    billingStatus: BillingStatus;
  };
  isLocalDev?: boolean;
  activeRoute: AppRoute;
  children: ReactNode;
}

export function ConsoleShell({
  user,
  customer,
  isLocalDev = false,
  activeRoute,
  children,
}: ConsoleShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [signingOut, setSigningOut] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navItems = getNavItemsForRole(user.role);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/session", { method: "DELETE" });
      if (isFirebaseClientConfigured()) {
        const auth = getFirebaseClientAuth();
        await signOut(auth);
      }
    } finally {
      router.push("/login");
      router.refresh();
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)] overflow-x-hidden">
      {/* Top Instrument Bar */}
      <header className="sticky top-0 z-30 h-14 bg-[var(--bg-surface)] hairline-b px-4 lg:px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label="Toggle navigation menu"
            className="lg:hidden inline-flex items-center justify-center h-8 w-8 rounded-[3px] border border-[var(--border-hairline)] text-[var(--ink-primary)] cursor-pointer"
          >
            {mobileMenuOpen ? (
              <X className="h-4 w-4" strokeWidth={1.5} />
            ) : (
              <Menu className="h-4 w-4" strokeWidth={1.5} />
            )}
          </button>

          <Link
            href="/dashboard"
            className="flex items-center gap-2.5 shrink-0 focus:outline-none"
          >
            <RemoteRigMark size="sm" />
            <span className="font-dot text-base tracking-wider uppercase">
              REMOTERIG
            </span>
            <span className="hidden sm:inline font-mono-tech text-[11px] uppercase text-[var(--ink-secondary)]">
              {"//"} EXPERT
            </span>
          </Link>

          <div className="hidden md:flex items-center gap-2 pl-3 ml-1 hairline-l min-w-0">
            <CompanyLogo companyName={customer.companyName} size="sm" />
            <span className="text-xs font-medium truncate max-w-[200px]">
              {customer.companyName}
            </span>
            <span className="font-mono-tech text-[11px] text-[var(--ink-secondary)] border border-[var(--border-hairline)] rounded-[2px] px-1.5 py-0.5 uppercase">
              {customer.orgType === "service_provider"
                ? "SERVICE PROVIDER"
                : customer.country}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="hidden sm:flex items-center gap-2 pr-2 hairline-r">
            <span className="text-xs text-[var(--ink-secondary)] truncate max-w-[140px]">
              {user.name}
            </span>
            <span className="font-mono-tech text-[11px] uppercase px-2 py-0.5 rounded-[2px] border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] text-[var(--ink-primary)]">
              {ROLE_LABELS[user.role]}
            </span>
          </div>

          <ThemeToggle />

          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] px-3 py-1.5 text-xs font-mono-tech uppercase tracking-wider text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:border-[var(--border-strong)] transition-colors disabled:opacity-50 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span className="hidden sm:inline">
              {signingOut ? "Exiting" : "Sign Out"}
            </span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex">
        {/* Desktop Navigation Rail */}
        <aside className="hidden lg:flex w-60 shrink-0 flex-col justify-between bg-[var(--bg-surface)] hairline-r p-4">
          <nav aria-label="Primary Navigation" className="space-y-1">
            <div className="px-2 pb-2 text-[10px] font-mono-tech uppercase tracking-widest text-[var(--ink-secondary)]">
              Console Modules
            </div>
            {navItems.map((item) => {
              const isActive =
                pathname === item.href || activeRoute === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center justify-between px-3 py-2.5 rounded-[3px] text-sm transition-colors border ${
                    isActive
                      ? "bg-[var(--bg-surface-alt)] border-[var(--border-strong)] text-[var(--ink-primary)] font-medium"
                      : "border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-surface-alt)]"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <span className="font-dot text-xs text-[var(--ink-secondary)]">
                      {item.code}
                    </span>
                    <span>{item.label}</span>
                  </span>
                  {isActive && (
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--ink-primary)]" />
                  )}
                </Link>
              );
            })}
          </nav>

          <div className="space-y-2">
            {isLocalDev && (
              <div className="surface-panel-alt p-2.5 text-[10px] font-mono-tech uppercase tracking-wider text-[var(--ink-primary)] border-[var(--border-strong)]">
                LOCAL DEV ADAPTER
              </div>
            )}
            <div className="surface-panel-alt p-3 space-y-2">
              <div className="text-[10px] font-mono-tech uppercase tracking-widest text-[var(--ink-secondary)]">
                {customer.orgType === "service_provider"
                  ? "Provider Context"
                  : "Tenant Context"}
              </div>
              <div className="font-mono-tech text-xs text-[var(--ink-primary)] truncate">
                {customer.customerId}
              </div>
              <div className="flex items-center justify-between text-[11px] font-mono-tech">
                <span className="text-[var(--ink-secondary)]">
                  {customer.orgType === "service_provider" ? "SCOPE" : "BILLING"}
                </span>
                <span className="uppercase text-[var(--ink-primary)]">
                  {customer.orgType === "service_provider"
                    ? "ALL TENANTS"
                    : customer.billingStatus}
                </span>
              </div>
            </div>
          </div>
        </aside>

        {/* Mobile Drawer Navigation */}
        {mobileMenuOpen && (
          <div className="lg:hidden fixed inset-x-0 top-14 z-20 bg-[var(--bg-surface)] hairline-b p-4 space-y-3">
            <div className="pb-2 hairline-b flex items-center justify-between text-xs font-mono-tech gap-2">
              <span className="inline-flex items-center gap-2 min-w-0">
                <CompanyLogo companyName={customer.companyName} size="sm" />
                <span className="truncate">{customer.companyName}</span>
              </span>
              <span className="text-[var(--ink-secondary)] shrink-0">
                {ROLE_LABELS[user.role]}
              </span>
            </div>
            {isLocalDev && (
              <div className="surface-panel-alt px-2.5 py-1.5 text-[10px] font-mono-tech uppercase tracking-wider text-[var(--ink-secondary)]">
                LOCAL DEV ADAPTER ACTIVE
              </div>
            )}
            <nav aria-label="Mobile Navigation" className="grid grid-cols-2 gap-2">
              {navItems.map((item) => {
                const isActive =
                  pathname === item.href || activeRoute === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center gap-2 px-3 py-2 rounded-[3px] text-xs font-mono-tech uppercase border ${
                      isActive
                        ? "bg-[var(--bg-surface-alt)] border-[var(--border-strong)] text-[var(--ink-primary)]"
                        : "border-[var(--border-hairline)] text-[var(--ink-secondary)]"
                    }`}
                  >
                    <span className="font-dot">{item.code}</span>
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>
        )}

        {/* Main Viewport */}
        <main className="flex-1 min-w-0 p-3 sm:p-6 lg:p-8 max-w-6xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
