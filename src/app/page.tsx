import { redirect } from "next/navigation";
import { getAuthContext } from "@/lib/auth/server";
import { isLocalDevAdapterActive } from "@/lib/dev/local-store";
import { isFirebaseAdminReady } from "@/lib/firebase/admin";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  if (!isFirebaseAdminReady() && !isLocalDevAdapterActive()) {
    redirect("/login?reason=firebase_unconfigured");
  }

  try {
    const ctx = await getAuthContext();
    if (ctx) {
      redirect("/dashboard");
    }
  } catch {
    redirect("/login?mode=complete-profile");
  }

  redirect("/login");
}
