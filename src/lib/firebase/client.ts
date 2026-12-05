"use client";

import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  connectAuthEmulator,
  getAuth,
  type Auth,
} from "firebase/auth";
import { getPublicEnv } from "@/lib/env";

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let emulatorConnected = false;

export function isFirebaseClientConfigured(): boolean {
  const pub = getPublicEnv();
  return Boolean(
    pub.NEXT_PUBLIC_FIREBASE_API_KEY &&
      pub.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN &&
      pub.NEXT_PUBLIC_FIREBASE_PROJECT_ID &&
      pub.NEXT_PUBLIC_FIREBASE_APP_ID
  );
}

export function getFirebaseClientApp(): FirebaseApp {
  if (cachedApp) return cachedApp;

  const pub = getPublicEnv();
  if (!isFirebaseClientConfigured()) {
    throw new Error(
      "Firebase Client SDK is not configured. Populate NEXT_PUBLIC_FIREBASE_* values in .env.local."
    );
  }

  cachedApp =
    getApps().length > 0
      ? getApp()
      : initializeApp({
          apiKey: pub.NEXT_PUBLIC_FIREBASE_API_KEY,
          authDomain: pub.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
          projectId: pub.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
          storageBucket: pub.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || undefined,
          messagingSenderId:
            pub.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || undefined,
          appId: pub.NEXT_PUBLIC_FIREBASE_APP_ID,
        });

  return cachedApp;
}

export function getFirebaseClientAuth(): Auth {
  if (cachedAuth) return cachedAuth;
  const app = getFirebaseClientApp();
  const auth = getAuth(app);

  const pub = getPublicEnv();
  if (
    pub.NEXT_PUBLIC_USE_FIREBASE_EMULATOR === "true" &&
    !emulatorConnected &&
    typeof window !== "undefined"
  ) {
    connectAuthEmulator(
      auth,
      `http://${pub.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST}`,
      { disableWarnings: true }
    );
    emulatorConnected = true;
  }

  cachedAuth = auth;
  return auth;
}
