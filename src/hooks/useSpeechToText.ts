import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
} from "expo-speech-recognition";
import { useCallback, useRef, useState } from "react";

export function useSpeechToText(onResult: (text: string) => void) {
  const [isListening, setIsListening] = useState(false);
  const [partialText, setPartialText] = useState("");
  const silenceTimer = useRef<NodeJS.Timeout | null>(null);

  useSpeechRecognitionEvent("start", () => {
    setIsListening(true);
  });

  useSpeechRecognitionEvent("end", () => {
    setIsListening(false);
    setPartialText("");
  });

  useSpeechRecognitionEvent("result", (event) => {
    const transcript = event.results[0]?.transcript || "";
    if (event.isFinal) {
      setPartialText("");
      if (transcript.trim().length > 0) {
        onResult(transcript.trim());
      }
    } else {
      setPartialText(transcript);
    }
  });

  useSpeechRecognitionEvent("error", (event) => {
    console.log("STT error:", event.error);
    setIsListening(false);
  });

  const startListening = useCallback(async () => {
    const result = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!result.granted) {
      console.log("Speech recognition permission denied");
      return;
    }

    ExpoSpeechRecognitionModule.start({
      lang: "en-US",
      interimResults: true,
      continuous: true,
    });
  }, []);

  const stopListening = useCallback(() => {
    ExpoSpeechRecognitionModule.stop();
  }, []);

  return {
    isListening,
    partialText,
    startListening,
    stopListening,
  };
}
