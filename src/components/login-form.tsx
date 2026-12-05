"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
} from "firebase/auth";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { ROLE_LABELS, type Role } from "@/lib/domain/contracts";
import {
  getFirebaseClientAuth,
  isFirebaseClientConfigured,
} from "@/lib/firebase/client";
import { CompanyLogo, RemoteRigMark } from "@/components/company-logo";
import { ThemeToggle } from "@/components/theme-toggle";

interface DevAccountOption {
  userId: string;
  name: string;
  email: string;
  role: Role;
  companyName: string;
}

interface LoginFormProps {
  initialMode: "signin" | "register" | "complete-profile";
  firebaseReady: boolean;
  localDevActive: boolean;
  devAccounts: DevAccountOption[];
  missingEnvKeys: string[];
  seedError?: string | null;
  firebaseProjectId?: string | null;
}

function formatAuthError(err: unknown): string {
  const raw = err instanceof Error ? err.message : "Sign-in failed.";
  if (
    raw.includes("auth/operation-not-allowed") ||
    raw.includes("auth/configuration-not-found")
  ) {
    return "Email/Password sign-in is not enabled in Firebase Authentication. Enable Authentication -> Sign-in method -> Email/Password in Firebase Console and retry.";
  }
  return raw;
}

export function LoginForm({
  initialMode,
  firebaseReady,
  localDevActive,
  devAccounts,
  missingEnvKeys,
  seedError = null,
  firebaseProjectId = null,
}: LoginFormProps) {
  const router = useRouter();
  const [mode, setMode] = useState<"signin" | "register" | "complete-profile">(
    initialMode
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [country, setCountry] = useState("Kenya");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clientReady = firebaseReady && isFirebaseClientConfigured();
  const authEnabled = clientReady || localDevActive;

  async function establishServerSession(idToken: string) {
    const res = await fetch("/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
    });
    const json = await res.json();
    if (!res.ok || !json.ok) {
      throw new Error(json?.error?.message ?? "Failed to establish session.");
    }
    return json.data as { uid: string; provisioned: boolean; role: string | null };
  }

  async function handleQuickDevSignIn(account: DevAccountOption) {
    setError(null);
    setLoading(true);
    try {
      if (localDevActive && !clientReady) {
        const res = await fetch("/api/auth/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode: "dev-quick", userId: account.userId }),
        });
        const json = await res.json();
        if (!res.ok || !json.ok) {
          throw new Error(json?.error?.message ?? "Quick dev sign-in failed.");
        }
        router.push("/dashboard");
        router.refresh();
        return;
      }

      const auth = getFirebaseClientAuth();
      const cred = await signInWithEmailAndPassword(
        auth,
        account.email,
        "demo12345"
      );
      const idToken = await cred.user.getIdToken(true);
      await establishServerSession(idToken);
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!authEnabled) {
      setError(
        "Firebase credentials are not yet configured in .env.local. Populate them and restart the server."
      );
      return;
    }

    setLoading(true);
    try {
      if (localDevActive && !clientReady) {
        if (mode === "signin") {
          const res = await fetch("/api/auth/session", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              mode: "dev-signin",
              email: email.trim(),
              password,
            }),
          });
          const json = await res.json();
          if (!res.ok || !json.ok) {
            throw new Error(json?.error?.message ?? "Invalid dev credentials.");
          }
          router.push("/dashboard");
          router.refresh();
          return;
        }

        const regRes = await fetch("/api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: email.trim(),
            password,
            name: name.trim(),
            companyName: companyName.trim(),
            country: country.trim(),
          }),
        });
        const regJson = await regRes.json();
        if (!regRes.ok || !regJson.ok) {
          throw new Error(
            regJson?.error?.message ?? "Local dev registration failed."
          );
        }
        router.push("/dashboard");
        router.refresh();
        return;
      }

      const auth = getFirebaseClientAuth();

      if (mode === "signin") {
        const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
        const idToken = await cred.user.getIdToken(true);
        const session = await establishServerSession(idToken);
        if (!session.provisioned) {
          setMode("complete-profile");
          setLoading(false);
          return;
        }
        router.push("/dashboard");
        router.refresh();
        return;
      }

      if (mode === "register") {
        const cred = await createUserWithEmailAndPassword(
          auth,
          email.trim(),
          password
        );
        const idToken = await cred.user.getIdToken(true);
        const regRes = await fetch("/api/auth/register", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            name: name.trim(),
            companyName: companyName.trim(),
            country: country.trim(),
          }),
        });
        const regJson = await regRes.json();
        if (!regRes.ok || !regJson.ok) {
          throw new Error(
            regJson?.error?.message ?? "Organization registration failed."
          );
        }
        router.push("/dashboard");
        router.refresh();
        return;
      }

      const currentUser = auth.currentUser;
      if (!currentUser) {
        setMode("signin");
        throw new Error("Please sign in again to complete your organization profile.");
      }
      const idToken = await currentUser.getIdToken(true);
      const regRes = await fetch("/api/auth/register", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          name: name.trim(),
          companyName: companyName.trim(),
          country: country.trim(),
        }),
      });
      const regJson = await regRes.json();
      if (!regRes.ok || !regJson.ok) {
        throw new Error(regJson?.error?.message ?? "Failed to complete profile.");
      }
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      <header className="h-14 hairline-b bg-[var(--bg-surface)] px-4 sm:px-6 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <RemoteRigMark size="sm" spinning />
          <span className="font-dot text-base tracking-wider uppercase">
            REMOTERIG
          </span>
          <span className="font-mono-tech text-[11px] uppercase text-[var(--ink-secondary)]">
            {"//"} ACCESS GATEWAY
          </span>
        </div>
        <div className="flex items-center gap-2.5">
          {localDevActive && (
            <span className="hidden sm:inline font-mono-tech text-[10px] uppercase px-2 py-0.5 rounded-[2px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)]">
              LOCAL DEV ADAPTER
            </span>
          )}
          <ThemeToggle />
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-6 dot-matrix-bg">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Primary Auth Panel */}
          <div className="lg:col-span-7 surface-panel p-6 sm:p-8 space-y-6">
            <div className="flex items-center justify-between gap-4 hairline-b pb-4">
              <div>
                <div className="font-dot text-xs text-[var(--ink-secondary)] uppercase">
                  00 // IDENTITY & TENANCY
                </div>
                <h1 className="text-xl font-medium tracking-tight mt-1">
                  {mode === "signin"
                    ? "Console Sign In"
                    : mode === "register"
                      ? "Register Contractor Org"
                      : "Complete Tenant Profile"}
                </h1>
              </div>
              <RemoteRigMark size="lg" spinning />
            </div>

            {!clientReady && !localDevActive && (
              <div className="surface-panel-alt p-4 space-y-2 border-[var(--accent-red)]">
                <div className="flex items-center gap-2 text-xs font-mono-tech uppercase text-[var(--accent-red)]">
                  <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                  <span>Firebase Configuration Missing</span>
                </div>
                <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                  Add your Firebase credentials to{" "}
                  <code className="font-mono-tech text-[var(--ink-primary)]">
                    .env.local
                  </code>{" "}
                  and restart the dev server to enable live authentication.
                </p>
                {missingEnvKeys.length > 0 && (
                  <div className="pt-1 font-mono-tech text-[11px] text-[var(--ink-secondary)] break-all">
                    Missing: {missingEnvKeys.join(", ")}
                  </div>
                )}
              </div>
            )}

            {localDevActive && (
              <div className="surface-panel-alt p-3.5 space-y-1">
                <div className="font-mono-tech text-[11px] uppercase text-[var(--ink-primary)]">
                  LOCAL DEV ADAPTER ACTIVE (NOT LIVE FIREBASE / STRIPE)
                </div>
                <p className="text-xs text-[var(--ink-secondary)]">
                  Using local JSON persistence in{" "}
                  <code className="font-mono-tech">.dev-data/store.json</code>{" "}
                  while cloud credentials are empty. Seeded password:{" "}
                  <code className="font-mono-tech text-[var(--ink-primary)]">
                    demo12345
                  </code>
                  .
                </p>
              </div>
            )}

            {mode !== "complete-profile" && (
              <div className="grid grid-cols-2 gap-1 p-1 surface-panel-alt">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode("signin");
                  }}
                  className={`py-2 text-xs font-mono-tech uppercase tracking-wider rounded-[2px] transition-colors cursor-pointer ${
                    mode === "signin"
                      ? "bg-[var(--bg-surface)] text-[var(--ink-primary)] border border-[var(--border-strong)]"
                      : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode("register");
                  }}
                  className={`py-2 text-xs font-mono-tech uppercase tracking-wider rounded-[2px] transition-colors cursor-pointer ${
                    mode === "register"
                      ? "bg-[var(--bg-surface)] text-[var(--ink-primary)] border border-[var(--border-strong)]"
                      : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  Create Org
                </button>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode !== "signin" && (
                <>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="name"
                      className="block text-[11px] font-mono-tech uppercase tracking-wider text-[var(--ink-secondary)]"
                    >
                      Full Name
                    </label>
                    <input
                      id="name"
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Amina Hassan"
                      className="w-full h-10 px-3 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-sm text-[var(--ink-primary)] focus:outline-none focus:border-[var(--border-strong)]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="companyName"
                      className="block text-[11px] font-mono-tech uppercase tracking-wider text-[var(--ink-secondary)]"
                    >
                      Contractor Company Name
                    </label>
                    <input
                      id="companyName"
                      type="text"
                      required
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      placeholder="Shell"
                      className="w-full h-10 px-3 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-sm text-[var(--ink-primary)] focus:outline-none focus:border-[var(--border-strong)]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="country"
                      className="block text-[11px] font-mono-tech uppercase tracking-wider text-[var(--ink-secondary)]"
                    >
                      Operating Country
                    </label>
                    <input
                      id="country"
                      type="text"
                      required
                      value={country}
                      onChange={(e) => setCountry(e.target.value)}
                      placeholder="Kenya"
                      className="w-full h-10 px-3 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-sm text-[var(--ink-primary)] focus:outline-none focus:border-[var(--border-strong)]"
                    />
                  </div>
                </>
              )}

              {mode !== "complete-profile" && (
                <>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="email"
                      className="block text-[11px] font-mono-tech uppercase tracking-wider text-[var(--ink-secondary)]"
                    >
                      Work Email
                    </label>
                    <input
                      id="email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="admin@shell-ops.local"
                      className="w-full h-10 px-3 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-sm text-[var(--ink-primary)] focus:outline-none focus:border-[var(--border-strong)]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="password"
                      className="block text-[11px] font-mono-tech uppercase tracking-wider text-[var(--ink-secondary)]"
                    >
                      Password
                    </label>
                    <input
                      id="password"
                      type="password"
                      required
                      minLength={8}
                      autoComplete={
                        mode === "signin" ? "current-password" : "new-password"
                      }
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      className="w-full h-10 px-3 rounded-[3px] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] text-sm text-[var(--ink-primary)] focus:outline-none focus:border-[var(--border-strong)]"
                    />
                  </div>
                </>
              )}

              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-[3px] border border-[var(--accent-red)] bg-[var(--bg-surface-alt)] text-xs text-[var(--accent-red)] font-mono-tech"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading || !authEnabled}
                className="w-full h-11 rounded-full bg-[var(--ink-primary)] text-[var(--bg-canvas)] font-mono-tech text-xs uppercase tracking-widest font-medium inline-flex items-center justify-center gap-2 hover:opacity-90 transition-opacity disabled:opacity-40 cursor-pointer"
              >
                <span>
                  {loading
                    ? "Authenticating..."
                    : mode === "signin"
                      ? "Authenticate"
                      : mode === "register"
                        ? "Create Organization"
                        : "Save Organization"}
                </span>
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
              </button>
            </form>
          </div>

          {/* Quick Local Dev Account Switcher */}
          <div className="lg:col-span-5 surface-panel p-6 space-y-4">
            <div className="hairline-b pb-3">
              <div className="font-dot text-xs text-[var(--ink-secondary)] uppercase">
                DEMO QUICK ACCESS
              </div>
              <h2 className="text-base font-medium mt-0.5">
                {devAccounts.length > 0
                  ? localDevActive
                    ? "Test Role & Tenant Isolation"
                    : "Live Firebase Demo Accounts"
                  : "Firebase Mode"}
              </h2>
            </div>

            {devAccounts.length > 0 ? (
              <div className="space-y-2.5">
                <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                  Click any seeded account below (password:{" "}
                  <code className="font-mono-tech text-[var(--ink-primary)]">
                    demo12345
                  </code>
                  ) to sign in with role-aware navigation &amp; tenant isolation:
                </p>
                <div className="space-y-2">
                  {devAccounts.map((acc) => (
                    <button
                      key={acc.userId}
                      type="button"
                      disabled={loading}
                      onClick={() => handleQuickDevSignIn(acc)}
                      className="w-full text-left p-3 surface-panel-alt hover:border-[var(--border-strong)] transition-colors space-y-1 cursor-pointer disabled:opacity-50"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2 text-xs font-medium">
                          <CompanyLogo companyName={acc.companyName} size="sm" />
                          <span>{acc.name}</span>
                        </span>
                        <span className="font-mono-tech text-[10px] uppercase px-1.5 py-0.5 rounded-[2px] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                          {ROLE_LABELS[acc.role]}
                        </span>
                      </div>
                      <div className="font-mono-tech text-[11px] text-[var(--ink-secondary)] truncate">
                        {acc.companyName} · {acc.email}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ) : seedError ? (
              <div className="space-y-3">
                <div className="p-3 rounded-[3px] border border-[var(--accent-red)] bg-[var(--bg-surface-alt)] space-y-2">
                  <div className="flex items-center gap-2 text-xs font-mono-tech text-[var(--accent-red)] uppercase">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>Firebase Setup Required</span>
                  </div>
                  <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                    {seedError}
                  </p>
                </div>
                {firebaseProjectId && (
                  <div className="space-y-1.5 text-[11px] font-mono-tech text-[var(--ink-secondary)]">
                    <div>
                      1.{" "}
                      <a
                        href={`https://console.developers.google.com/apis/api/firestore.googleapis.com/overview?project=${encodeURIComponent(firebaseProjectId)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="underline text-[var(--ink-primary)]"
                      >
                        Enable Cloud Firestore API
                      </a>
                    </div>
                    <div>
                      2.{" "}
                      <a
                        href={`https://console.firebase.google.com/project/${encodeURIComponent(firebaseProjectId)}/firestore`}
                        target="_blank"
                        rel="noreferrer"
                        className="underline text-[var(--ink-primary)]"
                      >
                        Create (default) Firestore Database
                      </a>
                    </div>
                    <div>
                      3.{" "}
                      <a
                        href={`https://console.firebase.google.com/project/${encodeURIComponent(firebaseProjectId)}/authentication/providers`}
                        target="_blank"
                        rel="noreferrer"
                        className="underline text-[var(--ink-primary)]"
                      >
                        Enable Email/Password Auth Provider
                      </a>
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="w-full h-9 rounded-full border border-[var(--border-strong)] font-mono-tech text-[11px] uppercase tracking-wider hover:bg-[var(--bg-surface-alt)] transition-colors cursor-pointer"
                >
                  Retry Demo Seeding
                </button>
              </div>
            ) : (
              <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
                Live Firebase Authentication is active. Sign in with your
                Firebase user or create a new contractor organization on the
                left.
              </p>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
