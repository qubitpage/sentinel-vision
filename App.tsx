import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Linking,
} from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useVisionAnalysis } from "./src/hooks/useVisionAnalysis";
import { useSpeechToText } from "./src/hooks/useSpeechToText";
import { useAgent } from "./src/hooks/useAgent";
import * as tts from "./src/services/tts";
import { confirmHaptic, alertHaptic } from "./src/services/haptics";
import {
  ConnectorConsentMap,
  ConnectorKey,
  loadConnectorConsents,
  requestConnectorConsent,
} from "./src/services/connectorConsent";
import SetupWizard from "./src/screens/SetupWizard";
import {
  AppSettings,
  DEFAULT_SETTINGS,
  isSetupComplete,
  loadAppSettings,
  saveAppSettings,
} from "./src/services/appSettings";

type AppMode = "navigation" | "assistant" | "paused";
type HudMarker = { label: string; zone: "left" | "center" | "right" | "floor"; danger: boolean };
type ConnectorAction = { label: string; command: string; consent: ConnectorKey };

function parseHudMarkers(text: string): HudMarker[] {
  const lower = text.toLowerCase();
  const terms = [
    "door", "chair", "table", "stairs", "step", "curb", "wall", "person", "car", "cable", "glass", "floor", "path", "obstacle", "traffic", "sign"
  ];
  const markers: HudMarker[] = [];
  for (const term of terms) {
    if (!lower.includes(term)) continue;
    const danger = /stop|danger|careful|obstacle|stairs|step|curb|car|traffic|cable|glass/.test(lower) || ["stairs", "step", "curb", "car", "cable", "glass", "obstacle"].includes(term);
    const zone: HudMarker["zone"] = lower.includes("left") ? "left" : lower.includes("right") ? "right" : lower.includes("floor") || lower.includes("feet") ? "floor" : "center";
    markers.push({ label: term.toUpperCase(), zone, danger });
    if (markers.length >= 6) break;
  }
  return markers;
}

export default function App() {
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);
  const [mode, setMode] = useState<AppMode>("assistant");
  const lastFrameRef = useRef<string | null>(null);
  const lastFrameAtRef = useRef(0);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [setupComplete, setSetupComplete] = useState(false);
  const [showWizard, setShowWizard] = useState(false);
  const startListeningRef = useRef<(() => Promise<void>) | null>(null);
  const stopListeningRef = useRef<(() => void) | null>(null);
  const shouldResumeListeningRef = useRef(false);
  const turnIdRef = useRef(0);
  const resumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speechLockRef = useRef(false);
  const spokenTextRef = useRef("");
  const [connectorConsents, setConnectorConsents] = useState<ConnectorConsentMap | null>(null);
  const [lastHeardText, setLastHeardText] = useState("");
  const [cameraReady, setCameraReady] = useState(false);


  const { isAnalyzing, lastDescription, error: visionError, analyze, cancel } =
    useVisionAnalysis();

  const { isProcessing, currentAction, lastAction, conversationHistory, error: agentError, processCommand } =
    useAgent();

  const [lastAgentResponse, setLastAgentResponse] = useState("");

  const stripAssistantEcho = useCallback((rawText: string) => {
    let text = rawText.replace(/\s+/g, " ").trim();
    const echoPatterns = [
      /\bsay guide me\b.*$/i,
      /\bsay look around\b.*$/i,
      /\bsay guide mode\b.*$/i,
      /\bsentinel is ready\b.*$/i,
      /\bi am listening\b.*$/i,
      /\bi use the camera only when you ask\b.*$/i,
      /\bask me to guide you\b.*$/i,
    ];
    for (const pattern of echoPatterns) {
      text = text.replace(pattern, "").trim();
    }
    return text;
  }, []);

  const normalizeForEcho = useCallback((value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim(), []);

  const isLikelyAssistantEcho = useCallback((value: string) => {
    const heard = normalizeForEcho(value);
    const spoken = normalizeForEcho(spokenTextRef.current);
    if (!heard || !spoken) return false;
    return spoken.includes(heard) || heard.includes(spoken.slice(0, Math.min(spoken.length, 80)));
  }, [normalizeForEcho]);

  const speakTurn = useCallback((text: string, priority: "high" | "normal" = "normal") => {
    if (resumeTimerRef.current) {
      clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
    speechLockRef.current = true;
    spokenTextRef.current = text;
    stopListeningRef.current?.();
    tts.speak(text, priority, {
      onDone: () => {
        speechLockRef.current = false;
        spokenTextRef.current = "";
        if (shouldResumeListeningRef.current) {
          resumeTimerRef.current = setTimeout(() => {
            startListeningRef.current?.();
          }, 850);
        }
      },
    });
  }, []);

  const runSpokenCommand = useCallback(async (text: string, frame?: string | null) => {
    const turnId = turnIdRef.current + 1;
    turnIdRef.current = turnId;
    tts.stop();
    stopListeningRef.current?.();

    const response = await processCommand(text, frame, (frame, query) => analyze(frame, query));
    if (response && turnId === turnIdRef.current) {
      setLastAgentResponse(response);
      speakTurn(response);
    }
  }, [analyze, processCommand, speakTurn]);

  const runConnectorAction = useCallback(async (item: ConnectorAction) => {
    const isConnected = Boolean(connectorConsents?.[item.consent]?.granted);
    if (!isConnected) {
      const allowed = await requestConnectorConsent(item.consent);
      setConnectorConsents(await loadConnectorConsents());
      if (!allowed) {
        speakTurn(`${item.label} is not connected.`);
        return;
      }
    }
    await runSpokenCommand(item.command, null);
  }, [connectorConsents, runSpokenCommand, speakTurn]);

  const handleWizardComplete = useCallback(
    async (newSettings: AppSettings, newConsents: ConnectorConsentMap) => {
      setSettings(newSettings);
      setConnectorConsents(newConsents);
      setSetupComplete(true);
      setShowWizard(false);
      confirmHaptic();
    },
    []
  );

  const captureFrame = useCallback(async (): Promise<string | null> => {
    if (!cameraRef.current || !permission?.granted || mode === "paused" || !cameraReady) return null;
    try {
      const photo = await cameraRef.current.takePictureAsync({
        base64: true,
        quality: 0.45,
        skipProcessing: true,
      });
      if (photo?.base64) {
        lastFrameRef.current = photo.base64;
        lastFrameAtRef.current = Date.now();
        return photo.base64;
      }
    } catch (e) {
      console.log("Capture error:", e);
    }
    return null;
  }, [cameraReady, mode, permission?.granted]);

  const isCameraCommand = useCallback((text: string) => {
    return /guide|which way|next|continue|walk|move|room|get out|go out|outside|exit|door|obstacle|avoid|stairs|step|left|right|ahead|forward|back|cross|path|safe|unsafe|chair|table|wall|floor|hallway|corridor|turn|look|describe|read|sign|text|find|where is|what do you see|around/i.test(text);
  }, []);

  // Voice input handler - routes between navigation and agent
  const handleVoiceResult = useCallback(
    async (text: string) => {
      const turnId = turnIdRef.current + 1;
      turnIdRef.current = turnId;
      tts.stop();
      stopListeningRef.current?.();

      const cleanedText = stripAssistantEcho(text);
      setLastHeardText(cleanedText || text);
      if (isLikelyAssistantEcho(cleanedText)) {
        if (shouldResumeListeningRef.current) {
          resumeTimerRef.current = setTimeout(() => startListeningRef.current?.(), 450);
        }
        return;
      }
      if (!cleanedText) {
        if (shouldResumeListeningRef.current) {
          resumeTimerRef.current = setTimeout(() => startListeningRef.current?.(), 450);
        }
        return;
      }

      const lower = cleanedText.toLowerCase();

      // Global commands (work in any mode)
      if (lower.includes("stop") || lower.includes("pause")) {
        setMode("paused");
        cancel();
        speakTurn("Paused. Say resume to continue.");
        return;
      }
      if (mode === "paused" && (lower.includes("resume") || lower.includes("continue"))) {
        setMode("assistant");
        speakTurn("Resumed. Ask me to guide you, look around, read text, or switch modes.");
        return;
      }
      if (mode === "paused") {
        speakTurn("Paused. Say resume to continue, or press resume on the screen.");
        return;
      }
      if (lower.includes("help") && !lower.includes("emergency") && !lower.includes("s.o.s") && !lower.includes("sos")) {
        speakTurn("You can say: guide me, look around, read text, assistant mode, guide mode, pause, or stop.");
        return;
      }
      if (lower.includes("emergency alert") || lower.includes("s.o.s") || lower.includes("sos")) {
        alertHaptic("emergency");
        speakTurn("Emergency alert requested. I only activate SOS when you explicitly ask for it.", "high");
        return;
      }
      // Switch modes
      if (lower.includes("navigation mode") || lower.includes("walk mode") || lower.includes("guide mode")) {
        setMode("navigation");
        speakTurn("Guide mode. Ask guide me, next step, or look around when you want one camera check.");
        return;
      }
      if (lower.includes("assistant mode") || lower.includes("agent mode") || lower.includes("hey sentinel")) {
        setMode("assistant");
        speakTurn("Assistant mode. We can talk. I use the camera only when you ask.");
        return;
      }

      const shouldUseCamera = isCameraCommand(cleanedText);
      const frame = shouldUseCamera ? await captureFrame() : lastFrameRef.current;
      if (shouldUseCamera && !frame) {
        speakTurn("I cannot see yet. Point the phone forward, keep it steady, then say guide me again.");
        return;
      }

      if (shouldUseCamera) {
        confirmHaptic();
      }

      // Process through agent (handles both navigation and assistant tasks)
      const response = await processCommand(
        cleanedText,
        frame,
        (frame, query) => analyze(frame, query)
      );

      if (response && turnId === turnIdRef.current) {
        setLastAgentResponse(response);
        speakTurn(response);
      }
    },
    [analyze, cancel, captureFrame, isCameraCommand, mode, processCommand, speakTurn, stripAssistantEcho]
  );

  const { isListening, partialText, startListening, stopListening } =
    useSpeechToText(handleVoiceResult, {
      silenceMs: 1100,
      onSpeechStart: (heardText) => {
        setLastHeardText("");
        if (!isLikelyAssistantEcho(heardText)) {
          speechLockRef.current = false;
          spokenTextRef.current = "";
          tts.stop();
        }
      },
      onListeningEnd: () => {
        if (shouldResumeListeningRef.current && !speechLockRef.current && !tts.isBusy()) {
          if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current);
          resumeTimerRef.current = setTimeout(() => startListeningRef.current?.(), 900);
        }
      },
    });

  useEffect(() => {
    startListeningRef.current = startListening;
    stopListeningRef.current = stopListening;
  }, [startListening, stopListening]);

  useEffect(() => {
    (async () => {
      const loaded = await loadAppSettings();
      setSettings(loaded);
      const consents = await loadConnectorConsents();
      setConnectorConsents(consents);
      const complete = isSetupComplete(loaded);
      setSetupComplete(complete);
      setShowWizard(!complete);
      if (loaded.lastMode === "navigation" || loaded.lastMode === "assistant") {
        setMode(loaded.lastMode);
      }
      setSettingsLoaded(true);
    })();
  }, []);

  useEffect(() => {
    if (!settingsLoaded || !setupComplete) return;
    if (mode === "paused") return;
    saveAppSettings({ lastMode: mode }).then(setSettings).catch(() => {});
  }, [mode, setupComplete, settingsLoaded]);

  useEffect(() => {
    shouldResumeListeningRef.current = setupComplete && Boolean(permission?.granted);
  }, [setupComplete, permission?.granted]);

  useEffect(() => {
    return () => {
      if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current);
    };
  }, []);

  const displayText = lastAgentResponse || lastDescription;
  const hudMarkers = parseHudMarkers(displayText || partialText || "");

  const greetedRef = useRef(false);
  // Start listening + welcome message
  useEffect(() => {
    if (setupComplete && permission?.granted && !greetedRef.current) {
      greetedRef.current = true;
      const greet = mode === "navigation"
        ? "Guide mode ready. Say guide me, next step, or look around."
        : "Assistant mode ready. Ask me anything, or say guide mode to switch.";
      speakTurn(greet);
    }
    return () => stopListening();
  }, [setupComplete, permission?.granted, mode, speakTurn, stopListening]);

  if (!settingsLoaded) {
    return (
      <View style={styles.container} accessible accessibilityLabel="Loading Sentinel Vision">
        <Text style={styles.text}>Loading...</Text>
      </View>
    );
  }

  if (!setupComplete || showWizard) {
    return (
      <SetupWizard
        onComplete={handleWizardComplete}
        onCancel={setupComplete ? () => setShowWizard(false) : undefined}
        initialSettings={settings}
        initialConsents={connectorConsents}
      />
    );
  }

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

  const error = visionError || agentError;

  return (
    <View style={styles.container}>
      {/* Camera full screen */}
      <CameraView
        ref={cameraRef}
        style={StyleSheet.absoluteFill}
        facing="back"
        active={mode !== "paused"}
        onCameraReady={() => setCameraReady(true)}
      />

      <View pointerEvents="none" style={styles.hudLayer}>
        <View style={styles.scanLine} />
        <View style={styles.reticleOuter}>
          <View style={styles.reticleInner} />
        </View>
        <View style={styles.perspectiveGrid}>
          {[0, 1, 2, 3, 4].map((i) => <View key={`h-${i}`} style={[styles.gridHorizontal, { bottom: 20 + i * 34, opacity: 0.25 + i * 0.1 }]} />)}
          {[0, 1, 2, 3].map((i) => <View key={`v-${i}`} style={[styles.gridVertical, { left: `${20 + i * 20}%` }]} />)}
        </View>
        <View style={styles.hudTopLeft}>
          <Text style={styles.hudLabel}>VISION RAG</Text>
          <Text style={styles.hudValue}>{mode.toUpperCase()} | {isAnalyzing || isProcessing ? "ANALYZING" : "READY"}</Text>
          <Text style={styles.hudValue}>{isListening ? "VOICE ONLINE" : "VOICE STANDBY"}</Text>
        </View>
        <View style={styles.hudTopRight}>
          <Text style={styles.hudLabel}>CONNECTORS</Text>
          <Text style={styles.hudValue}>CAM {permission?.granted ? "OK" : "LTD"}</Text>
          <Text style={styles.hudValue}>MIC {isListening || speechLockRef.current ? "OK" : "OK"}</Text>
          <Text style={styles.hudValue}>CONTACTS {connectorConsents?.contacts?.granted ? "OK" : "LTD"}</Text>
        </View>
        <View style={styles.markerLayer}>
          {hudMarkers.map((marker, index) => (
            <View
              key={`${marker.label}-${index}`}
              style={[
                styles.hudMarker,
                marker.danger && styles.hudMarkerDanger,
                marker.zone === "left" && styles.markerLeft,
                marker.zone === "right" && styles.markerRight,
                marker.zone === "floor" && styles.markerFloor,
                marker.zone === "center" && styles.markerCenter,
                { top: 150 + index * 34 },
              ]}
            >
              <Text style={styles.hudMarkerText}>{marker.danger ? "! " : "+ "}{marker.label}</Text>
            </View>
          ))}
        </View>
      </View>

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
          <TouchableOpacity
            onPress={() => setShowWizard(true)}
            accessibilityLabel="Open settings"
            accessibilityRole="button"
            style={styles.settingsBtn}
          >
            <Text style={styles.statusText}>⚙</Text>
          </TouchableOpacity>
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
        {partialText || lastHeardText ? (
          <View style={styles.voiceBox}>
            <Text style={styles.voiceText}>"{partialText || lastHeardText}"</Text>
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
                  setMode("assistant");
                  speakTurn("Resumed in assistant mode.");
                  confirmHaptic();
                } else {
                  setMode("paused");
                  cancel();
                  speakTurn("Paused. Say resume to continue.");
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
                speakTurn(newMode === "assistant" ? "Assistant mode. Ask me anything." : "Guide mode. Say guide me or next step when you want a camera check.");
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
              onPress={async () => {
                const turnId = turnIdRef.current + 1;
                turnIdRef.current = turnId;
                tts.stop();
                stopListeningRef.current?.();
                const frame = await captureFrame();
                if (frame) {
                  const result = await analyze(frame, "Describe what is visible now in clear English. Keep it short and useful.");
                  if (result && turnId === turnIdRef.current) speakTurn(result);
                } else {
                  speakTurn("I cannot see yet. Keep the phone steady and try again.");
                }
              }}
              accessibilityLabel="Describe scene"
              accessibilityRole="button"
            >
              <Text style={styles.bigButtonText}>📷 LOOK</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.bigButton, styles.readButton]}
              onPress={async () => {
                const turnId = turnIdRef.current + 1;
                turnIdRef.current = turnId;
                tts.stop();
                stopListeningRef.current?.();
                const frame = await captureFrame();
                if (frame) {
                  const result = await analyze(frame, "Read all visible text. If no text is readable, say that clearly.");
                  if (result && turnId === turnIdRef.current) speakTurn(result);
                } else {
                  speakTurn("I cannot see text yet. Point the camera at the sign or label and try again.");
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
                speakTurn("SOS requested. This is the only button that triggers emergency feedback.", "high");
              }}
              accessibilityLabel="Emergency alert"
              accessibilityRole="button"
            >
              <Text style={styles.bigButtonText}>🆘 SOS</Text>
            </TouchableOpacity>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.connectorActions}
            accessibilityLabel="Phone connector actions"
          >
            {[
              { label: "CALL", command: "call", consent: "calls" as ConnectorKey },
              { label: "SMS", command: "text", consent: "sms" as ConnectorKey },
              { label: "WA", command: "open WhatsApp", consent: "whatsapp" as ConnectorKey },
              { label: "EMAIL", command: "send email", consent: "email" as ConnectorKey },
              { label: "MAPS", command: "open maps", consent: "maps" as ConnectorKey },
              { label: "CONTACTS", command: "list contacts", consent: "contacts" as ConnectorKey },
            ].map((item) => (
              <TouchableOpacity
                key={item.label}
                style={[
                  styles.connectorActionButton,
                  connectorConsents?.[item.consent]?.granted && styles.connectorConnected,
                ]}
                onPress={() => runConnectorAction(item)}
                accessibilityLabel={`Run ${item.label} connector`}
                accessibilityRole="button"
              >
                <Text style={styles.connectorActionText}>{item.label}</Text>
                <Text style={styles.connectorConsentText}>
                  {connectorConsents?.[item.consent]?.granted ? "ALLOWED" : "CONNECT"}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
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
  setupContainer: {
    flex: 1,
    backgroundColor: "#020617",
    justifyContent: "center",
    padding: 22,
  },
  setupTitle: {
    color: "#67e8f9",
    fontSize: 28,
    fontWeight: "800",
    textAlign: "center",
    marginBottom: 10,
  },
  setupSubtitle: {
    color: "#cbd5e1",
    fontSize: 16,
    lineHeight: 22,
    textAlign: "center",
    marginBottom: 18,
  },
  connectorGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    justifyContent: "center",
    marginBottom: 18,
  },
  connectorCard: {
    width: "47%",
    borderWidth: 1,
    borderColor: "#334155",
    backgroundColor: "rgba(15,23,42,0.95)",
    borderRadius: 8,
    padding: 12,
  },
  connectorOk: {
    borderColor: "#10b981",
    backgroundColor: "rgba(6,78,59,0.65)",
  },
  connectorLimited: {
    borderColor: "#f59e0b",
    backgroundColor: "rgba(120,53,15,0.55)",
  },
  connectorName: {
    color: "#e2e8f0",
    fontSize: 12,
    fontWeight: "700",
  },
  connectorStatus: {
    color: "#67e8f9",
    fontSize: 15,
    fontWeight: "900",
    marginTop: 4,
  },
  startButton: {
    backgroundColor: "#0891b2",
    borderRadius: 10,
    paddingVertical: 18,
    alignItems: "center",
    marginTop: 4,
  },
  startButtonText: {
    color: "#fff",
    fontSize: 18,
    fontWeight: "900",
  },
  setupNote: {
    color: "#94a3b8",
    fontSize: 12,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 14,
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
  hudLayer: {
    ...StyleSheet.absoluteFillObject,
  },
  scanLine: {
    position: "absolute",
    left: 0,
    right: 0,
    top: "42%",
    height: 2,
    backgroundColor: "rgba(34,211,238,0.45)",
  },
  reticleOuter: {
    position: "absolute",
    top: "38%",
    left: "50%",
    width: 96,
    height: 96,
    marginLeft: -48,
    borderRadius: 48,
    borderWidth: 2,
    borderColor: "rgba(34,211,238,0.85)",
    alignItems: "center",
    justifyContent: "center",
  },
  reticleInner: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: "rgba(16,185,129,0.9)",
  },
  perspectiveGrid: {
    position: "absolute",
    left: 18,
    right: 18,
    bottom: 118,
    height: 190,
    borderBottomWidth: 2,
    borderColor: "rgba(34,211,238,0.45)",
    transform: [{ perspective: 260 }, { rotateX: "58deg" }],
  },
  gridHorizontal: {
    position: "absolute",
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: "rgba(34,211,238,0.7)",
  },
  gridVertical: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: "rgba(34,211,238,0.45)",
  },
  hudTopLeft: {
    position: "absolute",
    top: 110,
    left: 16,
    borderLeftWidth: 2,
    borderColor: "#22d3ee",
    paddingLeft: 8,
  },
  hudTopRight: {
    position: "absolute",
    top: 110,
    right: 16,
    alignItems: "flex-end",
    borderRightWidth: 2,
    borderColor: "#22d3ee",
    paddingRight: 8,
  },
  hudLabel: {
    color: "#67e8f9",
    fontSize: 11,
    fontWeight: "900",
  },
  hudValue: {
    color: "#e0f2fe",
    fontSize: 10,
    fontWeight: "700",
    marginTop: 2,
  },
  markerLayer: {
    ...StyleSheet.absoluteFillObject,
  },
  hudMarker: {
    position: "absolute",
    borderWidth: 1,
    borderColor: "rgba(16,185,129,0.95)",
    backgroundColor: "rgba(6,78,59,0.72)",
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 4,
  },
  hudMarkerDanger: {
    borderColor: "rgba(248,113,113,0.95)",
    backgroundColor: "rgba(127,29,29,0.76)",
  },
  hudMarkerText: {
    color: "#f8fafc",
    fontSize: 11,
    fontWeight: "900",
  },
  markerLeft: { left: 28 },
  markerRight: { right: 28 },
  markerCenter: { alignSelf: "center" },
  markerFloor: { alignSelf: "center", bottom: 190 },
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
  settingsBtn: {
    paddingHorizontal: 6,
    paddingVertical: 2,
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
  connectorActions: {
    gap: 8,
    paddingHorizontal: 2,
    paddingBottom: 2,
  },
  connectorActionButton: {
    minWidth: 86,
    minHeight: 52,
    borderRadius: 10,
    backgroundColor: "rgba(15,23,42,0.92)",
    borderWidth: 1,
    borderColor: "#22d3ee",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  connectorConnected: {
    borderColor: "#22c55e",
    backgroundColor: "rgba(20,83,45,0.88)",
  },
  connectorActionText: {
    color: "#e0f2fe",
    fontSize: 12,
    fontWeight: "900",
  },
  connectorConsentText: {
    color: "#bae6fd",
    fontSize: 9,
    fontWeight: "900",
    marginTop: 2,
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
