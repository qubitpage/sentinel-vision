import { useCallback, useRef, useState } from "react";
import { analyzeFrame, AkashStreamCallbacks } from "../services/akash";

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
    async (frameBase64: string, userQuery?: string): Promise<string> => {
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
        },
        onComplete: (fullText) => {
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
        const result = await analyzeFrame(frameBase64, userQuery, callbacks, controller.signal);
        return result;
      } catch (e: any) {
        if (e.name !== "AbortError") {
          setState((s) => ({
            ...s,
            isAnalyzing: false,
            error: e.message,
          }));
        }
        const message = String(e?.message || "");
        if (/api key|akash|model api|401|403|404|429|500/i.test(message)) {
          return message || "The model API could not analyze the camera image right now.";
        }
        return "I could not analyze the camera image. Please hold the phone steady and try again.";
      }
    },
    []
  );

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    setState((s) => ({ ...s, isAnalyzing: false }));
  }, []);

  return {
    ...state,
    analyze,
    cancel,
  };
}
