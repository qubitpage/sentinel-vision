import * as SecureStore from "expo-secure-store";

export type AppSettings = {
  setupCompletedAt: number | null;
  setupVersion: number;
  lastMode: "assistant" | "navigation";
  apiKey: string;
  apiUrl: string;
  visionModel: string;
  textModel: string;
  routerModel: string;
  email: EmailConnectorSettings;
};

export type EmailConnectorSettings = {
  provider: "gmail" | "outlook" | "yahoo" | "private";
  address: string;
  displayName: string;
  smtpHost: string;
  smtpPort: string;
  smtpSecure: boolean;
  smtpUsername: string;
  smtpPassword: string;
  imapHost: string;
  imapPort: string;
  imapSecure: boolean;
  imapUsername: string;
  imapPassword: string;
  lastTestedAt: number | null;
  lastTestResult: "untested" | "ok" | "failed";
};

const STORE_KEY = "sentinel.app.settings.v1";
const SETUP_VERSION = 2;

export const DEFAULT_SETTINGS: AppSettings = {
  setupCompletedAt: null,
  setupVersion: 0,
  lastMode: "assistant",
  apiKey: "",
  apiUrl: "https://api.akashml.com/v1/chat/completions",
  visionModel: "Qwen/Qwen3.6-35B-A3B",
  textModel: "deepseek-ai/DeepSeek-V4-Flash",
  routerModel: "deepseek-ai/DeepSeek-V4-Flash",
  email: {
    provider: "gmail",
    address: "",
    displayName: "",
    smtpHost: "smtp.gmail.com",
    smtpPort: "465",
    smtpSecure: true,
    smtpUsername: "",
    smtpPassword: "",
    imapHost: "imap.gmail.com",
    imapPort: "993",
    imapSecure: true,
    imapUsername: "",
    imapPassword: "",
    lastTestedAt: null,
    lastTestResult: "untested",
  },
};

function normalizeSettings(value: Partial<AppSettings>): AppSettings {
  return {
    ...DEFAULT_SETTINGS,
    ...value,
    email: {
      ...DEFAULT_SETTINGS.email,
      ...(value.email || {}),
    },
  };
}

let cached: AppSettings = normalizeSettings(DEFAULT_SETTINGS);
let loaded = false;

export async function loadAppSettings(): Promise<AppSettings> {
  try {
    const raw = await SecureStore.getItemAsync(STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      cached = normalizeSettings(parsed);
    } else {
      cached = normalizeSettings(DEFAULT_SETTINGS);
    }
  } catch {
    cached = normalizeSettings(DEFAULT_SETTINGS);
  }
  loaded = true;
  return cached;
}

export function getAppSettings(): AppSettings {
  return cached;
}

export function isSettingsLoaded(): boolean {
  return loaded;
}

export async function saveAppSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  if (!loaded) await loadAppSettings();
  cached = normalizeSettings({ ...cached, ...patch, email: { ...cached.email, ...patch.email } });
  try {
    await SecureStore.setItemAsync(STORE_KEY, JSON.stringify(cached));
  } catch {
    // ignore persistence failure
  }
  return cached;
}

export async function markSetupComplete(): Promise<AppSettings> {
  return await saveAppSettings({
    setupCompletedAt: Date.now(),
    setupVersion: SETUP_VERSION,
  });
}

export async function resetSetup(): Promise<AppSettings> {
  return await saveAppSettings({ setupCompletedAt: null, setupVersion: 0 });
}

export function isSetupComplete(s: AppSettings): boolean {
  return Boolean(s.setupCompletedAt) && s.setupVersion === SETUP_VERSION;
}

export const CURRENT_SETUP_VERSION = SETUP_VERSION;
