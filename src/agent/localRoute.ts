import { AgentAction } from "./types";

export function fallbackRoute(text: string): AgentAction {
  const lower = text.toLowerCase();
  const speechLower = lower
    .replace(/\b(g\s*mail|gee\s*mail)\b/g, "gmail")
    .replace(/\b(e\s*male|e\s*mail|e-mail)\b/g, "email")
    .replace(/\b(reed|red|rid)\s+(this|that|text|sign|screen|something)\b/g, "read $2")
    .replace(/\b(chick|cheque|checkup)\s+(my\s+)?(email|mail|gmail|inbox)\b/g, "check $2$3");
  const cleaned = text.trim().replace(/\s+/g, " ");

  const parseRecipientMessage = (patterns: RegExp[]) => {
    for (const pattern of patterns) {
      const match = cleaned.match(pattern);
      if (match?.groups) {
        return {
          contact: (match.groups.contact || "").trim(),
          message: (match.groups.message || "").trim(),
        };
      }
    }
    return { contact: "", message: "" };
  };

  if (/\b(tap|click|press|scroll|swipe|type into|fill|select|accept|allow|read screen|read this screen|control (my )?phone|control android|control another app|use another app|operate another app|accessibility|screen control)\b/.test(speechLower)) {
    return { type: "system_control", params: { request: text }, confidence: 0.88 };
  }

  if (/guide|which way|walk|walking|move|room|get out|go out|outside|exit|door|obstacle|avoid|stairs|step|left|right|ahead|forward|back|cross|path|safe|unsafe|chair|table|wall|floor|hallway|corridor|turn/.test(speechLower)) {
    return { type: "navigate", params: {}, confidence: 0.9, spokenResponse: "I am checking the camera for a safe next step." };
  }

  if (/^(call|phone|ring|dial)\b/.test(speechLower)) {
    const contact = cleaned.replace(/^(call|phone|ring|dial)\s+/i, "").trim();
    return { type: "call", params: { contact }, confidence: contact ? 0.9 : 0.82 };
  }

  if (/\b(text|sms|message)\b/.test(speechLower)) {
    const parsed = parseRecipientMessage([
      /^(?:send\s+)?(?:a\s+)?(?:text|sms|message)\s+(?:to\s+)?(?<contact>.+?)\s+(?:saying|that|message|text)\s+(?<message>.+)$/i,
      /^(?:text|sms|message)\s+(?<contact>\S+(?:\s+\S+){0,2})\s+(?<message>.+)$/i,
    ]);
    return { type: "sms", params: parsed, confidence: parsed.contact ? 0.86 : 0.8 };
  }

  if (/whatsapp|whats app/.test(speechLower)) {
    const parsed = parseRecipientMessage([
      /^(?:send\s+)?(?:a\s+)?(?:whatsapp|whats app)\s+(?:to\s+)?(?<contact>.+?)\s+(?:saying|that|message|text)\s+(?<message>.+)$/i,
      /^(?:whatsapp|whats app)\s+(?<contact>\S+(?:\s+\S+){0,2})\s*(?<message>.*)$/i,
    ]);
    return { type: "whatsapp", params: parsed, confidence: parsed.contact ? 0.86 : 0.8 };
  }

  if (/(e\s*-?\s*mail|email|gmail|g mail|mail|inbox|messages from email|messages in email)/.test(speechLower)) {
    if (/reply|answer|respond/.test(speechLower)) {
      return { type: "email_send", params: { to: "", subject: "Re:", body: "" }, confidence: 0.82 };
    }
    if (/^(email|mail|send email|send mail|write email|compose email)$/.test(speechLower)) {
      return { type: "email_send", params: { to: "", subject: "", body: "" }, confidence: 0.82 };
    }
    if (/read|check|open|show|look|see|any new|what|last|latest|inbox|emails|mail/.test(speechLower)) {
      return { type: "email_read", params: { count: "5", filter: "latest" }, confidence: 0.92 };
    }
    const parsed = parseRecipientMessage([
      /^(?:send\s+)?(?:an\s+)?(?:email|mail)\s+(?:to\s+)?(?<contact>.+?)\s+(?:saying|that|message|body)\s+(?<message>.+)$/i,
      /^(?:email|mail)\s+(?<contact>\S+(?:\s+\S+){0,3})\s+(?<message>.+)$/i,
    ]);
    return { type: "email_send", params: { to: parsed.contact, subject: "Message", body: parsed.message }, confidence: parsed.contact ? 0.84 : 0.62 };
  }

  if (/\b(list|show|read)\b.*\bcontacts\b|\bcontacts\b.*\b(list|show|read)\b/.test(speechLower)) {
    return { type: "contacts_list", params: {}, confidence: 0.88 };
  }

  if (/\b(find|lookup|search)\b.*\bcontact\b|\bcontact\b.*\b(find|lookup|search)\b/.test(speechLower)) {
    const contact = cleaned.replace(/\b(find|lookup|search|for|contact|contacts|in|my)\b/gi, "").trim();
    return { type: "contact_lookup", params: { contact }, confidence: contact ? 0.84 : 0.7 };
  }

  if (/time|what time|clock/.test(speechLower)) {
    return { type: "time", params: {}, confidence: 0.9 };
  }

  if (/battery|charge|power/.test(speechLower)) {
    return { type: "battery", params: {}, confidence: 0.9 };
  }

  if (/open|launch|start/.test(speechLower)) {
    const app = lower.replace(/open|launch|start/g, "").trim();
    return { type: "open_app", params: { app }, confidence: app ? 0.82 : 0.6 };
  }

  if (/describe|what do you see|look around|what's around|look at this|what is this/.test(speechLower)) {
    return { type: "describe", params: {}, confidence: 0.8 };
  }

  if (/read|sign|text|what does it say|read this|read something|read that/.test(speechLower)) {
    return { type: "read_text", params: {}, confidence: 0.84 };
  }

  if (/volume|louder|quieter|mute/.test(speechLower)) {
    const direction = /louder|up/.test(lower) ? "up" : /mute/.test(lower) ? "mute" : "down";
    return { type: "volume", params: { direction }, confidence: 0.8 };
  }

  if (/directions|navigate to|take me to|how do i get to|go to/.test(speechLower)) {
    const destination = lower.replace(/directions|navigate to|take me to|how do i get to|go to/g, "").trim();
    return { type: "directions", params: { destination }, confidence: 0.8 };
  }

  if (/plan.*(trip|route|journey)|accessible route|blind.*(route|trip)/.test(speechLower)) {
    const destination = lower.replace(/plan.*?(trip|route|journey)|accessible route|blind.*(route|trip)/g, "").replace(/to/g, "").trim();
    return { type: "trip_plan", params: { destination }, confidence: 0.7 };
  }

  if (/nearby|near me|closest|find.*(pharmacy|store|restaurant|bus|station|hospital|atm|bank|cafe)/.test(speechLower)) {
    const place = lower.replace(/nearby|near me|closest|find/g, "").trim();
    return { type: "find_nearby", params: { place }, confidence: 0.8 };
  }

  if (/uber|lyft|ride|taxi|cab/.test(speechLower)) {
    const destination = lower.replace(/uber|lyft|ride|taxi|cab|get|me|a|to/g, "").trim();
    return { type: "ride", params: { destination }, confidence: 0.8 };
  }

  return { type: "conversation", params: { topic: text }, confidence: 0.4 };
}
