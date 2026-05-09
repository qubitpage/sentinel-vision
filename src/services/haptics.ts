import * as Haptics from "expo-haptics";
import { Platform, Vibration } from "react-native";

export type AlertLevel = "info" | "warning" | "danger" | "emergency";
export type Direction = "left" | "center" | "right";

export function alertHaptic(level: AlertLevel, direction: Direction = "center") {
  switch (level) {
    case "info":
      // Light single tap
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      break;
    case "warning":
      // Medium double tap
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      setTimeout(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium), 100);
      break;
    case "danger":
      // Heavy triple tap rapid
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
      setTimeout(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy), 80);
      setTimeout(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy), 160);
      break;
    case "emergency":
      // Explicit SOS only: short confirmation pattern, not continuous vibration.
      if (Platform.OS === "android") {
        Vibration.vibrate([0, 160, 100, 160], false);
      } else {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      }
      break;
  }
}

export function confirmHaptic() {
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
}

export function tickHaptic() {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
}
