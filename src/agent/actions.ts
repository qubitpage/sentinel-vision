import { Linking, Platform } from "react-native";
import * as tts from "../services/tts";
import { confirmHaptic, alertHaptic } from "../services/haptics";
import { findContact } from "../services/contacts";

/**
 * Make a phone call
 */
export async function executeCall(params: Record<string, string>): Promise<string> {
  const { contact } = params;
  if (!contact) return "Who should I call? Say a name or number.";

  // Try to find contact by name
  const resolved = await findContact(contact);
  const number = resolved?.phoneNumber || contact;
  const name = resolved?.name || contact;

  if (!number || number.length < 3) {
    return `I couldn't find a number for ${contact}. Can you say the name again or give me the number?`;
  }

  confirmHaptic();
  const url = `tel:${encodeURIComponent(number)}`;
  const canOpen = await Linking.canOpenURL(url);

  if (canOpen) {
    await Linking.openURL(url);
    return `Calling ${name}.`;
  }
  return `Unable to make calls on this device.`;
}

/**
 * Send SMS
 */
export async function executeSMS(params: Record<string, string>): Promise<string> {
  const { contact, message } = params;
  if (!contact) return "Who should I text? Say a name or number.";
  if (!message) return `What message should I send to ${contact}?`;

  const resolved = await findContact(contact);
  const number = resolved?.phoneNumber || contact;
  const name = resolved?.name || contact;

  if (!number || number.length < 3) {
    return `I couldn't find ${contact} in your contacts. Can you say the number?`;
  }

  confirmHaptic();
  const url = Platform.select({
    android: `sms:${number}?body=${encodeURIComponent(message)}`,
    ios: `sms:${number}&body=${encodeURIComponent(message)}`,
    default: `sms:${number}?body=${encodeURIComponent(message)}`,
  })!;

  const canOpen = await Linking.canOpenURL(url);
  if (canOpen) {
    await Linking.openURL(url);
    return `Opening message to ${name}: "${message}"`;
  }
  return `Unable to send SMS on this device.`;
}

/**
 * Send WhatsApp message
 */
export async function executeWhatsApp(params: Record<string, string>): Promise<string> {
  const { contact, message } = params;
  if (!contact) return "Who should I WhatsApp?";

  const resolved = await findContact(contact);
  // WhatsApp needs international format without +
  let number = resolved?.phoneNumber || contact;
  number = number.replace(/[^0-9]/g, "");

  const text = message || "";
  const url = `whatsapp://send?phone=${number}&text=${encodeURIComponent(text)}`;

  const canOpen = await Linking.canOpenURL(url);
  if (canOpen) {
    confirmHaptic();
    await Linking.openURL(url);
    return message
      ? `Sending WhatsApp to ${resolved?.name || contact}: "${message}"`
      : `Opening WhatsApp chat with ${resolved?.name || contact}.`;
  }
  return "WhatsApp is not installed on this device.";
}

/**
 * Open an app by name
 */
export async function executeOpenApp(params: Record<string, string>): Promise<string> {
  const { app } = params;
  if (!app) return "Which app should I open?";

  // Common app package names / URL schemes
  const appMap: Record<string, { android: string; ios: string; label: string }> = {
    spotify: { android: "com.spotify.music", ios: "spotify://", label: "Spotify" },
    youtube: { android: "com.google.android.youtube", ios: "youtube://", label: "YouTube" },
    maps: { android: "com.google.android.apps.maps", ios: "maps://", label: "Maps" },
    chrome: { android: "com.android.chrome", ios: "googlechrome://", label: "Chrome" },
    whatsapp: { android: "com.whatsapp", ios: "whatsapp://", label: "WhatsApp" },
    instagram: { android: "com.instagram.android", ios: "instagram://", label: "Instagram" },
    facebook: { android: "com.facebook.katana", ios: "fb://", label: "Facebook" },
    telegram: { android: "org.telegram.messenger", ios: "tg://", label: "Telegram" },
    camera: { android: "com.android.camera", ios: "camera://", label: "Camera" },
    settings: { android: "com.android.settings", ios: "app-settings://", label: "Settings" },
    clock: { android: "com.google.android.deskclock", ios: "clock-alarm://", label: "Clock" },
    calculator: { android: "com.google.android.calculator", ios: "calc://", label: "Calculator" },
    calendar: { android: "com.google.android.calendar", ios: "calshow://", label: "Calendar" },
    gmail: { android: "com.google.android.gm", ios: "googlegmail://", label: "Gmail" },
    music: { android: "com.google.android.music", ios: "music://", label: "Music" },
  };

  const lower = app.toLowerCase().trim();
  const found = appMap[lower];

  if (found) {
    const url = Platform.OS === "android"
      ? `intent://#Intent;package=${found.android};end`
      : found.ios;

    // On Android, try the package intent
    if (Platform.OS === "android") {
      // Use a simpler approach - launch via package
      const launchUrl = `market://launch?id=${found.android}`;
      try {
        await Linking.openURL(launchUrl);
        confirmHaptic();
        return `Opening ${found.label}.`;
      } catch {
        // Try direct intent
        try {
          await Linking.sendIntent("android.intent.action.MAIN", [
            { key: "package", value: found.android },
          ]);
          return `Opening ${found.label}.`;
        } catch {
          return `Couldn't open ${found.label}. It may not be installed.`;
        }
      }
    } else {
      const canOpen = await Linking.canOpenURL(found.ios);
      if (canOpen) {
        await Linking.openURL(found.ios);
        confirmHaptic();
        return `Opening ${found.label}.`;
      }
    }
  }

  return `I don't know how to open "${app}". Try saying the exact app name.`;
}

/**
 * Get current time
 */
export function executeTime(): string {
  const now = new Date();
  const hours = now.getHours();
  const minutes = now.getMinutes();
  const ampm = hours >= 12 ? "PM" : "AM";
  const h = hours % 12 || 12;
  const m = minutes < 10 ? `0${minutes}` : minutes;

  const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const day = days[now.getDay()];
  const month = months[now.getMonth()];
  const date = now.getDate();

  return `It's ${h}:${m} ${ampm}, ${day}, ${month} ${date}.`;
}

/**
 * Adjust volume (uses system intent)
 */
export async function executeVolume(params: Record<string, string>): Promise<string> {
  const { direction } = params;
  // On React Native we can't directly control volume without a native module
  // But we can inform the user
  if (direction === "mute") {
    return "I can't mute the phone directly yet. Use the physical volume buttons to mute.";
  }
  return `Please use the physical volume buttons to turn the volume ${direction}.`;
}
