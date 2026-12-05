import { redirect } from "next/navigation";
import { getAuthContext } from "@/lib/auth/server";
import {
  isLocalDevAdapterActive,
  listDevQuickAccounts,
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

  const devAccounts = localDevActive
    ? listDevQuickAccounts()
    : firebaseReady
      ? await ensureFirebaseDemoSeeded().catch((err) => {
          console.error("Failed to seed Firebase demo accounts:", err);
          return [];
        })
      : [];

  return (
    <LoginForm
      initialMode={initialMode}
      firebaseReady={firebaseReady}
      localDevActive={localDevActive}
      devAccounts={devAccounts}
      missingEnvKeys={missingEnvKeys}
    />
  );
}
