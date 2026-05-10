import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Linking,
} from "react-native";
import * as Contacts from "expo-contacts";
import * as Location from "expo-location";
import { useCameraPermissions } from "expo-camera";
import { ExpoSpeechRecognitionModule } from "expo-speech-recognition";
import {
  AppSettings,
  DEFAULT_SETTINGS,
  loadAppSettings,
  saveAppSettings,
  markSetupComplete,
} from "../services/appSettings";
import {
  CONNECTOR_DETAILS,
  ConnectorConsentMap,
  ConnectorKey,
  loadConnectorConsents,
  saveConnectorConsent,
} from "../services/connectorConsent";
import { getAccessibilityStatus, openAccessibilitySettings } from "../services/accessibility";
import { EMAIL_PROVIDER_PRESETS, testEmailConnector } from "../services/emailConnector";
import { testModelApi } from "../services/modelApi";

type StepStatus = "pending" | "ok" | "limited" | "skipped";

type Step =
  | "welcome"
  | "api"
  | "camera"
  | "mic"
  | "contacts"
  | "calls"
  | "sms"
  | "whatsapp"
  | "email"
  | "maps"
  | "system"
  | "review";

const STEP_ORDER: Step[] = [
  "welcome",
  "api",
  "camera",
  "mic",
  "contacts",
  "calls",
  "sms",
  "whatsapp",
  "email",
  "maps",
  "system",
  "review",
];

const CONNECTOR_STEPS: Record<string, ConnectorKey> = {
  contacts: "contacts",
  calls: "calls",
  sms: "sms",
  whatsapp: "whatsapp",
  email: "email",
  maps: "maps",
  system: "system",
};

type Props = {
  onComplete: (settings: AppSettings, consents: ConnectorConsentMap) => void;
  initialSettings?: AppSettings;
  initialConsents?: ConnectorConsentMap | null;
};

export default function SetupWizard({ onComplete, initialSettings, initialConsents }: Props) {
  const [stepIndex, setStepIndex] = useState(0);
  const step = STEP_ORDER[stepIndex];
  const [settings, setSettings] = useState<AppSettings>(initialSettings || DEFAULT_SETTINGS);
  const [consents, setConsents] = useState<ConnectorConsentMap | null>(initialConsents || null);
  const [statuses, setStatuses] = useState<Record<string, StepStatus>>({});
  const [busy, setBusy] = useState(false);
  const [apiTestMessage, setApiTestMessage] = useState("");
  const [emailTestMessage, setEmailTestMessage] = useState("");
  const [permission, requestCameraPermission] = useCameraPermissions();
  const loadedRef = useRef(false);

  useEffect(() => {
    if (loadedRef.current) return;
    loadedRef.current = true;
    (async () => {
      const s = await loadAppSettings();
      setSettings(s);
      const c = await loadConnectorConsents();
      setConsents(c);
      const next: Record<string, StepStatus> = {};
      for (const [stepKey, consentKey] of Object.entries(CONNECTOR_STEPS)) {
        if (c[consentKey]?.granted) next[stepKey] = "ok";
      }
      setStatuses(next);
    })();
  }, []);

  const setStatus = useCallback((key: string, value: StepStatus) => {
    setStatuses((prev) => ({ ...prev, [key]: value }));
  }, []);

  const next = useCallback(() => {
    setStepIndex((i) => Math.min(i + 1, STEP_ORDER.length - 1));
  }, []);
  const back = useCallback(() => {
    setStepIndex((i) => Math.max(i - 1, 0));
  }, []);

  const grantConnector = useCallback(async (key: ConnectorKey, status: StepStatus) => {
    const updated = await saveConnectorConsent(key, status === "ok" || status === "limited");
    setConsents(updated);
  }, []);

  const handleApiNext = useCallback(async () => {
    setBusy(true);
    await saveAppSettings({
      apiKey: settings.apiKey.trim(),
      apiUrl: settings.apiUrl.trim() || DEFAULT_SETTINGS.apiUrl,
      visionModel: settings.visionModel.trim() || DEFAULT_SETTINGS.visionModel,
      textModel: settings.textModel.trim() || DEFAULT_SETTINGS.textModel,
      routerModel: settings.routerModel.trim() || DEFAULT_SETTINGS.routerModel,
    });
    setStatus("api", settings.apiKey.trim() ? "ok" : "limited");
    setBusy(false);
    next();
  }, [next, setStatus, settings]);

  const handleApiTest = useCallback(async () => {
    setBusy(true);
    setApiTestMessage("Testing model API...");
    const nextSettings = {
      ...settings,
      apiKey: settings.apiKey.trim(),
      apiUrl: settings.apiUrl.trim() || DEFAULT_SETTINGS.apiUrl,
      visionModel: settings.visionModel.trim() || DEFAULT_SETTINGS.visionModel,
      textModel: settings.textModel.trim() || DEFAULT_SETTINGS.textModel,
      routerModel: settings.routerModel.trim() || DEFAULT_SETTINGS.routerModel,
    };
    try {
      await saveAppSettings(nextSettings);
      const result = await testModelApi(nextSettings);
      setStatus("api", result.ok ? "ok" : "limited");
      setApiTestMessage(result.message);
    } catch (error: any) {
      setStatus("api", "limited");
      setApiTestMessage(error?.message || "Model API test failed.");
    }
    setBusy(false);
  }, [setStatus, settings]);

  const applyEmailPreset = useCallback((provider: keyof typeof EMAIL_PROVIDER_PRESETS) => {
    const preset = EMAIL_PROVIDER_PRESETS[provider];
    setSettings((prev) => ({
      ...prev,
      email: {
        ...prev.email,
        ...preset,
        smtpUsername: prev.email.smtpUsername || prev.email.address,
        imapUsername: prev.email.imapUsername || prev.email.address,
        lastTestResult: "untested",
        lastTestedAt: null,
      },
    }));
    setEmailTestMessage(`${provider === "private" ? "Private domain" : provider.toUpperCase()} preset loaded.`);
  }, []);

  const saveEmailSettings = useCallback(async (result: "untested" | "ok" | "failed" = settings.email.lastTestResult) => {
    const email = {
      ...settings.email,
      smtpUsername: settings.email.smtpUsername.trim() || settings.email.address.trim(),
      imapUsername: settings.email.imapUsername.trim() || settings.email.address.trim(),
      lastTestResult: result,
      lastTestedAt: result === "untested" ? settings.email.lastTestedAt : Date.now(),
    };
    const saved = await saveAppSettings({ email });
    setSettings(saved);
    return saved.email;
  }, [settings.email]);

  const handleEmailTest = useCallback(async () => {
    setBusy(true);
    setEmailTestMessage("Testing SMTP and IMAP...");
    try {
      const email = await saveEmailSettings("untested");
      const result = await testEmailConnector(email);
      await saveAppSettings({
        email: {
          ...email,
          lastTestResult: result.ok ? "ok" : "failed",
          lastTestedAt: Date.now(),
        },
      });
      setSettings(await loadAppSettings());
      setStatus("email", result.ok ? "ok" : "limited");
      await grantConnector("email", result.ok ? "ok" : "limited");
      setEmailTestMessage(`SMTP: ${result.smtp.message} IMAP: ${result.imap.message}`);
    } catch (error: any) {
      await saveEmailSettings("failed");
      setStatus("email", "limited");
      await grantConnector("email", "limited");
      setEmailTestMessage(error?.message || "Email connection test failed.");
    }
    setBusy(false);
  }, [grantConnector, saveEmailSettings, setStatus]);

  const handleEmailNext = useCallback(async () => {
    setBusy(true);
    await saveEmailSettings();
    setStatus("email", settings.email.lastTestResult === "ok" ? "ok" : "limited");
    await grantConnector("email", settings.email.address.trim() ? "limited" : "skipped");
    setBusy(false);
    next();
  }, [grantConnector, next, saveEmailSettings, setStatus, settings.email.address, settings.email.lastTestResult]);

  const handleCamera = useCallback(async () => {
    setBusy(true);
    try {
      const r = await requestCameraPermission();
      setStatus("camera", r.granted ? "ok" : "limited");
    } catch {
      setStatus("camera", "limited");
    }
    setBusy(false);
  }, [requestCameraPermission, setStatus]);

  const handleMic = useCallback(async () => {
    setBusy(true);
    try {
      const r = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      setStatus("mic", r.granted ? "ok" : "limited");
    } catch {
      setStatus("mic", "limited");
    }
    setBusy(false);
  }, [setStatus]);

  const handleContacts = useCallback(async () => {
    setBusy(true);
    try {
      const r = await Contacts.requestPermissionsAsync();
      const ok = r.status === "granted";
      setStatus("contacts", ok ? "ok" : "limited");
      await grantConnector("contacts", ok ? "ok" : "limited");
    } catch {
      setStatus("contacts", "limited");
    }
    setBusy(false);
  }, [grantConnector, setStatus]);

  const handleMaps = useCallback(async () => {
    setBusy(true);
    try {
      const r = await Location.requestForegroundPermissionsAsync();
      const ok = r.status === "granted";
      setStatus("maps", ok ? "ok" : "limited");
      await grantConnector("maps", ok ? "ok" : "limited");
    } catch {
      setStatus("maps", "limited");
    }
    setBusy(false);
  }, [grantConnector, setStatus]);

  const handleHandoff = useCallback(async (stepKey: string, key: ConnectorKey, probeUrl: string) => {
    setBusy(true);
    try {
      const reachable = await Linking.canOpenURL(probeUrl);
      const status: StepStatus = reachable ? "ok" : "limited";
      setStatus(stepKey, status);
      await grantConnector(key, status);
    } catch {
      setStatus(stepKey, "limited");
      await grantConnector(key, "limited");
    }
    setBusy(false);
  }, [grantConnector, setStatus]);

  const handleSystem = useCallback(async () => {
    setBusy(true);
    try {
      const status = await getAccessibilityStatus();
      if (status.enabled) {
        setStatus("system", "ok");
        await grantConnector("system", "ok");
      } else {
        await openAccessibilitySettings();
        setStatus("system", "limited");
        await grantConnector("system", "limited");
      }
    } catch {
      setStatus("system", "limited");
      await grantConnector("system", "limited");
    }
    setBusy(false);
  }, [grantConnector, setStatus]);

  const handleSkip = useCallback((stepKey: string) => {
    setStatus(stepKey, "skipped");
    next();
  }, [next, setStatus]);

  const handleFinish = useCallback(async () => {
    setBusy(true);
    const finalSettings = await markSetupComplete();
    const finalConsents = await loadConnectorConsents();
    setBusy(false);
    onComplete(finalSettings, finalConsents);
  }, [onComplete]);

  const stepStatus = statuses[step];
  const totalSteps = STEP_ORDER.length;

  return (
    <View style={styles.container} accessible accessibilityLabel="Sentinel Vision guided setup">
      <View style={styles.header}>
        <Text style={styles.brand}>SENTINEL VISION</Text>
        <Text style={styles.progress}>
          Step {stepIndex + 1} of {totalSteps}
        </Text>
        <View style={styles.progressBar}>
          <View style={[styles.progressFill, { width: `${((stepIndex + 1) / totalSteps) * 100}%` }]} />
        </View>
      </View>

      <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
        {step === "welcome" && (
          <StepShell
            title="Setup Dashboard"
            subtitle="Configure and test the model, camera, voice, phone, messaging, email, maps, and Android control before using the assistant."
            statusLabel={null}
          >
            <View style={styles.quickGrid}>
              {[
                ["Model API", "api"],
                ["Camera", "camera"],
                ["Voice", "mic"],
                ["Contacts", "contacts"],
                ["Calls", "calls"],
                ["SMS", "sms"],
                ["WhatsApp", "whatsapp"],
                ["Email", "email"],
                ["Maps", "maps"],
                ["System", "system"],
              ].map(([label, target]) => (
                <TouchableOpacity
                  key={target}
                  style={styles.quickButton}
                  onPress={() => setStepIndex(STEP_ORDER.indexOf(target as Step))}
                  accessibilityLabel={`Configure ${label}`}
                  accessibilityRole="button"
                >
                  <Text style={styles.quickButtonText}>{label}</Text>
                  <Text style={styles.quickButtonStatus}>{statusBadge(statuses[target]) || "OPEN"}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={styles.note}>Start with Model API, then test each connector you plan to use on this phone.</Text>
          </StepShell>
        )}

        {step === "api" && (
          <StepShell
            title="Model API"
            subtitle="Configure the model endpoint, key, and which models to use. The public source does not ship with a private API key."
            statusLabel={stepStatus === "ok" ? "Saved" : stepStatus === "limited" ? "Saved without key" : null}
          >
            <Field
              label="API URL"
              value={settings.apiUrl}
              onChange={(v) => setSettings({ ...settings, apiUrl: v })}
              autoCapitalize="none"
            />
            <Field
              label="API Key"
              value={settings.apiKey}
              onChange={(v) => setSettings({ ...settings, apiKey: v })}
              autoCapitalize="none"
              secureTextEntry
            />
            <Field
              label="Vision model (camera)"
              value={settings.visionModel}
              onChange={(v) => setSettings({ ...settings, visionModel: v })}
              autoCapitalize="none"
            />
            <Field
              label="Text model (assistant)"
              value={settings.textModel}
              onChange={(v) => setSettings({ ...settings, textModel: v })}
              autoCapitalize="none"
            />
            <Field
              label="Router model (intent)"
              value={settings.routerModel}
              onChange={(v) => setSettings({ ...settings, routerModel: v })}
              autoCapitalize="none"
            />
            <View style={styles.row}>
              <PrimaryButton label={busy ? "Testing..." : "Test model API"} onPress={handleApiTest} disabled={busy} />
            </View>
            {apiTestMessage ? <Text style={styles.testMessage}>{apiTestMessage}</Text> : null}
          </StepShell>
        )}

        {step === "camera" && (
          <StepShell
            title="Camera"
            subtitle="Required for vision guidance, reading text, and describing scenes."
            statusLabel={statusBadge(stepStatus)}
          >
            <PrimaryButton label={permission?.granted ? "Camera ready" : "Allow camera"} onPress={handleCamera} disabled={busy} />
          </StepShell>
        )}

        {step === "mic" && (
          <StepShell
            title="Microphone & Voice"
            subtitle="Used for continuous voice commands. Transcription stays on-device when possible."
            statusLabel={statusBadge(stepStatus)}
          >
            <PrimaryButton label="Allow microphone" onPress={handleMic} disabled={busy} />
          </StepShell>
        )}

        {step === "contacts" && (
          <ConsentStep
            connector="contacts"
            stepKey="contacts"
            stepStatus={stepStatus}
            onAllow={handleContacts}
            onSkip={() => handleSkip("contacts")}
            busy={busy}
          />
        )}

        {step === "calls" && (
          <ConsentStep
            connector="calls"
            stepKey="calls"
            stepStatus={stepStatus}
            onAllow={() => handleHandoff("calls", "calls", "tel:112")}
            onSkip={() => handleSkip("calls")}
            busy={busy}
          />
        )}

        {step === "sms" && (
          <ConsentStep
            connector="sms"
            stepKey="sms"
            stepStatus={stepStatus}
            onAllow={() => handleHandoff("sms", "sms", "sms:")}
            onSkip={() => handleSkip("sms")}
            busy={busy}
          />
        )}

        {step === "whatsapp" && (
          <ConsentStep
            connector="whatsapp"
            stepKey="whatsapp"
            stepStatus={stepStatus}
            onAllow={() => handleHandoff("whatsapp", "whatsapp", "whatsapp://send?text=Sentinel")}
            onSkip={() => handleSkip("whatsapp")}
            busy={busy}
          />
        )}

        {step === "email" && (
          <StepShell
            title="Email Service"
            subtitle="Configure SMTP and IMAP for Gmail, Outlook, Yahoo, or a private domain. Use an app password where your provider requires it."
            statusLabel={statusBadge(stepStatus)}
          >
            <View style={styles.presetRow}>
              {(["gmail", "outlook", "yahoo", "private"] as const).map((provider) => (
                <TouchableOpacity
                  key={provider}
                  style={[styles.presetButton, settings.email.provider === provider && styles.presetButtonActive]}
                  onPress={() => applyEmailPreset(provider)}
                  disabled={busy}
                  accessibilityLabel={`Use ${provider} email settings`}
                  accessibilityRole="button"
                >
                  <Text style={styles.presetButtonText}>{provider.toUpperCase()}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Field label="Email address" value={settings.email.address} onChange={(v) => setSettings({ ...settings, email: { ...settings.email, address: v, smtpUsername: v, imapUsername: v } })} autoCapitalize="none" />
            <Field label="Display name" value={settings.email.displayName} onChange={(v) => setSettings({ ...settings, email: { ...settings.email, displayName: v } })} />
            <View style={styles.mailSection}>
              <Text style={styles.mailSectionTitle}>SMTP outgoing</Text>
              <Field label="SMTP host" value={settings.email.smtpHost} onChange={(v) => setSettings({ ...settings, email: { ...settings.email, smtpHost: v } })} autoCapitalize="none" />
              <Field label="SMTP port" value={settings.email.smtpPort} onChange={(v) => setSettings({ ...settings, email: { ...settings.email, smtpPort: v } })} autoCapitalize="none" />
              <Field label="SMTP username" value={settings.email.smtpUsername} onChange={(v) => setSettings({ ...settings, email: { ...settings.email, smtpUsername: v } })} autoCapitalize="none" />
              <Field label="SMTP password / app password" value={settings.email.smtpPassword} onChange={(v) => setSettings({ ...settings, email: { ...settings.email, smtpPassword: v } })} autoCapitalize="none" secureTextEntry />
              <Toggle label="SMTP SSL/TLS" value={settings.email.smtpSecure} onPress={() => setSettings({ ...settings, email: { ...settings.email, smtpSecure: !settings.email.smtpSecure } })} />
            </View>
            <View style={styles.mailSection}>
              <Text style={styles.mailSectionTitle}>IMAP inbox</Text>
              <Field label="IMAP host" value={settings.email.imapHost} onChange={(v) => setSettings({ ...settings, email: { ...settings.email, imapHost: v } })} autoCapitalize="none" />
              <Field label="IMAP port" value={settings.email.imapPort} onChange={(v) => setSettings({ ...settings, email: { ...settings.email, imapPort: v } })} autoCapitalize="none" />
              <Field label="IMAP username" value={settings.email.imapUsername} onChange={(v) => setSettings({ ...settings, email: { ...settings.email, imapUsername: v } })} autoCapitalize="none" />
              <Field label="IMAP password / app password" value={settings.email.imapPassword} onChange={(v) => setSettings({ ...settings, email: { ...settings.email, imapPassword: v } })} autoCapitalize="none" secureTextEntry />
              <Toggle label="IMAP SSL/TLS" value={settings.email.imapSecure} onPress={() => setSettings({ ...settings, email: { ...settings.email, imapSecure: !settings.email.imapSecure } })} />
            </View>
            <View style={styles.row}>
              <PrimaryButton label={busy ? "Testing..." : "Test email service"} onPress={handleEmailTest} disabled={busy} />
              <TouchableOpacity style={styles.skipBtn} onPress={() => handleSkip("email")} disabled={busy} accessibilityLabel="Skip email setup">
                <Text style={styles.skipBtnText}>Skip</Text>
              </TouchableOpacity>
            </View>
            {emailTestMessage ? <Text style={styles.testMessage}>{emailTestMessage}</Text> : null}
          </StepShell>
        )}

        {step === "maps" && (
          <ConsentStep
            connector="maps"
            stepKey="maps"
            stepStatus={stepStatus}
            onAllow={handleMaps}
            onSkip={() => handleSkip("maps")}
            busy={busy}
          />
        )}

        {step === "system" && (
          <ConsentStep
            connector="system"
            stepKey="system"
            stepStatus={stepStatus}
            onAllow={handleSystem}
            onSkip={() => handleSkip("system")}
            busy={busy}
            allowLabel="Open Accessibility settings"
          />
        )}

        {step === "review" && (
          <StepShell
            title="Review and start"
            subtitle="When you press start, your settings are saved. Next launches will go straight into assistant or nav mode."
            statusLabel={null}
          >
            <View style={styles.reviewList}>
              {STEP_ORDER.filter((s) => s !== "welcome" && s !== "review").map((s) => (
                <View key={s} style={styles.reviewRow}>
                  <Text style={styles.reviewKey}>{s.toUpperCase()}</Text>
                  <Text style={[styles.reviewVal, statusColor(statuses[s])]}>
                    {(statuses[s] || "pending").toUpperCase()}
                  </Text>
                </View>
              ))}
            </View>
          </StepShell>
        )}
      </ScrollView>

      <View style={styles.footer}>
        {stepIndex > 0 && (
          <TouchableOpacity style={styles.secondaryBtn} onPress={back} disabled={busy} accessibilityLabel="Back">
            <Text style={styles.secondaryBtnText}>Back</Text>
          </TouchableOpacity>
        )}
        {step === "review" ? (
          <TouchableOpacity style={styles.primaryBtn} onPress={handleFinish} disabled={busy} accessibilityLabel="Save and start">
            <Text style={styles.primaryBtnText}>{busy ? "Saving..." : "Save & start"}</Text>
          </TouchableOpacity>
        ) : step === "api" ? (
          <TouchableOpacity style={styles.primaryBtn} onPress={handleApiNext} disabled={busy} accessibilityLabel="Save API and continue">
            <Text style={styles.primaryBtnText}>{busy ? "Saving..." : "Save & next"}</Text>
          </TouchableOpacity>
        ) : step === "email" ? (
          <TouchableOpacity style={styles.primaryBtn} onPress={handleEmailNext} disabled={busy} accessibilityLabel="Save email and continue">
            <Text style={styles.primaryBtnText}>{busy ? "Saving..." : "Save email & next"}</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity style={styles.primaryBtn} onPress={next} disabled={busy} accessibilityLabel="Next step">
            <Text style={styles.primaryBtnText}>Next</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

function StepShell({
  title,
  subtitle,
  statusLabel,
  children,
}: {
  title: string;
  subtitle: string;
  statusLabel: string | null;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.stepShell}>
      <Text style={styles.stepTitle}>{title}</Text>
      <Text style={styles.stepSubtitle}>{subtitle}</Text>
      {statusLabel && <Text style={styles.stepStatus}>{statusLabel}</Text>}
      <View style={styles.stepBody}>{children}</View>
    </View>
  );
}

function ConsentStep({
  connector,
  stepKey,
  stepStatus,
  onAllow,
  onSkip,
  busy,
  allowLabel,
}: {
  connector: ConnectorKey;
  stepKey: string;
  stepStatus: StepStatus | undefined;
  onAllow: () => void;
  onSkip: () => void;
  busy: boolean;
  allowLabel?: string;
}) {
  const details = CONNECTOR_DETAILS[connector];
  return (
    <StepShell title={details.label} subtitle={details.note} statusLabel={statusBadge(stepStatus)}>
      <Text style={styles.scopeHeader}>This step grants:</Text>
      {details.scopes.map((s) => (
        <Text key={s} style={styles.scopeItem}>• {s}</Text>
      ))}
      <View style={styles.row}>
        <PrimaryButton label={allowLabel || "Allow"} onPress={onAllow} disabled={busy} />
        <TouchableOpacity style={styles.skipBtn} onPress={onSkip} disabled={busy} accessibilityLabel={`Skip ${details.label}`}>
          <Text style={styles.skipBtnText}>Skip for now</Text>
        </TouchableOpacity>
      </View>
    </StepShell>
  );
}

function PrimaryButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <TouchableOpacity
      style={[styles.allowBtn, disabled && styles.btnDisabled]}
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={label}
      accessibilityRole="button"
    >
      <Text style={styles.allowBtnText}>{label}</Text>
    </TouchableOpacity>
  );
}

function Field({
  label,
  value,
  onChange,
  autoCapitalize,
  secureTextEntry,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoCapitalize?: "none" | "sentences";
  secureTextEntry?: boolean;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        style={styles.fieldInput}
        value={value}
        onChangeText={onChange}
        autoCapitalize={autoCapitalize || "none"}
        autoCorrect={false}
        secureTextEntry={secureTextEntry}
        placeholderTextColor="#475569"
      />
    </View>
  );
}

function Toggle({ label, value, onPress }: { label: string; value: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity style={styles.toggleRow} onPress={onPress} accessibilityLabel={label} accessibilityRole="switch" accessibilityState={{ checked: value }}>
      <Text style={styles.toggleLabel}>{label}</Text>
      <View style={[styles.toggleTrack, value && styles.toggleTrackOn]}>
        <View style={[styles.toggleKnob, value && styles.toggleKnobOn]} />
      </View>
    </TouchableOpacity>
  );
}

function statusBadge(status: StepStatus | undefined): string | null {
  if (!status) return null;
  if (status === "ok") return "Allowed";
  if (status === "limited") return "Limited / app handoff only";
  if (status === "skipped") return "Skipped";
  return "Pending";
}

function statusColor(status: StepStatus | undefined) {
  if (status === "ok") return { color: "#22c55e" };
  if (status === "limited") return { color: "#f59e0b" };
  if (status === "skipped") return { color: "#94a3b8" };
  return { color: "#f87171" };
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#020617" },
  header: { paddingTop: 56, paddingHorizontal: 22, paddingBottom: 12 },
  brand: { color: "#67e8f9", fontSize: 14, fontWeight: "900", letterSpacing: 2 },
  progress: { color: "#94a3b8", fontSize: 12, marginTop: 4 },
  progressBar: { height: 4, backgroundColor: "#1e293b", borderRadius: 2, marginTop: 8, overflow: "hidden" },
  progressFill: { height: 4, backgroundColor: "#22d3ee" },
  body: { flex: 1 },
  bodyContent: { padding: 22, paddingBottom: 40 },
  stepShell: { gap: 8 },
  stepTitle: { color: "#f8fafc", fontSize: 26, fontWeight: "800" },
  stepSubtitle: { color: "#cbd5e1", fontSize: 15, lineHeight: 21, marginTop: 4 },
  stepStatus: { color: "#22c55e", fontSize: 13, fontWeight: "700", marginTop: 6 },
  stepBody: { marginTop: 14, gap: 10 },
  note: { color: "#94a3b8", fontSize: 13, lineHeight: 19 },
  quickGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 14 },
  quickButton: {
    width: "48%",
    minHeight: 58,
    backgroundColor: "rgba(15,23,42,0.95)",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
  },
  quickButtonText: { color: "#e2e8f0", fontSize: 15, fontWeight: "900" },
  quickButtonStatus: { color: "#67e8f9", fontSize: 11, fontWeight: "800", marginTop: 4 },
  field: { gap: 6 },
  fieldLabel: { color: "#cbd5e1", fontSize: 12, fontWeight: "700" },
  fieldInput: {
    backgroundColor: "rgba(15,23,42,0.95)",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 8,
    color: "#f8fafc",
    fontSize: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  scopeHeader: { color: "#67e8f9", fontSize: 12, fontWeight: "700", marginTop: 4 },
  scopeItem: { color: "#cbd5e1", fontSize: 13, lineHeight: 20 },
  row: { flexDirection: "row", gap: 10, marginTop: 14, alignItems: "center" },
  presetRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  presetButton: {
    borderWidth: 1,
    borderColor: "#334155",
    backgroundColor: "rgba(15,23,42,0.95)",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  presetButtonActive: { borderColor: "#22d3ee", backgroundColor: "rgba(8,145,178,0.38)" },
  presetButtonText: { color: "#e2e8f0", fontSize: 12, fontWeight: "900" },
  mailSection: {
    borderWidth: 1,
    borderColor: "#1e293b",
    backgroundColor: "rgba(2,6,23,0.62)",
    borderRadius: 8,
    padding: 10,
    gap: 8,
    marginTop: 4,
  },
  mailSectionTitle: { color: "#67e8f9", fontSize: 13, fontWeight: "900" },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 6,
  },
  toggleLabel: { color: "#cbd5e1", fontSize: 13, fontWeight: "700" },
  toggleTrack: { width: 44, height: 24, borderRadius: 12, backgroundColor: "#334155", padding: 3 },
  toggleTrackOn: { backgroundColor: "#0891b2" },
  toggleKnob: { width: 18, height: 18, borderRadius: 9, backgroundColor: "#e2e8f0" },
  toggleKnobOn: { transform: [{ translateX: 20 }] },
  testMessage: { color: "#cbd5e1", fontSize: 12, lineHeight: 18, marginTop: 4 },
  allowBtn: {
    backgroundColor: "#0891b2",
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: 10,
    flex: 1,
    alignItems: "center",
  },
  allowBtnText: { color: "#fff", fontSize: 15, fontWeight: "800" },
  btnDisabled: { opacity: 0.5 },
  skipBtn: { paddingHorizontal: 14, paddingVertical: 14 },
  skipBtnText: { color: "#94a3b8", fontSize: 13, fontWeight: "700" },
  reviewList: { gap: 6, marginTop: 4 },
  reviewRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 6,
    backgroundColor: "rgba(15,23,42,0.85)",
    borderWidth: 1,
    borderColor: "#1e293b",
  },
  reviewKey: { color: "#e2e8f0", fontSize: 12, fontWeight: "800" },
  reviewVal: { fontSize: 12, fontWeight: "900" },
  footer: {
    flexDirection: "row",
    gap: 10,
    padding: 18,
    borderTopColor: "#1e293b",
    borderTopWidth: 1,
    backgroundColor: "#020617",
  },
  primaryBtn: {
    flex: 1,
    backgroundColor: "#0891b2",
    borderRadius: 10,
    paddingVertical: 16,
    alignItems: "center",
  },
  primaryBtnText: { color: "#fff", fontSize: 16, fontWeight: "900" },
  secondaryBtn: {
    paddingHorizontal: 18,
    paddingVertical: 16,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#334155",
  },
  secondaryBtnText: { color: "#cbd5e1", fontSize: 14, fontWeight: "700" },
});
