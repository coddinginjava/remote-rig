import { z } from "zod";

const hhmmRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

const publicEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  NEXT_PUBLIC_FIREBASE_API_KEY: z.string().optional().default(""),
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: z.string().optional().default(""),
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: z.string().optional().default(""),
  NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: z.string().optional().default(""),
  NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: z.string().optional().default(""),
  NEXT_PUBLIC_FIREBASE_APP_ID: z.string().optional().default(""),
  NEXT_PUBLIC_USE_FIREBASE_EMULATOR: z
    .enum(["true", "false"])
    .optional()
    .default("false"),
  NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST: z
    .string()
    .optional()
    .default("127.0.0.1:9099"),
  NEXT_PUBLIC_LIVEKIT_URL: z.string().optional().default(""),
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: z
    .string()
    .optional()
    .default("")
    .refine(
      (val) => val === "" || val.startsWith("pk_test_"),
      "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY must be a Stripe test key (pk_test_...)"
    ),
});

const serverEnvSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  ENABLE_LOCAL_DEV_ADAPTER: z
    .enum(["true", "false"])
    .optional()
    .default("false"),
  ENABLE_STRIPE_TEST_CLOCK_CONTROLS: z
    .enum(["true", "false"])
    .optional()
    .default("false"),
  FIREBASE_PROJECT_ID: z.string().optional().default(""),
  FIREBASE_CLIENT_EMAIL: z.string().optional().default(""),
  FIREBASE_PRIVATE_KEY: z.string().optional().default(""),
  FIRESTORE_EMULATOR_HOST: z.string().optional().default(""),
  LIVEKIT_URL: z.string().optional().default(""),
  LIVEKIT_API_KEY: z.string().optional().default(""),
  LIVEKIT_API_SECRET: z.string().optional().default(""),
  STRIPE_SECRET_KEY: z
    .string()
    .optional()
    .default("")
    .refine(
      (val) => val === "" || val.startsWith("sk_test_"),
      "STRIPE_SECRET_KEY must be a Stripe Test Mode secret key (sk_test_...). Live keys are blocked."
    ),
  STRIPE_WEBHOOK_SECRET: z.string().optional().default(""),
  STRIPE_PRICE_STARTER_MONTHLY: z.string().optional().default(""),
  STRIPE_PRICE_PROFESSIONAL_MONTHLY: z.string().optional().default(""),
  STRIPE_PRICE_ENTERPRISE_MONTHLY: z.string().optional().default(""),
  STRIPE_PRICE_CREDIT_PACK_BASIC: z.string().optional().default(""),
  STRIPE_PRICE_CREDIT_PACK_OPERATIONS: z.string().optional().default(""),
  STRIPE_PRICE_CREDIT_PACK_ENTERPRISE: z.string().optional().default(""),
  STRIPE_PRICE_STANDARD_MINUTE: z.string().optional().default(""),
  STRIPE_PRICE_EMERGENCY_MINUTE: z.string().optional().default(""),
  STRIPE_METER_STANDARD_EVENT: z
    .string()
    .optional()
    .default("standard_expert_minute"),
  STRIPE_METER_EMERGENCY_EVENT: z
    .string()
    .optional()
    .default("emergency_expert_minute"),
  BILLING_CURRENCY: z
    .string()
    .regex(/^[A-Z]{3}$/, "BILLING_CURRENCY must be a 3-letter ISO currency code")
    .default("USD"),
  AFTER_HOURS_UTC_START: z
    .string()
    .regex(hhmmRegex, "AFTER_HOURS_UTC_START must be HH:MM (00:00-23:59)")
    .default("18:00"),
  AFTER_HOURS_UTC_END: z
    .string()
    .regex(hhmmRegex, "AFTER_HOURS_UTC_END must be HH:MM (00:00-23:59)")
    .default("05:59"),
  RECONNECT_GRACE_SECONDS: z.coerce.number().int().min(10).max(3600).default(120),
  PREPAID_CREDIT_EXPIRY_DAYS: z.coerce.number().int().min(1).max(3650).default(90),
  QR_PAIRING_TTL_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),
  HEARTBEAT_INTERVAL_SECONDS: z.coerce.number().int().min(3).max(120).default(10),
});

export type PublicEnv = z.infer<typeof publicEnvSchema>;
export type ServerEnv = z.infer<typeof serverEnvSchema>;

export class EnvValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EnvValidationError";
  }
}

export function getPublicEnv(): PublicEnv {
  const parsed = publicEnvSchema.safeParse({
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
    NEXT_PUBLIC_FIREBASE_API_KEY: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? "",
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN:
      process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? "",
    NEXT_PUBLIC_FIREBASE_PROJECT_ID:
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "",
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET:
      process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ?? "",
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID:
      process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? "",
    NEXT_PUBLIC_FIREBASE_APP_ID: process.env.NEXT_PUBLIC_FIREBASE_APP_ID ?? "",
    NEXT_PUBLIC_USE_FIREBASE_EMULATOR:
      process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATOR || "false",
    NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST:
      process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099",
    NEXT_PUBLIC_LIVEKIT_URL: process.env.NEXT_PUBLIC_LIVEKIT_URL ?? "",
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY:
      process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "",
  });

  if (!parsed.success) {
    throw new EnvValidationError(
      `Invalid public environment configuration: ${parsed.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`
    );
  }
  return parsed.data;
}

export function getServerEnv(): ServerEnv {
  if (typeof window !== "undefined") {
    throw new Error("getServerEnv() must never be imported or called in browser code.");
  }

  const parsed = serverEnvSchema.safeParse({
    NODE_ENV: process.env.NODE_ENV || "development",
    ENABLE_LOCAL_DEV_ADAPTER: process.env.ENABLE_LOCAL_DEV_ADAPTER || "false",
    ENABLE_STRIPE_TEST_CLOCK_CONTROLS:
      process.env.ENABLE_STRIPE_TEST_CLOCK_CONTROLS || "false",
    FIREBASE_PROJECT_ID: process.env.FIREBASE_PROJECT_ID ?? "",
    FIREBASE_CLIENT_EMAIL: process.env.FIREBASE_CLIENT_EMAIL ?? "",
    FIREBASE_PRIVATE_KEY: process.env.FIREBASE_PRIVATE_KEY ?? "",
    FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST ?? "",
    LIVEKIT_URL: process.env.LIVEKIT_URL ?? "",
    LIVEKIT_API_KEY: process.env.LIVEKIT_API_KEY ?? "",
    LIVEKIT_API_SECRET: process.env.LIVEKIT_API_SECRET ?? "",
    STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY ?? "",
    STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET ?? "",
    STRIPE_PRICE_STARTER_MONTHLY: process.env.STRIPE_PRICE_STARTER_MONTHLY ?? "",
    STRIPE_PRICE_PROFESSIONAL_MONTHLY:
      process.env.STRIPE_PRICE_PROFESSIONAL_MONTHLY ?? "",
    STRIPE_PRICE_ENTERPRISE_MONTHLY:
      process.env.STRIPE_PRICE_ENTERPRISE_MONTHLY ?? "",
    STRIPE_PRICE_CREDIT_PACK_BASIC:
      process.env.STRIPE_PRICE_CREDIT_PACK_BASIC ?? "",
    STRIPE_PRICE_CREDIT_PACK_OPERATIONS:
      process.env.STRIPE_PRICE_CREDIT_PACK_OPERATIONS ?? "",
    STRIPE_PRICE_CREDIT_PACK_ENTERPRISE:
      process.env.STRIPE_PRICE_CREDIT_PACK_ENTERPRISE ?? "",
    STRIPE_PRICE_STANDARD_MINUTE: process.env.STRIPE_PRICE_STANDARD_MINUTE ?? "",
    STRIPE_PRICE_EMERGENCY_MINUTE: process.env.STRIPE_PRICE_EMERGENCY_MINUTE ?? "",
    STRIPE_METER_STANDARD_EVENT:
      process.env.STRIPE_METER_STANDARD_EVENT || "standard_expert_minute",
    STRIPE_METER_EMERGENCY_EVENT:
      process.env.STRIPE_METER_EMERGENCY_EVENT || "emergency_expert_minute",
    BILLING_CURRENCY: process.env.BILLING_CURRENCY || "USD",
    AFTER_HOURS_UTC_START: process.env.AFTER_HOURS_UTC_START || "18:00",
    AFTER_HOURS_UTC_END: process.env.AFTER_HOURS_UTC_END || "05:59",
    RECONNECT_GRACE_SECONDS: process.env.RECONNECT_GRACE_SECONDS || 120,
    PREPAID_CREDIT_EXPIRY_DAYS: process.env.PREPAID_CREDIT_EXPIRY_DAYS || 90,
    QR_PAIRING_TTL_SECONDS: process.env.QR_PAIRING_TTL_SECONDS || 300,
    HEARTBEAT_INTERVAL_SECONDS: process.env.HEARTBEAT_INTERVAL_SECONDS || 10,
  });

  if (!parsed.success) {
    throw new EnvValidationError(
      `Invalid server environment configuration: ${parsed.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`
    );
  }
  return parsed.data;
}

export interface IntegrationReadiness {
  firebaseClient: { configured: boolean; missing: string[] };
  firebaseAdmin: { configured: boolean; missing: string[] };
  livekit: { configured: boolean; missing: string[] };
  stripe: { configured: boolean; missing: string[] };
}

export function getIntegrationReadiness(): IntegrationReadiness {
  const pub = getPublicEnv();
  const srv = getServerEnv();

  const missingFirebaseClient: string[] = [];
  if (!pub.NEXT_PUBLIC_FIREBASE_API_KEY) missingFirebaseClient.push("NEXT_PUBLIC_FIREBASE_API_KEY");
  if (!pub.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN) missingFirebaseClient.push("NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN");
  if (!pub.NEXT_PUBLIC_FIREBASE_PROJECT_ID) missingFirebaseClient.push("NEXT_PUBLIC_FIREBASE_PROJECT_ID");
  if (!pub.NEXT_PUBLIC_FIREBASE_APP_ID) missingFirebaseClient.push("NEXT_PUBLIC_FIREBASE_APP_ID");

  const missingFirebaseAdmin: string[] = [];
  if (!srv.FIRESTORE_EMULATOR_HOST) {
    if (!srv.FIREBASE_PROJECT_ID) missingFirebaseAdmin.push("FIREBASE_PROJECT_ID");
    if (!srv.FIREBASE_CLIENT_EMAIL) missingFirebaseAdmin.push("FIREBASE_CLIENT_EMAIL");
    if (!srv.FIREBASE_PRIVATE_KEY) missingFirebaseAdmin.push("FIREBASE_PRIVATE_KEY");
  }

  const missingLivekit: string[] = [];
  if (!srv.LIVEKIT_URL) missingLivekit.push("LIVEKIT_URL");
  if (!pub.NEXT_PUBLIC_LIVEKIT_URL) missingLivekit.push("NEXT_PUBLIC_LIVEKIT_URL");
  if (!srv.LIVEKIT_API_KEY) missingLivekit.push("LIVEKIT_API_KEY");
  if (!srv.LIVEKIT_API_SECRET) missingLivekit.push("LIVEKIT_API_SECRET");

  const missingStripe: string[] = [];
  if (!pub.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY) missingStripe.push("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY");
  if (!srv.STRIPE_SECRET_KEY) missingStripe.push("STRIPE_SECRET_KEY");

  return {
    firebaseClient: {
      configured: missingFirebaseClient.length === 0,
      missing: missingFirebaseClient,
    },
    firebaseAdmin: {
      configured: missingFirebaseAdmin.length === 0,
      missing: missingFirebaseAdmin,
    },
    livekit: {
      configured: missingLivekit.length === 0,
      missing: missingLivekit,
    },
    stripe: {
      configured: missingStripe.length === 0,
      missing: missingStripe,
    },
  };
}

export function requireFirebaseAdminEnv(): {
  projectId: string;
  clientEmail: string;
  privateKey: string;
  emulatorHost: string;
} {
  const srv = getServerEnv();
  if (srv.FIRESTORE_EMULATOR_HOST) {
    return {
      projectId: srv.FIREBASE_PROJECT_ID || getPublicEnv().NEXT_PUBLIC_FIREBASE_PROJECT_ID || "remoterig-dev",
      clientEmail: srv.FIREBASE_CLIENT_EMAIL,
      privateKey: srv.FIREBASE_PRIVATE_KEY,
      emulatorHost: srv.FIRESTORE_EMULATOR_HOST,
    };
  }
  if (!srv.FIREBASE_PROJECT_ID || !srv.FIREBASE_CLIENT_EMAIL || !srv.FIREBASE_PRIVATE_KEY) {
    throw new EnvValidationError(
      "Firebase Admin SDK is not configured. Missing FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, or FIREBASE_PRIVATE_KEY in .env.local."
    );
  }
  return {
    projectId: srv.FIREBASE_PROJECT_ID,
    clientEmail: srv.FIREBASE_CLIENT_EMAIL,
    privateKey: srv.FIREBASE_PRIVATE_KEY.trim()
      .replace(/^["']|["']$/g, "")
      .replace(/\\n/g, "\n"),
    emulatorHost: "",
  };
}

export function isLiveKitConfigured(): boolean {
  return getIntegrationReadiness().livekit.configured;
}

export function requireLiveKitEnv(): {
  wsUrl: string;
  publicWsUrl: string;
  apiKey: string;
  apiSecret: string;
} {
  const srv = getServerEnv();
  const pub = getPublicEnv();
  if (
    !srv.LIVEKIT_URL ||
    !pub.NEXT_PUBLIC_LIVEKIT_URL ||
    !srv.LIVEKIT_API_KEY ||
    !srv.LIVEKIT_API_SECRET
  ) {
    throw new EnvValidationError(
      "LiveKit Cloud is not configured. Add LIVEKIT_URL, NEXT_PUBLIC_LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET to .env.local."
    );
  }
  return {
    wsUrl: srv.LIVEKIT_URL,
    publicWsUrl: pub.NEXT_PUBLIC_LIVEKIT_URL,
    apiKey: srv.LIVEKIT_API_KEY,
    apiSecret: srv.LIVEKIT_API_SECRET,
  };
}
