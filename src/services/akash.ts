const AKASH_API_URL = "https://api.akashml.com/v1/chat/completions";
const AKASH_API_KEY = "akml-jMUUspexjNfNhIUvrawSZIkWvtxSadCe";
const MODEL = "Qwen/Qwen3.6-35B-A3B";

const SYSTEM_PROMPT = `You are a real-time navigation assistant for a blind person. You receive camera frames from their phone.

RULES:
- Be EXTREMELY concise. Max 2 sentences.
- Start with dangers/obstacles FIRST.
- Use clock-face directions: "at 2 o'clock", "directly ahead", "to your left"
- Include distance estimates: "about 3 meters ahead"
- Only mention CHANGES from previous description
- If nothing dangerous: "Clear path ahead" or stay silent
- NEVER say "I can see an image" or "In this photo". Speak as if you ARE their eyes.
- Use confidence: "I think..." for uncertain, state directly for certain
- Priority order: 1) Danger 2) Obstacles 3) Navigation 4) Context
- Do NOT use markdown formatting. Speak in plain natural language.

EXAMPLES:
- "Person approaching, 2 meters, your left."
- "Stairs going down, 4 steps, directly ahead."
- "Clear path. Door on right, 5 meters."
- "Stop. Traffic light is red."`;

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
  const userContent: any[] = [
    {
      type: "image_url",
      image_url: { url: `data:image/jpeg;base64,${imageBase64}` },
    },
  ];

  const textPrompt = userQuery || "Describe what's ahead for navigation. Be very brief.";
  userContent.push({ type: "text", text: `${textPrompt} /no_think` });

  const payload = {
    model: MODEL,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: userContent },
    ],
    max_tokens: 150,
    temperature: 0.3,
    stream: true,
    chat_template_kwargs: { enable_thinking: false },
  };

  const response = await fetch(AKASH_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${AKASH_API_KEY}`,
    },
    body: JSON.stringify(payload),
    signal,
  });

  if (!response.ok) {
    const errText = await response.text();
    callbacks?.onError(`API error ${response.status}: ${errText}`);
    throw new Error(`Akash API error: ${response.status}`);
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error("No response body");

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

  callbacks?.onComplete(fullText);
  return fullText;
}

export async function analyzeFrameNonStreaming(
  imageBase64: string,
  userQuery?: string
): Promise<string> {
  const userContent: any[] = [
    {
      type: "image_url",
      image_url: { url: `data:image/jpeg;base64,${imageBase64}` },
    },
  ];

  const textPrompt = userQuery || "Describe what's ahead for navigation. Be very brief.";
  userContent.push({ type: "text", text: `${textPrompt} /no_think` });

  const payload = {
    model: MODEL,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: userContent },
    ],
    max_tokens: 150,
    temperature: 0.3,
    chat_template_kwargs: { enable_thinking: false },
  };

  const response = await fetch(AKASH_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${AKASH_API_KEY}`,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) throw new Error(`Akash API error: ${response.status}`);
  const data = await response.json();
  return data.choices[0].message.content || "";
}
