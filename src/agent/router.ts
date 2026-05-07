import { ActionType, AgentAction } from "./types";

const AKASH_API_URL = "https://api.akashml.com/v1/chat/completions";
const AKASH_API_KEY = "akml-jMUUspexjNfNhIUvrawSZIkWvtxSadCe";
const MODEL = "Qwen/Qwen3.6-35B-A3B";

const ROUTER_SYSTEM_PROMPT = `You are the voice AI assistant for a blind person's phone. You interpret their voice commands and decide what action to take.

Available actions (respond with ONLY a JSON object):
- navigate: Continue camera-based navigation (default when walking/moving)
- call: Make phone call. Params: {contact: "name or number"}
- sms: Send SMS. Params: {contact: "name", message: "text"}
- whatsapp: Send WhatsApp. Params: {contact: "name", message: "text"}
- email_read: Read latest emails. Params: {count: "3", filter: "unread/all/from:name"}
- email_send: Send email. Params: {to: "name or email", subject: "subject", body: "message"}
- describe: Detailed scene description. Params: {}
- read_text: Read text/signs visible to camera. Params: {}
- find_object: Find something specific. Params: {target: "what to find"}
- time: Current time/date. Params: {}
- battery: Battery level. Params: {}
- reminder: Set reminder. Params: {text: "reminder", time: "when"}
- open_app: Open an app. Params: {app: "app name"}
- volume: Change volume. Params: {direction: "up/down/mute"}
- directions: Walking directions to a place. Params: {destination: "place name or address"}
- trip_plan: Plan accessible trip (considers blind disability). Params: {destination: "where", preferences: "any special needs"}
- find_nearby: Find nearby places. Params: {place: "pharmacy/restaurant/bus stop/etc"}
- ride: Request Uber/Lyft ride. Params: {destination: "where to go"}
- conversation: General chat/question. Params: {topic: "what about"}

RULES:
- Respond with ONLY valid JSON: {"action": "type", "params": {...}, "confidence": 0.0-1.0, "response": "brief spoken response"}
- "response" is what you'll say to the user BEFORE executing (e.g., "Calling Mom" or "Reading your emails")
- If the user says something ambiguous during navigation, default to "navigate"
- For SMS/WhatsApp/email: if message content is unclear, ask in "response" and use action "conversation"
- Parse natural language: "call my mom" → call, "text John I'm running late" → sms, "read my emails" → email_read
- "what time is it" → time, "how's my battery" → battery, "open spotify" → open_app
- NEVER add explanation outside the JSON object`;

export async function routeCommand(
  voiceText: string,
  recentContext?: string
): Promise<AgentAction> {
  const userMessage = recentContext
    ? `Context: ${recentContext}\n\nUser said: "${voiceText}"`
    : `User said: "${voiceText}"`;

  const payload = {
    model: MODEL,
    messages: [
      { role: "system", content: ROUTER_SYSTEM_PROMPT },
      { role: "user", content: `${userMessage} /no_think` },
    ],
    max_tokens: 200,
    temperature: 0.1,
    chat_template_kwargs: { enable_thinking: false },
  };

  try {
    const response = await fetch(AKASH_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${AKASH_API_KEY}`,
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      return fallbackRoute(voiceText);
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content || "";

    // Parse JSON from response (handle possible markdown wrapping)
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return fallbackRoute(voiceText);

    const parsed = JSON.parse(jsonMatch[0]);
    return {
      type: parsed.action as ActionType,
      params: parsed.params || {},
      confidence: parsed.confidence || 0.5,
      spokenResponse: parsed.response,
    };
  } catch (e) {
    return fallbackRoute(voiceText);
  }
}

// Fast local fallback when API fails - keyword matching
function fallbackRoute(text: string): AgentAction {
  const lower = text.toLowerCase();

  if (/call|phone|ring|dial/.test(lower)) {
    const contact = lower.replace(/call|phone|ring|dial/g, "").trim();
    return { type: "call", params: { contact }, confidence: 0.7 };
  }
  if (/text|sms|message to/.test(lower)) {
    return { type: "sms", params: { contact: "", message: text }, confidence: 0.5 };
  }
  if (/whatsapp|whats app/.test(lower)) {
    return { type: "whatsapp", params: { contact: "", message: text }, confidence: 0.5 };
  }
  if (/email|mail|inbox/.test(lower)) {
    if (/read|check|any new|what/.test(lower)) {
      return { type: "email_read", params: { count: "5", filter: "unread" }, confidence: 0.7 };
    }
    return { type: "email_send", params: { to: "", subject: "", body: text }, confidence: 0.5 };
  }
  if (/time|what time|clock/.test(lower)) {
    return { type: "time", params: {}, confidence: 0.9 };
  }
  if (/battery|charge|power/.test(lower)) {
    return { type: "battery", params: {}, confidence: 0.9 };
  }
  if (/open|launch|start/.test(lower)) {
    const app = lower.replace(/open|launch|start/g, "").trim();
    return { type: "open_app", params: { app }, confidence: 0.7 };
  }
  if (/describe|what do you see|look around|what's around/.test(lower)) {
    return { type: "describe", params: {}, confidence: 0.8 };
  }
  if (/read|sign|text|what does it say/.test(lower)) {
    return { type: "read_text", params: {}, confidence: 0.7 };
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
