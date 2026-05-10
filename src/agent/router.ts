import { ActionType, AgentAction } from "./types";
import { getAppSettings } from "../services/appSettings";
import { fallbackRoute as localFallbackRoute } from "./localRoute";

function llmConfig() {
  const s = getAppSettings();
  return { url: s.apiUrl, key: s.apiKey, model: s.routerModel };
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

const ROUTER_SYSTEM_PROMPT = `You are Sentinel's orchestrator agent for a blind person's Android phone. You interpret voice commands, choose tools, preserve contact names exactly, and route requests safely.

Available actions (respond with ONLY a JSON object):
- navigate: Continue camera-based navigation (default when walking/moving)
- call: Make phone call. Params: {contact: "name or number"}
- sms: Send SMS. Params: {contact: "name", message: "text"}
- whatsapp: Send WhatsApp. Params: {contact: "name", message: "text"}
- email_read: Read latest emails. Params: {count: "3", filter: "unread/all/from:name"}
- email_send: Send email. Params: {to: "name or email", subject: "subject", body: "message"}
- contacts_list: List contacts. Params: {}
- contact_lookup: Find a contact. Params: {contact: "name"}
- describe: Detailed scene description. Params: {}
- read_text: Read text/signs visible to camera. Params: {}
- find_object: Find something specific. Params: {target: "what to find"}
- time: Current time/date. Params: {}
- battery: Battery level. Params: {}
- reminder: Set reminder. Params: {text: "reminder", time: "when"}
- open_app: Open an app. Params: {app: "app name"}
- system_control: Full cross-app screen automation request. Params: {request: "what user wants controlled"}
- volume: Change volume. Params: {direction: "up/down/mute"}
- directions: Walking directions to a place. Params: {destination: "place name or address"}
- trip_plan: Plan accessible trip (considers blind disability). Params: {destination: "where", preferences: "any special needs"}
- find_nearby: Find nearby places. Params: {place: "pharmacy/restaurant/bus stop/etc"}
- ride: Request Uber/Lyft ride. Params: {destination: "where to go"}
- conversation: General chat/question. Params: {topic: "what about"}

RULES:
- Respond with ONLY valid JSON: {"action": "type", "params": {...}, "confidence": 0.0-1.0, "response": "brief spoken response"}
- "response" is what you'll say to the user BEFORE executing (e.g., "Calling Mom" or "Reading your emails")
- If the user asks to guide them, get out of a room, avoid obstacles, walk forward, find a door, move around inside/outside, or asks "which way", use "navigate". This means camera-first blind mobility, not GPS.
- If the user asks for a far destination like "navigate to the pharmacy", use "directions".
- For SMS/WhatsApp/email: preserve the exact contact words the user said; the app will fuzzy-match and confirm. If message content is unclear, leave message/body empty.
- For email inbox commands such as "read my last email", "what are my emails", or "check inbox", use email_read. Do not pretend inbox content is available.
- For Gmail or installed mail app requests, use email_read or email_send. The app opens the configured mail app and uses Accessibility to read visible content; do not request SMTP, IMAP, passwords, or account auth.
- For "reply to that email", "answer that email", or "respond to it", use email_send with empty to/body if the current thread is not known.
- Parse natural language: "call my mom" → call, "text John I'm running late" → sms, "read my emails" → email_read
- "what time is it" → time, "how's my battery" → battery, "open spotify" → open_app
- If the user asks you to tap, click, scroll, type into another app, read another app screen, accept dialogs, manage Android settings deeply, or fully control the phone UI, use "system_control". Do not pretend direct OS automation is available.
- Use recent context silently to resolve pronouns like "that email" or "her", but never output reasoning or chain-of-thought.
- NEVER add explanation outside the JSON object`;

export async function routeCommand(
  voiceText: string,
  recentContext?: string
): Promise<AgentAction> {
  const localAction = localFallbackRoute(voiceText);
  const userMessage = recentContext
    ? `Context: ${recentContext}\n\nUser said: "${voiceText}"`
    : `User said: "${voiceText}"`;

  const cfg = llmConfig();
  if (!cfg.key.trim()) {
    return localAction;
  }
  const payload = {
    model: cfg.model,
    messages: [
      { role: "system", content: ROUTER_SYSTEM_PROMPT },
      { role: "user", content: `${userMessage} /no_think` },
    ],
    max_tokens: 200,
    temperature: 0.1,
    chat_template_kwargs: { enable_thinking: false },
  };

  try {
    const response = await fetchWithTimeout(cfg.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.key}`,
      },
      body: JSON.stringify(payload),
    }, 7000);

    if (!response.ok) {
      return localFallbackRoute(voiceText);
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content || "";

    // Parse JSON from response (handle possible markdown wrapping)
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return localFallbackRoute(voiceText);

    const parsed = JSON.parse(jsonMatch[0]);
    const params = parsed.params || {};
    if (parsed.action === "email_send" && /^(email|mail|send email|send mail|write email|compose email)$/i.test(String(params.to || "").trim())) {
      params.to = "";
    }
    if (parsed.action === "call" && /^(call|phone|ring|dial)$/i.test(String(params.contact || "").trim())) {
      params.contact = "";
    }
    return {
      type: parsed.action as ActionType,
      params,
      confidence: parsed.confidence || 0.5,
      spokenResponse: parsed.response,
    };
  } catch (e) {
    return localFallbackRoute(voiceText);
  }
}

// Fast local fallback when API fails - keyword matching
function fallbackRoute(text: string): AgentAction {
  const lower = text.toLowerCase();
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

  if (/\b(tap|click|press|scroll|swipe|type into|fill|select|accept|allow|read screen|read this screen|control (my )?phone|control android|control another app|use another app|operate another app|accessibility|screen control)\b/.test(lower)) {
    return { type: "system_control", params: { request: text }, confidence: 0.88 };
  }

  if (/guide|which way|walk|walking|move|room|get out|go out|outside|exit|door|obstacle|avoid|stairs|step|left|right|ahead|forward|back|cross|path|safe|unsafe|chair|table|wall|floor|hallway|corridor|turn/.test(lower)) {
    return { type: "navigate", params: {}, confidence: 0.9, spokenResponse: "I am checking the camera for a safe next step." };
  }

  if (/^(call|phone|ring|dial)\b/.test(lower)) {
    const contact = cleaned.replace(/^(call|phone|ring|dial)\s+/i, "").trim();
    return { type: "call", params: { contact }, confidence: contact ? 0.9 : 0.82 };
  }
  if (/\b(text|sms|message)\b/.test(lower)) {
    const parsed = parseRecipientMessage([
      /^(?:send\s+)?(?:a\s+)?(?:text|sms|message)\s+(?:to\s+)?(?<contact>.+?)\s+(?:saying|that|message|text)\s+(?<message>.+)$/i,
      /^(?:text|sms|message)\s+(?<contact>\S+(?:\s+\S+){0,2})\s+(?<message>.+)$/i,
    ]);
    return { type: "sms", params: parsed, confidence: parsed.contact ? 0.86 : 0.8 };
  }
  if (/whatsapp|whats app/.test(lower)) {
    const parsed = parseRecipientMessage([
      /^(?:send\s+)?(?:a\s+)?(?:whatsapp|whats app)\s+(?:to\s+)?(?<contact>.+?)\s+(?:saying|that|message|text)\s+(?<message>.+)$/i,
      /^(?:whatsapp|whats app)\s+(?<contact>\S+(?:\s+\S+){0,2})\s*(?<message>.*)$/i,
    ]);
    return { type: "whatsapp", params: parsed, confidence: parsed.contact ? 0.86 : 0.8 };
  }
  if (/(e\s*-?\s*mail|email|gmail|g mail|mail|inbox|messages from email|messages in email)/.test(lower)) {
    if (/reply|answer|respond/.test(lower)) {
      return { type: "email_send", params: { to: "", subject: "Re:", body: "" }, confidence: 0.82 };
    }
    if (/^(email|mail|send email|send mail|write email|compose email)$/.test(lower)) {
      return { type: "email_send", params: { to: "", subject: "", body: "" }, confidence: 0.82 };
    }
    if (/read|check|open|show|look|see|any new|what|last|latest|inbox|emails|mail/.test(lower)) {
      return { type: "email_read", params: { count: "5", filter: "latest" }, confidence: 0.92 };
    }
    const parsed = parseRecipientMessage([
      /^(?:send\s+)?(?:an\s+)?(?:email|mail)\s+(?:to\s+)?(?<contact>.+?)\s+(?:saying|that|message|body)\s+(?<message>.+)$/i,
      /^(?:email|mail)\s+(?<contact>\S+(?:\s+\S+){0,3})\s+(?<message>.+)$/i,
    ]);
    return { type: "email_send", params: { to: parsed.contact, subject: "Message", body: parsed.message }, confidence: parsed.contact ? 0.84 : 0.62 };
  }
  if (/\b(list|show|read)\b.*\bcontacts\b|\bcontacts\b.*\b(list|show|read)\b/.test(lower)) {
    return { type: "contacts_list", params: {}, confidence: 0.88 };
  }
  if (/\b(find|lookup|search)\b.*\bcontact\b|\bcontact\b.*\b(find|lookup|search)\b/.test(lower)) {
    const contact = cleaned.replace(/\b(find|lookup|search|for|contact|contacts|in|my)\b/gi, "").trim();
    return { type: "contact_lookup", params: { contact }, confidence: contact ? 0.84 : 0.7 };
  }
  if (/time|what time|clock/.test(lower)) {
    return { type: "time", params: {}, confidence: 0.9 };
  }
  if (/battery|charge|power/.test(lower)) {
    return { type: "battery", params: {}, confidence: 0.9 };
  }
  if (/open|launch|start/.test(lower)) {
    const app = lower.replace(/open|launch|start/g, "").trim();
    return { type: "open_app", params: { app }, confidence: app ? 0.82 : 0.6 };
  }
  if (/describe|what do you see|look around|what's around|look at this|what is this/.test(lower)) {
    return { type: "describe", params: {}, confidence: 0.8 };
  }
  if (/read|sign|text|what does it say|read this|read something|read that/.test(lower)) {
    return { type: "read_text", params: {}, confidence: 0.84 };
  }
  if (/volume|louder|quieter|mute/.test(lower)) {
    const direction = /louder|up/.test(lower) ? "up" : /mute/.test(lower) ? "mute" : "down";
    return { type: "volume", params: { direction }, confidence: 0.8 };
  }
  if (/directions|navigate to|take me to|how do i get to|go to/.test(lower)) {
    const destination = lower.replace(/directions|navigate to|take me to|how do i get to|go to/g, "").trim();
    return { type: "directions", params: { destination }, confidence: 0.8 };
  }
  if (/plan.*(trip|route|journey)|accessible route|blind.*(route|trip)/.test(lower)) {
    const destination = lower.replace(/plan.*?(trip|route|journey)|accessible route|blind.*(route|trip)/g, "").replace(/to/g, "").trim();
    return { type: "trip_plan", params: { destination }, confidence: 0.7 };
  }
  if (/nearby|near me|closest|find.*(pharmacy|store|restaurant|bus|station|hospital|atm|bank|cafe)/.test(lower)) {
    const place = lower.replace(/nearby|near me|closest|find/g, "").trim();
    return { type: "find_nearby", params: { place }, confidence: 0.8 };
  }
  if (/uber|lyft|ride|taxi|cab/.test(lower)) {
    const destination = lower.replace(/uber|lyft|ride|taxi|cab|get|me|a|to/g, "").trim();
    return { type: "ride", params: { destination }, confidence: 0.8 };
  }

  // Default: treat as conversation or navigation context
  return { type: "conversation", params: { topic: text }, confidence: 0.4 };
}
