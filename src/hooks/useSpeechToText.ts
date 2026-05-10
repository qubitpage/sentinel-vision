import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
} from "expo-speech-recognition";
import { useCallback, useRef, useState } from "react";

type SpeechToTextOptions = {
  onSpeechStart?: (partialText: string) => void;
  onListeningEnd?: () => void;
  stopAfterFinal?: boolean;
  silenceMs?: number;
};

const CONTEXTUAL_STRINGS = [
  "Sentinel",
  "guide me",
  "look around",
  "read text",
  "read my last email",
  "read latest emails",
  "reply to that email",
  "call",
  "text",
  "SMS",
  "WhatsApp",
  "send email",
  "contacts",
  "spell contact",
  "first",
  "second",
  "third",
  "send it",
  "change message",
  "cancel",
  "yes",
  "no",
  "at gmail dot com",
  "at outlook dot com",
  "at yahoo dot com",
];

export function useSpeechToText(
  onResult: (text: string) => void,
  options: SpeechToTextOptions = {}
) {
  const [isListening, setIsListening] = useState(false);
  const [partialText, setPartialText] = useState("");
  const lastFinal = useRef({ key: "", at: 0 });
  const isListeningRef = useRef(false);
  const isStartingRef = useRef(false);
  const heardSpeechRef = useRef(false);
  const finalBufferRef = useRef("");
  const interimBufferRef = useRef("");
  const commitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearCommitTimer = useCallback(() => {
    if (commitTimerRef.current) {
      clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
    }
  }, []);

  const commitFinalBuffer = useCallback(() => {
    clearCommitTimer();
    const text = (finalBufferRef.current || interimBufferRef.current).replace(/\s+/g, " ").trim();
    finalBufferRef.current = "";
    interimBufferRef.current = "";
    setPartialText("");

    if (text.length < 2) return;

    const key = text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const now = Date.now();
    if (key === lastFinal.current.key && now - lastFinal.current.at < 3500) return;
    lastFinal.current = { key, at: now };

    if (options.stopAfterFinal !== false) {
      ExpoSpeechRecognitionModule.stop();
      isListeningRef.current = false;
      setIsListening(false);
    }

    onResult(text);
  }, [clearCommitTimer, onResult, options.stopAfterFinal]);

  const scheduleCommit = useCallback(() => {
    clearCommitTimer();
    commitTimerRef.current = setTimeout(commitFinalBuffer, options.silenceMs ?? 2400);
  }, [clearCommitTimer, commitFinalBuffer, options.silenceMs]);

  useSpeechRecognitionEvent("start", () => {
    isStartingRef.current = false;
    isListeningRef.current = true;
    heardSpeechRef.current = false;
    setIsListening(true);
  });

  useSpeechRecognitionEvent("end", () => {
    isStartingRef.current = false;
    isListeningRef.current = false;
    heardSpeechRef.current = false;
    if (finalBufferRef.current.trim() || interimBufferRef.current.trim()) {
      commitFinalBuffer();
      return;
    }
    clearCommitTimer();
    setIsListening(false);
    setPartialText("");
    options.onListeningEnd?.();
  });

  useSpeechRecognitionEvent("result", (event) => {
    const transcript = event.results[0]?.transcript || "";
    if (event.isFinal) {
      if (transcript.trim().length > 0) {
        interimBufferRef.current = "";
        finalBufferRef.current = `${finalBufferRef.current} ${transcript.trim()}`.trim();
        setPartialText(finalBufferRef.current);
        scheduleCommit();
      }
    } else {
      const preview = `${finalBufferRef.current} ${transcript}`.replace(/\s+/g, " ").trim();
      interimBufferRef.current = preview;
      setPartialText(preview);
      if (transcript.trim().length > 0 && !heardSpeechRef.current) {
        heardSpeechRef.current = true;
        options.onSpeechStart?.(transcript.trim());
      }
    }
  });

  useSpeechRecognitionEvent("error", (event) => {
    console.log("STT error:", event.error);
    isStartingRef.current = false;
    isListeningRef.current = false;
    clearCommitTimer();
    setIsListening(false);
    options.onListeningEnd?.();
  });

  const startListening = useCallback(async () => {
    if (isListeningRef.current || isStartingRef.current) return;
    isStartingRef.current = true;

    const result = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!result.granted) {
      console.log("Speech recognition permission denied");
      isStartingRef.current = false;
      return;
    }

    ExpoSpeechRecognitionModule.start({
      lang: "en-US",
      interimResults: true,
      continuous: true,
      contextualStrings: CONTEXTUAL_STRINGS,
      androidIntentOptions: {
        EXTRA_LANGUAGE_MODEL: "free_form",
        EXTRA_ENABLE_LANGUAGE_DETECTION: false,
        EXTRA_MASK_OFFENSIVE_WORDS: false,
      },
    });
  }, []);

  const stopListening = useCallback(() => {
    isStartingRef.current = false;
    isListeningRef.current = false;
    finalBufferRef.current = "";
    interimBufferRef.current = "";
    clearCommitTimer();
    setIsListening(false);
    ExpoSpeechRecognitionModule.stop();
  }, [clearCommitTimer]);

  return {
    isListening,
    partialText,
    startListening,
    stopListening,
  };
}
