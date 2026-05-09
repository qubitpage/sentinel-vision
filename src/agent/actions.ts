import { Linking, Platform } from "react-native";
import * as SMS from "expo-sms";
import { confirmHaptic } from "../services/haptics";
import { findContact, getAllContacts } from "../services/contacts";
import { ensureConnectorConsent } from "../services/connectorConsent";

const looksLikePhoneNumber = (value: string): boolean => /\+?[0-9][0-9\s().-]{2,}/.test(value.trim());

/**
 * Make a phone call
 */
export async function executeCall(params: Record<string, string>): Promise<string> {
  const { contact, displayName, resolvedPhone } = params;
  if (!contact) return "Who should I call? Say a name or number.";

  if (!(await ensureConnectorConsent("calls"))) {
    return "I need your consent before I can use calling.";
  }

  const shouldResolveContact = !resolvedPhone && !looksLikePhoneNumber(contact);
  if (shouldResolveContact && !(await ensureConnectorConsent("contacts"))) {
    return "I need contacts consent to call someone by name. You can also say the number.";
  }

  const resolved = shouldResolveContact ? await findContact(contact) : null;
  const number = resolvedPhone || resolved?.phoneNumber || contact;
  const name = displayName || resolved?.name || contact;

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
  const { contact, message, displayName, resolvedPhone } = params;
  if (!contact) return "Who should I text? Say a name or number.";
  if (!message) return `What message should I send to ${contact}?`;

  if (!(await ensureConnectorConsent("sms"))) {
    return "I need your consent before I can prepare SMS messages.";
  }

  const shouldResolveContact = !resolvedPhone && !looksLikePhoneNumber(contact);
  if (shouldResolveContact && !(await ensureConnectorConsent("contacts"))) {
    return "I need contacts consent to text someone by name. You can also say the number.";
  }

  const resolved = shouldResolveContact ? await findContact(contact) : null;
  const number = resolvedPhone || resolved?.phoneNumber || contact;
  const name = displayName || resolved?.name || contact;

  if (!number || number.length < 3) {
    return `I couldn't find a phone number for ${contact}. Say the contact name again, or say the number digit by digit.`;
  }

  const isAvailable = await SMS.isAvailableAsync();
  if (isAvailable) {
    confirmHaptic();
    await SMS.sendSMSAsync([number], message);
    return `Prepared SMS to ${name}. Review it and press send.`;
  }

  const url = Platform.select({
    android: `sms:${number}?body=${encodeURIComponent(message)}`,
    ios: `sms:${number}&body=${encodeURIComponent(message)}`,
    default: `sms:${number}?body=${encodeURIComponent(message)}`,
  })!;
  await Linking.openURL(url);
  return `Prepared SMS to ${name}. Review it and press send.`;
}

/**
 * Send WhatsApp message
 */
export async function executeWhatsApp(params: Record<string, string>): Promise<string> {
  const { contact, message, displayName, resolvedPhone } = params;
  if (!(await ensureConnectorConsent("whatsapp"))) {
    return "I need your consent before I can prepare WhatsApp messages.";
  }

  if (!contact) {
    try {
      await Linking.openURL(`whatsapp://send?text=${encodeURIComponent(message || "")}`);
      confirmHaptic();
      return "Opening WhatsApp. Choose the contact and confirm the message.";
    } catch {
      return "WhatsApp is not installed on this device.";
    }
  }

  const shouldResolveContact = !resolvedPhone && !looksLikePhoneNumber(contact);
  if (shouldResolveContact && !(await ensureConnectorConsent("contacts"))) {
    return "I need contacts consent to send WhatsApp to someone by name. You can also say the number.";
  }

  const resolved = shouldResolveContact ? await findContact(contact) : null;
  // WhatsApp needs international format without +
  const name = displayName || resolved?.name || contact;
  let number = resolvedPhone || resolved?.phoneNumber || contact;
  number = number.replace(/[^0-9]/g, "");

  const text = message || "";
  const url = number.length >= 6
    ? `whatsapp://send?phone=${number}&text=${encodeURIComponent(text)}`
    : `whatsapp://send?text=${encodeURIComponent(text)}`;

  const canOpen = await Linking.canOpenURL(url);
  if (canOpen) {
    confirmHaptic();
    await Linking.openURL(url);
    return message
      ? `Opening WhatsApp for ${name}. Confirm send there.`
      : `Opening WhatsApp chat with ${name}.`;
  }
  return "WhatsApp is not installed on this device.";
}

/**
 * Open an app by name
 */
export async function executeOpenApp(params: Record<string, string>): Promise<string> {
  const { app } = params;
  if (!app) return "Which app should I open?";

  if (!(await ensureConnectorConsent("system"))) {
    return "I need your consent before I can open other apps or system screens.";
  }

  const appMap: Record<string, { urls: string[]; label: string }> = {
    spotify: { urls: ["spotify://", "https://open.spotify.com/"], label: "Spotify" },
    youtube: { urls: ["vnd.youtube://", "https://www.youtube.com/"], label: "YouTube" },
    maps: { urls: ["geo:0,0?q=nearby", "https://maps.google.com/"], label: "Maps" },
    chrome: { urls: ["googlechrome://", "https://www.google.com/"], label: "Chrome" },
    whatsapp: { urls: ["whatsapp://send?text=", "https://wa.me/?text="], label: "WhatsApp" },
    instagram: { urls: ["instagram://app", "https://www.instagram.com/"], label: "Instagram" },
    facebook: { urls: ["fb://", "https://www.facebook.com/"], label: "Facebook" },
    telegram: { urls: ["tg://", "https://t.me/"], label: "Telegram" },
    camera: { urls: ["camera://"], label: "Camera" },
    settings: { urls: ["app-settings:"], label: "Settings" },
    clock: { urls: ["clock-alarm://"], label: "Clock" },
    calculator: { urls: ["calculator://"], label: "Calculator" },
    calendar: { urls: ["content://com.android.calendar/time/", "https://calendar.google.com/"], label: "Calendar" },
    gmail: { urls: ["googlegmail://co", "mailto:"], label: "Gmail" },
    email: { urls: ["mailto:"], label: "Email" },
    sms: { urls: ["sms:"], label: "Messages" },
    phone: { urls: ["tel:"], label: "Phone" },
    calls: { urls: ["tel:"], label: "Phone" },
    music: { urls: ["music://", "https://music.youtube.com/"], label: "Music" },
  };

  const lower = app.toLowerCase().trim();
  const found = appMap[lower];

  if (found) {
    for (const url of found.urls) {
      try {
        await Linking.openURL(url);
        confirmHaptic();
        return `Opening ${found.label}.`;
      } catch {}
    }
    return `Couldn't open ${found.label}. It may not be installed.`;
  }

  return `I don't know how to open "${app}". Try saying the exact app name.`;
}

export async function executeListContacts(): Promise<string> {
  if (!(await ensureConnectorConsent("contacts"))) {
    return "I need contacts consent before I can read your contact list.";
  }

  const contacts = await getAllContacts();
  if (contacts.length === 0) return "I couldn't find readable contacts on this device.";

  const names = contacts.slice(0, 8).map((contact) => contact.name).join(", ");
  const more = contacts.length > 8 ? `, and ${contacts.length - 8} more` : "";
  return `I found ${contacts.length} contacts. First contacts: ${names}${more}.`;
}

export async function executeFindContact(params: Record<string, string>): Promise<string> {
  const { contact } = params;
  if (!contact) return "Which contact should I find?";
  if (!(await ensureConnectorConsent("contacts"))) {
    return "I need contacts consent before I can look up a contact.";
  }

  const resolved = await findContact(contact);
  if (!resolved) return `I couldn't find ${contact} in your contacts.`;
  const phone = resolved.phoneNumber ? `Phone: ${resolved.phoneNumber}.` : "No phone number found.";
  const email = resolved.email ? ` Email: ${resolved.email}.` : "";
  return `${resolved.name}. ${phone}${email}`;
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
