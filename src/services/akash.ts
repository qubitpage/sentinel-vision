import { buildVisionPrompt } from "./navigationKnowledge";
import { getAppSettings } from "./appSettings";

function llmConfig() {
  const s = getAppSettings();
  return { url: s.apiUrl, key: s.apiKey, model: s.visionModel };
}

function timeoutSignal(parent: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (parent) {
    if (parent.aborted) controller.abort();
    parent.addEventListener("abort", () => controller.abort(), { once: true });
  }
  controller.signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
  return controller.signal;
}

const SYSTEM_PROMPT = `You are Sentinel, a real-time fluent English mobility guide for a blind person. You receive live camera frames from their phone.

RULES:
- Use proper, natural English. Sound like a calm human guide, not a robot.
- Be concise. One or two sentences.
- Start with dangers or obstacles first.
- Use body-centered directions: directly ahead, slightly left, right side, at your feet, chest height.
- Include safe distance estimates: one small step, two small steps, about one meter.
- For room-scale movement, use ONLY the camera frame. Do not use GPS or city context.
- NEVER say "I can see an image" or "In this photo". Speak as if you are their eyes.
- Priority order: 1) urgent danger 2) clear path 3) one next physical action 4) context.
- Do NOT use markdown formatting. Speak in plain natural language.

EXAMPLES:
- "Stop. Chair directly ahead, about one step away."
- "Clear path ahead. Turn slightly right, then take two small steps."
- "Doorway ahead, slightly left. Keep the wall on your right."
- "Stop. The curb is at your feet."`;

export interface AkashStreamCallbacks {
  onToken: (text: string) => void;
  onComplete: (fullText: string) => void;
  onError: (error: string) => void;
}

export async function analyzeFrame(
  imageBase64: string,
  userQuery?: string,
  callbacks?: AkashStreamCallbacks,
  signal?: AbortSignal
): Promise<string> {
  const text = await analyzeFrameNonStreaming(imageBase64, userQuery, signal);
  callbacks?.onComplete(text);
  return text;
}

export async function analyzeFrameStreaming(
  imageBase64: string,
  userQuery?: string,
  callbacks?: AkashStreamCallbacks,
  signal?: AbortSignal
): Promise<string> {
  const userContent: any[] = [
    {
      type: "image_url",
      image_url: { url: `data:image/jpeg;base64,${imageBase64}` },
    },
  ];

  const textPrompt = buildVisionPrompt(userQuery || "Guide me safely using what is visible ahead.");
  userContent.push({ type: "text", text: textPrompt });

  const cfg = llmConfig();
  if (!cfg.key.trim()) {
    const message = "Model API key is not configured. Open settings, add the key, and test the model API.";
    callbacks?.onError(message);
    throw new Error(message);
  }
  const payload = {
    model: cfg.model,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: userContent },
    ],
    max_tokens: 150,
    temperature: 0.3,
    stream: true,
    chat_template_kwargs: { enable_thinking: false },
  };

  const response = await fetch(cfg.url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${cfg.key}`,
    },
    body: JSON.stringify(payload),
    signal: timeoutSignal(signal, 15000),
  });

  if (!response.ok) {
    const errText = await response.text();
    callbacks?.onError(`API error ${response.status}: ${errText}`);
    throw new Error(`Akash API error: ${response.status}`);
  }

  const reader = response.body?.getReader?.();
  // React Native Android fetch may not expose a stream reader; fallback to non-streaming.
  if (!reader) {
    const fallbackText = await analyzeFrameNonStreaming(imageBase64, userQuery, signal);
    callbacks?.onComplete(fallbackText);
    return fallbackText;
  }

  const decoder = new TextDecoder();
  let fullText = "";
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    for (const line of lines) {
      if (line.startsWith("data: ") && line !== "data: [DONE]") {
        try {
          const json = JSON.parse(line.slice(6));
          const delta = json.choices?.[0]?.delta;
          if (delta?.content) {
            fullText += delta.content;
            callbacks?.onToken(delta.content);
          }
        } catch {
          // skip malformed chunks
        }
      }
    }
  }

  if (!fullText.trim()) {
    const fallbackText = await analyzeFrameNonStreaming(imageBase64, userQuery, signal);
    callbacks?.onComplete(fallbackText);
    return fallbackText;
  }

  callbacks?.onComplete(fullText);
  return fullText;
}

export async function analyzeFrameNonStreaming(
  imageBase64: string,
  userQuery?: string,
  signal?: AbortSignal
): Promise<string> {
  const userContent: any[] = [
    {
      type: "image_url",
      image_url: { url: `data:image/jpeg;base64,${imageBase64}` },
    },
  ];

  const textPrompt = buildVisionPrompt(userQuery || "Guide me safely using what is visible ahead.");
  userContent.push({ type: "text", text: textPrompt });

  const cfg = llmConfig();
  if (!cfg.key.trim()) {
    throw new Error("Model API key is not configured. Open settings, add the key, and test the model API.");
  }
  const payload = {
    model: cfg.model,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: userContent },
    ],
    max_tokens: 150,
    temperature: 0.3,
    chat_template_kwargs: { enable_thinking: false },
  };

  const response = await fetch(cfg.url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${cfg.key}`,
    },
    body: JSON.stringify(payload),
    signal: timeoutSignal(signal, 15000),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Akash API error ${response.status}: ${errText}`);
  }
  const data = await response.json();
  return data.choices[0].message.content || "";
}
