import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  Vibration,
  ScrollView,
} from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useVisionAnalysis } from "./src/hooks/useVisionAnalysis";
import { useSpeechToText } from "./src/hooks/useSpeechToText";
import { useAgent } from "./src/hooks/useAgent";
import * as tts from "./src/services/tts";
import { confirmHaptic, alertHaptic } from "./src/services/haptics";

type AppMode = "navigation" | "assistant" | "paused";

export default function App() {
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);
  const [mode, setMode] = useState<AppMode>("navigation");
  const lastFrameRef = useRef<string | null>(null);

  const { isAnalyzing, lastDescription, error: visionError, analyze, cancel } =
    useVisionAnalysis();

  const { isProcessing, currentAction, lastAction, conversationHistory, error: agentError, processCommand } =
    useAgent();

  const [lastAgentResponse, setLastAgentResponse] = useState("");

  // Voice input handler - routes between navigation and agent
  const handleVoiceResult = useCallback(
    async (text: string) => {
      tts.stop();
      confirmHaptic();

      const lower = text.toLowerCase();

      // Global commands (work in any mode)
      if (lower.includes("stop") || lower.includes("pause")) {
        setMode("paused");
        cancel();
        tts.speak("Paused. Say resume to continue.");
        return;
      }
      if (lower.includes("resume") || lower.includes("continue")) {
        setMode("navigation");
        tts.speak("Resuming navigation mode.");
        return;
      }
      if (lower.includes("help") || lower.includes("emergency") || lower.includes("s.o.s")) {
        alertHaptic("emergency");
        Vibration.vibrate([0, 500, 200, 500, 200, 500], false);
        tts.speak("Emergency alert activated. Vibrating now.", "high");
        return;
      }
      // Switch modes
      if (lower.includes("navigation mode") || lower.includes("walk mode")) {
        setMode("navigation");
        tts.speak("Navigation mode. I'll describe your surroundings.");
        return;
      }
      if (lower.includes("assistant mode") || lower.includes("agent mode") || lower.includes("hey sentinel")) {
        setMode("assistant");
        tts.speak("Assistant mode. How can I help?");
        return;
      }

      // Process through agent (handles both navigation and assistant tasks)
      const response = await processCommand(
        text,
        lastFrameRef.current,
        (frame, query) => analyze(frame, query)
      );

      if (response) {
        setLastAgentResponse(response);
        tts.speak(response);
      }
    },
    [analyze, cancel, processCommand]
  );

  const { isListening, partialText, startListening, stopListening } =
    useSpeechToText(handleVoiceResult);

  // Request permissions on mount
  useEffect(() => {
    if (!permission?.granted) {
      requestPermission().then((result) => {
        if (!result.granted) {
          tts.speak("Camera permission required. Please enable in settings.");
        }
      });
    }
  }, [permission]);

  // Start listening + welcome message
  useEffect(() => {
    if (permission?.granted) {
      startListening();
      tts.speak(
        "Sentinel Vision active. I'm your AI assistant. " +
        "I can see for you, make calls, send messages, read emails, navigate, and more. " +
        "Just tell me what you need."
      );
    }
    return () => stopListening();
  }, [permission?.granted]);

  // Continuous frame capture (navigation mode = every 3s, assistant = every 8s for context)
  useEffect(() => {
    if (mode === "paused" || !permission?.granted) return;

    const interval = mode === "navigation" ? 3000 : 8000;

    const captureFrame = async () => {
      if (!cameraRef.current || isAnalyzing) return;
      try {
        const photo = await cameraRef.current.takePictureAsync({
          base64: true,
          quality: 0.4,
          skipProcessing: true,
        });
        if (photo?.base64) {
          lastFrameRef.current = photo.base64;
          // Only auto-analyze in navigation mode
          if (mode === "navigation" && !isAnalyzing && !isProcessing) {
            analyze(photo.base64);
          }
        }
      } catch (e) {
        console.log("Capture error:", e);
      }
    };

    const timer = setInterval(captureFrame, interval);
    setTimeout(captureFrame, 1500);

    return () => clearInterval(timer);
  }, [mode, permission?.granted, isAnalyzing, isProcessing]);

  // Permission screen
  if (!permission?.granted) {
    return (
      <View style={styles.container} accessible accessibilityLabel="Requesting camera permission">
        <Text style={styles.text}>Requesting camera permission...</Text>
        <TouchableOpacity
          style={styles.button}
          onPress={requestPermission}
          accessibilityLabel="Grant camera permission"
          accessibilityRole="button"
        >
          <Text style={styles.buttonText}>Grant Permission</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const displayText = lastAgentResponse || lastDescription;
  const error = visionError || agentError;

  return (
    <View style={styles.container}>
      {/* Camera full screen */}
      <CameraView
        ref={cameraRef}
        style={StyleSheet.absoluteFill}
        facing="back"
        active={mode !== "paused"}
      />

      {/* Overlay */}
      <View style={styles.overlay}>
        {/* Status bar */}
        <View style={styles.statusBar} accessible accessibilityLabel={`Mode: ${mode}. ${isProcessing ? "Processing" : isAnalyzing ? "Analyzing" : "Ready"}`}>
          <Text style={styles.statusText}>
            {mode === "navigation" ? "🟢 NAV" : mode === "assistant" ? "🤖 AI" : "⏸ PAUSED"}
          </Text>
          <Text style={styles.statusMini}>
            {currentAction ? `⚡${currentAction}` : ""}
          </Text>
          {(isAnalyzing || isProcessing) && <Text style={styles.statusText}>⏳</Text>}
          {isListening && <Text style={styles.statusText}>🎙️</Text>}
        </View>

        {/* AI response / navigation info */}
        {displayText ? (
          <View style={styles.descriptionBox} accessible accessibilityLabel={displayText}>
            <Text style={styles.descriptionText} numberOfLines={4}>
              {displayText}
            </Text>
          </View>
        ) : null}

        {/* Voice input display */}
        {partialText ? (
          <View style={styles.voiceBox}>
            <Text style={styles.voiceText}>"{partialText}"</Text>
          </View>
        ) : null}

        {/* Controls */}
        <View style={styles.controls}>
          {/* Row 1: Mode toggle + Describe */}
          <View style={styles.controlRow}>
            <TouchableOpacity
              style={[styles.bigButton, mode === "paused" && styles.pausedButton]}
              onPress={() => {
                if (mode === "paused") {
                  setMode("navigation");
                  tts.speak("Resumed");
                  confirmHaptic();
                } else {
                  setMode("paused");
                  cancel();
                  tts.speak("Paused");
                }
              }}
              accessibilityLabel={mode === "paused" ? "Resume" : "Pause"}
              accessibilityRole="button"
            >
              <Text style={styles.bigButtonText}>
                {mode === "paused" ? "▶ RESUME" : "⏸ PAUSE"}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.bigButton, styles.assistButton]}
              onPress={() => {
                const newMode = mode === "assistant" ? "navigation" : "assistant";
                setMode(newMode);
                tts.speak(newMode === "assistant" ? "Assistant mode. Ask me anything." : "Navigation mode.");
                confirmHaptic();
              }}
              accessibilityLabel={mode === "assistant" ? "Switch to navigation" : "Switch to assistant"}
              accessibilityRole="button"
            >
              <Text style={styles.bigButtonText}>
                {mode === "assistant" ? "👁 NAV" : "🤖 ASSIST"}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Row 2: Quick actions */}
          <View style={styles.controlRow}>
            <TouchableOpacity
              style={[styles.bigButton, styles.describeButton]}
              onPress={() => {
                if (lastFrameRef.current) {
                  tts.stop();
                  analyze(lastFrameRef.current, "Describe everything in detail.");
                  tts.speak("Looking...");
                }
              }}
              accessibilityLabel="Describe scene"
              accessibilityRole="button"
            >
              <Text style={styles.bigButtonText}>📷 LOOK</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.bigButton, styles.readButton]}
              onPress={() => {
                if (lastFrameRef.current) {
                  tts.stop();
                  analyze(lastFrameRef.current, "Read ALL text visible. Signs, labels, screens. Word for word.");
                  tts.speak("Reading...");
                }
              }}
              accessibilityLabel="Read text in view"
              accessibilityRole="button"
            >
              <Text style={styles.bigButtonText}>📖 READ</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.bigButton, styles.sosButton]}
              onPress={() => {
                alertHaptic("emergency");
                Vibration.vibrate([0, 500, 200, 500, 200, 500], false);
                tts.speak("Emergency alert activated.", "high");
              }}
              accessibilityLabel="Emergency alert"
              accessibilityRole="button"
            >
              <Text style={styles.bigButtonText}>🆘 SOS</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* Error display */}
      {error && (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#000",
    justifyContent: "center",
    alignItems: "center",
  },
  text: {
    color: "#fff",
    fontSize: 20,
    textAlign: "center",
    padding: 20,
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: "space-between",
    padding: 16,
    paddingTop: 60,
    paddingBottom: 30,
  },
  statusBar: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: "rgba(0,0,0,0.7)",
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  statusText: {
    color: "#fff",
    fontSize: 18,
    fontWeight: "bold",
  },
  statusMini: {
    color: "#aaa",
    fontSize: 12,
  },
  descriptionBox: {
    backgroundColor: "rgba(0,0,0,0.85)",
    borderRadius: 12,
    padding: 16,
    marginHorizontal: 8,
    maxHeight: 160,
  },
  descriptionText: {
    color: "#fff",
    fontSize: 20,
    fontWeight: "600",
    lineHeight: 28,
  },
  voiceBox: {
    backgroundColor: "rgba(0,100,200,0.8)",
    borderRadius: 8,
    padding: 12,
    marginHorizontal: 8,
  },
  voiceText: {
    color: "#fff",
    fontSize: 18,
    fontStyle: "italic",
  },
  controls: {
    gap: 10,
  },
  controlRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 10,
  },
  bigButton: {
    flex: 1,
    backgroundColor: "rgba(50,50,50,0.9)",
    borderRadius: 16,
    paddingVertical: 18,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 64,
    borderWidth: 2,
    borderColor: "#444",
  },
  pausedButton: {
    backgroundColor: "rgba(0,150,0,0.9)",
    borderColor: "#0f0",
  },
  assistButton: {
    backgroundColor: "rgba(80,0,160,0.9)",
    borderColor: "#a0f",
  },
  describeButton: {
    backgroundColor: "rgba(0,80,160,0.9)",
    borderColor: "#08f",
  },
  readButton: {
    backgroundColor: "rgba(0,120,80,0.9)",
    borderColor: "#0c8",
  },
  sosButton: {
    backgroundColor: "rgba(200,0,0,0.9)",
    borderColor: "#f00",
  },
  bigButtonText: {
    color: "#fff",
    fontSize: 13,
    fontWeight: "bold",
    textAlign: "center",
  },
  button: {
    backgroundColor: "#0066cc",
    paddingHorizontal: 30,
    paddingVertical: 15,
    borderRadius: 10,
    marginTop: 20,
  },
  buttonText: {
    color: "#fff",
    fontSize: 18,
    fontWeight: "bold",
  },
  errorBox: {
    position: "absolute",
    top: 100,
    left: 20,
    right: 20,
    backgroundColor: "rgba(200,0,0,0.9)",
    borderRadius: 8,
    padding: 12,
  },
  errorText: {
    color: "#fff",
    fontSize: 14,
  },
});
