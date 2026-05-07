import * as Speech from "expo-speech";

let isSpeaking = false;
let speechQueue: string[] = [];
let cancelled = false;

export function speak(text: string, priority: "high" | "normal" = "normal") {
  if (priority === "high") {
    // Interrupt current speech for urgent alerts
    stop();
    speechQueue = [text];
  } else {
    speechQueue.push(text);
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
        speechQueue.push(trimmed);
      }
    }
    processQueue();
  }
}

export function stop() {
  cancelled = true;
  Speech.stop();
  isSpeaking = false;
  speechQueue = [];
  cancelled = false;
}

export function isBusy(): boolean {
  return isSpeaking || speechQueue.length > 0;
}

function processQueue() {
  if (isSpeaking || speechQueue.length === 0 || cancelled) return;

  const text = speechQueue.shift()!;
  isSpeaking = true;

  Speech.speak(text, {
    language: "en-US",
    rate: 1.1, // Slightly faster for efficiency
    pitch: 1.0,
    onDone: () => {
      isSpeaking = false;
      processQueue();
    },
    onError: () => {
      isSpeaking = false;
      processQueue();
    },
    onStopped: () => {
      isSpeaking = false;
    },
  });
}
