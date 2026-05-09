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
};

let cached: AppSettings = { ...DEFAULT_SETTINGS };
let loaded = false;

export async function loadAppSettings(): Promise<AppSettings> {
  try {
    const raw = await SecureStore.getItemAsync(STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      cached = { ...DEFAULT_SETTINGS, ...parsed };
    } else {
      cached = { ...DEFAULT_SETTINGS };
    }
  } catch {
    cached = { ...DEFAULT_SETTINGS };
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
  cached = { ...cached, ...patch };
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
