import { redirect } from "next/navigation";
import { getAuthContext } from "@/lib/auth/server";
import {
  isLocalDevAdapterActive,
  listDevQuickAccounts,
  withDevRead,
} from "@/lib/dev/local-store";
import { getIntegrationReadiness } from "@/lib/env";
import { ensureFirebaseDemoSeeded } from "@/lib/firebase/seed-demo";
import { LoginForm } from "@/components/login-form";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; reason?: string }>;
}) {
  const params = await searchParams;
  const readiness = getIntegrationReadiness();
  const firebaseReady =
    readiness.firebaseClient.configured && readiness.firebaseAdmin.configured;
  const localDevActive = isLocalDevAdapterActive();
  const missingEnvKeys = [
    ...readiness.firebaseClient.missing,
    ...readiness.firebaseAdmin.missing,
  ];

  let initialMode: "signin" | "register" | "complete-profile" =
    params.mode === "complete-profile"
      ? "complete-profile"
      : params.mode === "register"
        ? "register"
        : "signin";

  if (firebaseReady || localDevActive) {
    try {
      const ctx = await getAuthContext();
      if (ctx) {
        redirect("/dashboard");
      }
    } catch {
      if (params.mode === "complete-profile") {
        initialMode = "complete-profile";
      }
    }
  }

  let seedError: string | null = null;
  let devAccounts: Awaited<ReturnType<typeof ensureFirebaseDemoSeeded>> = [];

  if (localDevActive) {
    devAccounts = await withDevRead(() => listDevQuickAccounts());
  } else if (firebaseReady) {
    try {
      devAccounts = await ensureFirebaseDemoSeeded();
    } catch (err) {
      console.error("Failed to seed Firebase demo accounts:", err);
      const raw = err instanceof Error ? err.message : String(err);
      if (
        raw.includes("firestore.googleapis.com") ||
        raw.includes("SERVICE_DISABLED") ||
        raw.includes("Cloud Firestore API has not been used")
      ) {
        seedError =
          "Cloud Firestore API is disabled on this Firebase project. Enable the Firestore API and create the (default) Firestore database in Firebase Console, then reload this page to auto-seed the demo accounts.";
      } else if (raw.includes("NOT_FOUND") && raw.includes("database")) {
        seedError =
          "Cloud Firestore (default) database has not been created yet in Firebase Console. Create it in Firestore Database, then reload to auto-seed the demo accounts.";
      } else if (raw.includes("auth/configuration-not-found")) {
        seedError =
          "Firebase Authentication is not initialized yet. Open Authentication -> Get started in Firebase Console and enable Email/Password sign-in, then reload.";
      } else {
        seedError = raw;
      }
    }
  }

  const firebaseProjectId =
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    process.env.FIREBASE_PROJECT_ID ||
    null;

  return (
    <LoginForm
      initialMode={initialMode}
      firebaseReady={firebaseReady}
      localDevActive={localDevActive}
      devAccounts={devAccounts}
      missingEnvKeys={missingEnvKeys}
      seedError={seedError}
      firebaseProjectId={firebaseProjectId}
    />
  );
}
