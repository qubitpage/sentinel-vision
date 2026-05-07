import { useCallback, useRef, useState } from "react";
import { analyzeFrame, AkashStreamCallbacks } from "../services/akash";
import * as tts from "../services/tts";
import { alertHaptic } from "../services/haptics";

interface NavigationState {
  isAnalyzing: boolean;
  lastDescription: string;
  lastAnalysisTime: number;
  error: string | null;
}

export function useVisionAnalysis() {
  const [state, setState] = useState<NavigationState>({
    isAnalyzing: false,
    lastDescription: "",
    lastAnalysisTime: 0,
    error: null,
  });
  const abortRef = useRef<AbortController | null>(null);
  const accumulatedText = useRef("");

  const analyze = useCallback(
    async (frameBase64: string, userQuery?: string) => {
      // Cancel previous request if still running
      if (abortRef.current) {
        abortRef.current.abort();
      }

      const controller = new AbortController();
      abortRef.current = controller;

      setState((s) => ({ ...s, isAnalyzing: true, error: null }));
      accumulatedText.current = "";

      const callbacks: AkashStreamCallbacks = {
        onToken: (token) => {
          accumulatedText.current += token;
          // Check for sentence completion to start TTS early
          const text = accumulatedText.current;
          const sentences = text.match(/[^.!?]+[.!?]+/g);
          if (sentences && sentences.length > 0) {
            const lastSentence = sentences[sentences.length - 1].trim();
            // Speak completed sentences progressively
            tts.speakStreaming(text);
            // Clear accumulated so we don't re-speak
            const lastIndex = text.lastIndexOf(lastSentence) + lastSentence.length;
            accumulatedText.current = text.slice(lastIndex);
          }
        },
        onComplete: (fullText) => {
          // Speak any remaining text that didn't end with punctuation
          const remaining = accumulatedText.current.trim();
          if (remaining.length > 2) {
            tts.speak(remaining);
          }

          // Check for danger keywords and haptic alert
          const lower = fullText.toLowerCase();
          if (
            lower.includes("stop") ||
            lower.includes("danger") ||
            lower.includes("emergency")
          ) {
            alertHaptic("emergency");
          } else if (
            lower.includes("careful") ||
            lower.includes("obstacle") ||
            lower.includes("stairs")
          ) {
            alertHaptic("warning");
          }

          setState((s) => ({
            ...s,
            isAnalyzing: false,
            lastDescription: fullText,
            lastAnalysisTime: Date.now(),
          }));
        },
        onError: (error) => {
          setState((s) => ({ ...s, isAnalyzing: false, error }));
        },
      };

      try {
        await analyzeFrame(frameBase64, userQuery, callbacks, controller.signal);
      } catch (e: any) {
        if (e.name !== "AbortError") {
          setState((s) => ({
            ...s,
            isAnalyzing: false,
            error: e.message,
          }));
        }
      }
    },
    []
  );

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    tts.stop();
    setState((s) => ({ ...s, isAnalyzing: false }));
  }, []);

  return {
    ...state,
    analyze,
    cancel,
  };
}
