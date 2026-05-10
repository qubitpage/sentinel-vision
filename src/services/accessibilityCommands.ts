export type AccessibilityCommand = {
  action:
    | "open_settings"
    | "status"
    | "read_screen"
    | "back"
    | "home"
    | "recents"
    | "notifications"
    | "quick_settings"
    | "scroll_forward"
    | "scroll_backward"
    | "click_text"
    | "focus_text"
    | "type_text";
  argument: string;
};

export function parseAccessibilityRequest(request: string): AccessibilityCommand {
  const text = (request || "").replace(/\s+/g, " ").trim();
  const lower = text.toLowerCase();

  if (/enable|turn on|accessibility settings|setup|connect/.test(lower)) {
    return { action: "open_settings", argument: "" };
  }
  if (/status|enabled|is it on|connected/.test(lower)) {
    return { action: "status", argument: "" };
  }
  if (/read (the )?(screen|page|app)|what(?:'s| is) on (the )?(screen|page)|read this screen/.test(lower)) {
    return { action: "read_screen", argument: "" };
  }
  if (/go back|back button|press back|previous screen/.test(lower)) {
    return { action: "back", argument: "" };
  }
  if (/go home|home screen|press home/.test(lower)) {
    return { action: "home", argument: "" };
  }
  if (/recent apps|recents|app switcher/.test(lower)) {
    return { action: "recents", argument: "" };
  }
  if (/notifications|notification shade/.test(lower)) {
    return { action: "notifications", argument: "" };
  }
  if (/quick settings|control center/.test(lower)) {
    return { action: "quick_settings", argument: "" };
  }
  if (/scroll (down|forward)|swipe up|next page/.test(lower)) {
    return { action: "scroll_forward", argument: "" };
  }
  if (/scroll (up|back|backward)|swipe down|previous page/.test(lower)) {
    return { action: "scroll_backward", argument: "" };
  }

  const typeQuoted = text.match(/(?:type|write|enter|fill)\s+["“](.+?)["”]/i);
  if (typeQuoted?.[1]) return { action: "type_text", argument: typeQuoted[1].trim() };

  const typePlain = text.match(/(?:type|write|enter|fill)\s+(?:text\s+)?(.+)$/i);
  if (typePlain?.[1] && !/into|field|box/.test(typePlain[1].toLowerCase())) {
    return { action: "type_text", argument: typePlain[1].trim() };
  }

  const clickQuoted = text.match(/(?:tap|click|press|select|allow|accept|choose)\s+["“](.+?)["”]/i);
  if (clickQuoted?.[1]) return { action: "click_text", argument: clickQuoted[1].trim() };

  const clickPlain = text.match(/(?:tap|click|press|select|allow|accept|choose)\s+(?:button\s+)?(?:on\s+)?(.+)$/i);
  if (clickPlain?.[1]) return { action: "click_text", argument: cleanupTarget(clickPlain[1]) };

  const focusPlain = text.match(/(?:focus|go to)\s+(?:the\s+)?(.+?)(?:\s+field|\s+box|\s+input)?$/i);
  if (focusPlain?.[1]) return { action: "focus_text", argument: cleanupTarget(focusPlain[1]) };

  return { action: "read_screen", argument: "" };
}

function cleanupTarget(value: string): string {
  return value
    .replace(/\b(button|field|box|input|on screen|in app|in another app|please)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}