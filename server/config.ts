import fs from 'node:fs';
import path from 'node:path';

export interface FirebaseAppletConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  messagingSenderId: string;
}

const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
const rawConfig = fs.readFileSync(configPath, 'utf8');
export const FIREBASE_CONFIG: FirebaseAppletConfig = JSON.parse(rawConfig);

export const BOOTSTRAPPED_CEO_EMAIL = 'bbhanu427@gmail.com';
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const FALLBACK_GEMINI_MODEL = 'gemini-4-hydrogen';
export const MAX_GEMINI_RETRIES = 2;
export const GEMINI_RETRY_BASE_MS = 650;

export const SERVER_PORT = Number(process.env.PORT || 3000);

const parsedDailyLimit = Number(process.env.RESEARCH_DAILY_RUN_LIMIT || 25);
export const ZERO_BUDGET_DAILY_RUN_LIMIT =
  Number.isFinite(parsedDailyLimit) && parsedDailyLimit >= 1
    ? Math.min(100, Math.floor(parsedDailyLimit))
    : 25;

export function getEnvStatus() {
  const disableFirecrawlKeyless =
    String(process.env.DISABLE_FIRECRAWL_KEYLESS || '').trim().toLowerCase() === 'true';

  return {
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
    tavilyConfigured: Boolean(process.env.TAVILY_API_KEY && process.env.TAVILY_API_KEY.trim().length > 8),
    firecrawlKeylessEnabled: !disableFirecrawlKeyless,
    resendConfigured: Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM),
    smtpConfigured: Boolean(
      process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS && process.env.EMAIL_FROM
    ),
    metaInstagramConfigured: Boolean(process.env.META_ACCESS_TOKEN && process.env.META_IG_BUSINESS_ID),
    razorpayConfigured: Boolean(
      process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET && process.env.RAZORPAY_WEBHOOK_SECRET
    ),
    razorpayWebhookConfigured: Boolean(process.env.RAZORPAY_WEBHOOK_SECRET),
    videoStorageConfigured: Boolean(process.env.VIDEO_STORAGE_BUCKET),
  };
}
