import {
  cert,
  getApps,
  initializeApp,
  type App,
} from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { getIntegrationReadiness, requireFirebaseAdminEnv } from "@/lib/env";

let cachedAdminApp: App | null = null;

export function isFirebaseAdminReady(): boolean {
  return getIntegrationReadiness().firebaseAdmin.configured;
}

export function getFirebaseAdminApp(): App {
  if (cachedAdminApp) return cachedAdminApp;

  const existing = getApps();
  if (existing.length > 0 && existing[0]) {
    cachedAdminApp = existing[0];
    return cachedAdminApp;
  }

  const cfg = requireFirebaseAdminEnv();

  if (cfg.emulatorHost) {
    cachedAdminApp = initializeApp({
      projectId: cfg.projectId,
    });
  } else {
    cachedAdminApp = initializeApp({
      credential: cert({
        projectId: cfg.projectId,
        clientEmail: cfg.clientEmail,
        privateKey: cfg.privateKey,
      }),
      projectId: cfg.projectId,
    });
  }

  return cachedAdminApp;
}

export function getAdminAuth(): Auth {
  return getAuth(getFirebaseAdminApp());
}

export function getAdminFirestore(): Firestore {
  return getFirestore(getFirebaseAdminApp());
}
