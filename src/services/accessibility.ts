import { NativeModules, Platform } from "react-native";
import { parseAccessibilityRequest } from "./accessibilityCommands";

type NativeAccessibilityStatus = {
  enabled?: boolean;
  configured?: boolean;
  lastScreenText?: string;
};

type NativeAccessibilityResult = {
  ok?: boolean;
  action?: string;
  screenText?: string;
};

type SentinelAccessibilityNative = {
  openSettings: () => Promise<boolean>;
  getStatus: () => Promise<NativeAccessibilityStatus>;
  performAction: (action: string, argument: string) => Promise<NativeAccessibilityResult>;
};

const nativeModule = NativeModules.SentinelAccessibility as SentinelAccessibilityNative | undefined;

export async function getAccessibilityStatus(): Promise<NativeAccessibilityStatus> {
  if (Platform.OS !== "android" || !nativeModule) return { enabled: false, configured: false, lastScreenText: "" };
  try {
    return await nativeModule.getStatus();
  } catch {
    return { enabled: false, configured: false, lastScreenText: "" };
  }
}

export async function openAccessibilitySettings(): Promise<string> {
  if (Platform.OS !== "android" || !nativeModule) {
    return "Native Android Accessibility Service is only available in the Android APK build.";
  }
  await nativeModule.openSettings();
  return "I opened Android Accessibility settings. Enable Sentinel Vision Control, then return here and retry the command.";
}

export async function executeAccessibilityRequest(request: string): Promise<string> {
  if (Platform.OS !== "android" || !nativeModule) {
    return "Native Android Accessibility Service is only available in the Android APK build.";
  }

  const command = parseAccessibilityRequest(request);
  if (command.action === "open_settings") return await openAccessibilitySettings();

  const status = await getAccessibilityStatus();
  if (!status.enabled) {
    await nativeModule.openSettings();
    return "Sentinel Vision Control is not enabled yet. I opened Android Accessibility settings. Enable it there, then return and retry.";
  }

  if (command.action === "status") {
    return "Sentinel Vision Control is enabled. I can read the active screen, go back or home, scroll, tap visible text, and type into focused text fields.";
  }

  const result = await nativeModule.performAction(command.action, command.argument);
  if (command.action === "read_screen") {
    const text = (result.screenText || status.lastScreenText || "").trim();
    return text ? `Screen says: ${text}` : "I could not read useful text from this screen.";
  }

  if (result.ok) {
    if (command.action === "click_text") return `Tapped ${command.argument}.`;
    if (command.action === "type_text") return "Typed the text into the focused field.";
    if (command.action === "focus_text") return `Focused ${command.argument}.`;
    if (command.action === "scroll_forward") return "Scrolled forward.";
    if (command.action === "scroll_backward") return "Scrolled backward.";
    return `Done: ${result.action || command.action}.`;
  }

  if (command.action === "click_text") return `I could not find a visible control named ${command.argument}.`;
  if (command.action === "type_text") return "I could not find a focused editable text field.";
  if (command.action === "focus_text") return `I could not focus ${command.argument}.`;
  return `I could not complete ${result.action || command.action}.`;
}