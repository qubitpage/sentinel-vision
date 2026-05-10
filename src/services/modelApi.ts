import { AppSettings } from "./appSettings";

export type ModelApiTestResult = {
  ok: boolean;
  message: string;
};

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function testModelApi(settings: AppSettings): Promise<ModelApiTestResult> {
  const apiUrl = settings.apiUrl.trim();
  const apiKey = settings.apiKey.trim();
  const model = settings.routerModel.trim() || settings.textModel.trim();

  if (!apiUrl) return { ok: false, message: "API URL is required." };
  if (!apiKey) return { ok: false, message: "API key is required before the agent can use the model." };
  if (!model) return { ok: false, message: "Router or text model name is required." };

  const response = await fetchWithTimeout(apiUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: "Return exactly: SENTINEL_READY" },
        { role: "user", content: "health check /no_think" },
      ],
      max_tokens: 12,
      temperature: 0,
      chat_template_kwargs: { enable_thinking: false },
    }),
  }, 12000);

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    return { ok: false, message: `Model API returned ${response.status}${text ? `: ${text.slice(0, 120)}` : "."}` };
  }

  const data = await response.json().catch(() => null);
  const content = String(data?.choices?.[0]?.message?.content || "").trim();
  return {
    ok: true,
    message: content ? `Model API connected: ${content.slice(0, 80)}` : "Model API connected.",
  };
}