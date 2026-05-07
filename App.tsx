import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  Vibration,
} from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useVisionAnalysis } from "./src/hooks/useVisionAnalysis";
import { useSpeechToText } from "./src/hooks/useSpeechToText";
import * as tts from "./src/services/tts";
import { confirmHaptic, alertHaptic } from "./src/services/haptics";

type AppMode = "continuous" | "query" | "paused";

export default function App() {
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);
  const [mode, setMode] = useState<AppMode>("continuous");
  const lastFrameRef = useRef<string | null>(null);

  const { isAnalyzing, lastDescription, error, analyze, cancel } =
    useVisionAnalysis();

  // Voice input handler
  const handleVoiceResult = useCallback(
    (text: string) => {
      tts.stop();
      confirmHaptic();

      const lower = text.toLowerCase();
      if (lower.includes("stop") || lower.includes("pause")) {
        setMode("paused");
        tts.speak("Paused. Say resume to continue.");
        return;
      }
      if (lower.includes("resume") || lower.includes("continue")) {
        setMode("continuous");
        tts.speak("Resuming navigation.");
        return;
      }
      if (lower.includes("help") || lower.includes("emergency")) {
        alertHaptic("emergency");
        tts.speak("Emergency alert activated.", "high");
        return;
      }

      // Query AI with voice + current frame
      if (lastFrameRef.current) {
        analyze(lastFrameRef.current, text);
      } else {
        tts.speak("Camera not ready.");
      }
    },
    [analyze]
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
      tts.speak("Sentinel Vision active. Point your camera ahead.");
    }
    return () => stopListening();
  }, [permission?.granted]);

  // Continuous frame capture every 3 seconds
  useEffect(() => {
    if (mode !== "continuous" || !permission?.granted) return;

    const captureAndAnalyze = async () => {
      if (!cameraRef.current || isAnalyzing) return;
      try {
        const photo = await cameraRef.current.takePictureAsync({
          base64: true,
          quality: 0.4,
          skipProcessing: true,
        });
        if (photo?.base64) {
          lastFrameRef.current = photo.base64;
          if (mode === "continuous" && !isAnalyzing) {
            analyze(photo.base64);
          }
        }
      } catch (e) {
        console.log("Capture error:", e);
      }
    };

    const interval = setInterval(captureAndAnalyze, 3000);
    setTimeout(captureAndAnalyze, 1500);

    return () => clearInterval(interval);
  }, [mode, permission?.granted, isAnalyzing]);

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

  return (
    <View style={styles.container}>
      {/* Camera full screen */}
      <CameraView
        ref={cameraRef}
        style={StyleSheet.absoluteFill}
        facing="back"
        active={mode !== "paused"}
      />

      {/* Minimal overlay */}
      <View style={styles.overlay}>
        {/* Status */}
        <View style={styles.statusBar} accessible accessibilityLabel={`Mode: ${mode}. ${isAnalyzing ? "Analyzing" : "Ready"}`}>
          <Text style={styles.statusText}>
            {mode === "continuous" ? "🟢 LIVE" : mode === "paused" ? "⏸ PAUSED" : "🎤 QUERY"}
          </Text>
          {isAnalyzing && <Text style={styles.statusText}>⏳</Text>}
          {isListening && <Text style={styles.statusText}>🎙️</Text>}
        </View>

        {/* Last AI response */}
        {lastDescription ? (
          <View style={styles.descriptionBox} accessible accessibilityLabel={lastDescription}>
            <Text style={styles.descriptionText} numberOfLines={3}>
              {lastDescription}
            </Text>
          </View>
        ) : null}

        {/* Voice input display */}
        {partialText ? (
          <View style={styles.voiceBox}>
            <Text style={styles.voiceText}>"{partialText}"</Text>
          </View>
        ) : null}

        {/* Large touch-target buttons */}
        <View style={styles.controls}>
          <TouchableOpacity
            style={[styles.bigButton, mode === "paused" && styles.pausedButton]}
            onPress={() => {
              if (mode === "paused") {
                setMode("continuous");
                tts.speak("Resumed");
                confirmHaptic();
              } else {
                setMode("paused");
                cancel();
                tts.speak("Paused");
              }
            }}
            accessibilityLabel={mode === "paused" ? "Resume navigation" : "Pause navigation"}
            accessibilityRole="button"
          >
            <Text style={styles.bigButtonText}>
              {mode === "paused" ? "▶ RESUME" : "⏸ PAUSE"}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.bigButton, styles.describeButton]}
            onPress={() => {
              if (lastFrameRef.current) {
                tts.stop();
                analyze(lastFrameRef.current, "Describe everything you see in detail.");
              }
            }}
            accessibilityLabel="Describe scene in detail"
            accessibilityRole="button"
          >
            <Text style={styles.bigButtonText}>📷 DESCRIBE</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.bigButton, styles.sosButton]}
            onPress={() => {
              alertHaptic("emergency");
              tts.speak("Emergency alert activated.", "high");
              Vibration.vibrate([0, 500, 200, 500], false);
            }}
            accessibilityLabel="Emergency alert"
            accessibilityRole="button"
          >
            <Text style={styles.bigButtonText}>🆘 SOS</Text>
          </TouchableOpacity>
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
    paddingBottom: 40,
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
  descriptionBox: {
    backgroundColor: "rgba(0,0,0,0.8)",
    borderRadius: 12,
    padding: 16,
    marginHorizontal: 8,
  },
  descriptionText: {
    color: "#fff",
    fontSize: 22,
    fontWeight: "600",
    lineHeight: 30,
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
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
  },
  bigButton: {
    flex: 1,
    backgroundColor: "rgba(50,50,50,0.9)",
    borderRadius: 16,
    paddingVertical: 20,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 70,
    minWidth: 70,
    borderWidth: 2,
    borderColor: "#444",
  },
  pausedButton: {
    backgroundColor: "rgba(0,150,0,0.9)",
    borderColor: "#0f0",
  },
  describeButton: {
    backgroundColor: "rgba(0,80,160,0.9)",
    borderColor: "#08f",
  },
  sosButton: {
    backgroundColor: "rgba(200,0,0,0.9)",
    borderColor: "#f00",
  },
  bigButtonText: {
    color: "#fff",
    fontSize: 14,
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
