import * as Speech from "expo-speech";

type SpeechPriority = "high" | "normal";
type SpeechItem = {
  text: string;
  rate?: number;
  onDone?: () => void;
};

const DEFAULT_RATE = 0.84;

let isSpeaking = false;
let speechQueue: SpeechItem[] = [];
let preferredVoice: string | undefined;
let speechGeneration = 0;

async function getPreferredVoice(): Promise<string | undefined> {
  if (preferredVoice !== undefined) return preferredVoice;
  try {
    const voices = await Speech.getAvailableVoicesAsync();
    const english = voices.filter((voice: any) => String(voice.language || "").toLowerCase().startsWith("en"));
    const highQuality = english.find((voice: any) => /google|enhanced|natural|neural|premium/i.test(String(voice.name || voice.identifier || "")));
    preferredVoice = (highQuality || english[0] || voices[0])?.identifier;
  } catch {
    preferredVoice = undefined;
  }
  return preferredVoice;
}

export function speak(
  text: string,
  priority: SpeechPriority = "normal",
  options: { rate?: number; onDone?: () => void } = {}
) {
  const cleanText = text.replace(/\s+/g, " ").trim();
  if (!cleanText) return;

  const item: SpeechItem = {
    text: cleanText,
    rate: options.rate,
    onDone: options.onDone,
  };

  if (priority === "high") {
    // Interrupt current speech for urgent alerts
    stop();
    speechQueue = [item];
  } else {
    // Keep only the newest normal response so old answers do not pile up.
    speechQueue = [item];
  }
  processQueue();
}

export function speakStreaming(partialText: string) {
  // Split on sentence boundaries and queue complete sentences
  const sentences = partialText.match(/[^.!?]+[.!?]+/g);
  if (sentences) {
    for (const sentence of sentences) {
      const trimmed = sentence.trim();
      if (trimmed.length > 2) {
        speechQueue.push({ text: trimmed });
      }
    }
    processQueue();
  }
}

export function stop() {
  speechGeneration += 1;
  Speech.stop();
  isSpeaking = false;
  speechQueue = [];
}

export function isBusy(): boolean {
  return isSpeaking || speechQueue.length > 0;
}

function processQueue() {
  if (isSpeaking || speechQueue.length === 0) return;

  const item = speechQueue.shift()!;
  const generation = speechGeneration;
  isSpeaking = true;

  getPreferredVoice().then((voice) => {
    if (generation !== speechGeneration) {
      isSpeaking = false;
      return;
    }

    const finish = (resumeListening: boolean) => {
      if (generation !== speechGeneration) return;
      isSpeaking = false;
      if (resumeListening) item.onDone?.();
      processQueue();
    };

    Speech.speak(item.text, {
      language: "en-US",
      voice,
      rate: item.rate ?? DEFAULT_RATE,
      pitch: 1.0,
      onDone: () => {
        finish(true);
      },
      onError: () => {
        finish(true);
      },
      onStopped: () => {
        finish(false);
      },
    });
  });
}
