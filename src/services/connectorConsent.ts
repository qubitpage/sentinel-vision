import { Alert } from "react-native";
import * as SecureStore from "expo-secure-store";

export type ConnectorKey = "contacts" | "calls" | "sms" | "whatsapp" | "email" | "maps" | "system";

export type ConnectorConsent = {
  granted: boolean;
  grantedAt?: number;
};

export type ConnectorConsentMap = Record<ConnectorKey, ConnectorConsent>;

const STORE_KEY = "sentinel.connector.consents.v1";

export const CONNECTOR_DETAILS: Record<ConnectorKey, { label: string; scopes: string[]; note: string }> = {
  contacts: {
    label: "Contacts",
    scopes: ["Read contact names", "Read phone numbers", "Read email addresses"],
    note: "Used only to find the person you ask for by voice.",
  },
  calls: {
    label: "Calls",
    scopes: ["Resolve contact by name", "Open the phone call screen"],
    note: "Android still asks you to confirm calls when the OS requires it.",
  },
  sms: {
    label: "SMS",
    scopes: ["Resolve contact by name", "Prepare SMS message text"],
    note: "Messages are opened in the SMS composer so you can review before sending.",
  },
  whatsapp: {
    label: "WhatsApp",
    scopes: ["Resolve contact by name", "Open WhatsApp chat or share sheet", "Prepare WhatsApp message text"],
    note: "This does not read WhatsApp chats or groups. Reading or controlling WhatsApp screens needs an Android Accessibility Service enabled by you, or an official business API for approved business messages.",
  },
  email: {
    label: "Email",
    scopes: ["Resolve contact email", "Open your email app", "Prepare email subject and body", "Read latest IMAP message headers after you configure and test your account"],
    note: "Configure SMTP and IMAP with an app password for Gmail, Outlook, Yahoo, or a private domain. The app tests the real mail server before background inbox reading is enabled.",
  },
  maps: {
    label: "Maps",
    scopes: ["Use location", "Open walking directions", "Search nearby places"],
    note: "Used for maps, nearby places, rides, and accessible route planning.",
  },
  system: {
    label: "System Control",
    scopes: ["Enable Sentinel Vision Control in Android Accessibility settings", "Read active screen text", "Tap visible text controls", "Scroll", "Use Back, Home, Recents, notifications, and quick settings", "Type into focused text fields"],
    note: "This uses a real native Android Accessibility Service. Android requires you to enable it manually in Accessibility settings. It can act on visible screen content, but cannot secretly access account APIs or encrypted chats in the background.",
  },
};

const emptyConsentMap = (): ConnectorConsentMap => ({
  contacts: { granted: false },
  calls: { granted: false },
  sms: { granted: false },
  whatsapp: { granted: false },
  email: { granted: false },
  maps: { granted: false },
  system: { granted: false },
});

export async function loadConnectorConsents(): Promise<ConnectorConsentMap> {
  try {
    const raw = await SecureStore.getItemAsync(STORE_KEY);
    if (!raw) return emptyConsentMap();
    return { ...emptyConsentMap(), ...JSON.parse(raw) };
  } catch {
    return emptyConsentMap();
  }
}

export async function saveConnectorConsent(key: ConnectorKey, granted: boolean): Promise<ConnectorConsentMap> {
  const current = await loadConnectorConsents();
  const next: ConnectorConsentMap = {
    ...current,
    [key]: granted ? { granted: true, grantedAt: Date.now() } : { granted: false },
  };
  await SecureStore.setItemAsync(STORE_KEY, JSON.stringify(next));
  return next;
}

export async function hasConnectorConsent(key: ConnectorKey): Promise<boolean> {
  const current = await loadConnectorConsents();
  return Boolean(current[key]?.granted);
}

export function requestConnectorConsent(key: ConnectorKey): Promise<boolean> {
  return new Promise((resolve) => {
    const details = CONNECTOR_DETAILS[key];
    Alert.alert(
      `Connect ${details.label}?`,
      `${details.scopes.join("\n")}\n\n${details.note}`,
      [
        {
          text: "Not now",
          style: "cancel",
          onPress: () => resolve(false),
        },
        {
          text: "Allow",
          onPress: async () => {
            await saveConnectorConsent(key, true);
            resolve(true);
          },
        },
      ]
    );
  });
}

export async function ensureConnectorConsent(key: ConnectorKey): Promise<boolean> {
  if (await hasConnectorConsent(key)) return true;
  return await requestConnectorConsent(key);
}
