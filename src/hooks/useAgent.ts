import { useCallback, useRef, useState } from "react";
import { AgentAction, AgentState, ConversationMessage } from "../agent/types";
import { routeCommand } from "../agent/router";
import {
  executeCall,
  executeSMS,
  executeWhatsApp,
  executeOpenApp,
  executeTime,
  executeVolume,
  executeListContacts,
  executeFindContact,
} from "../agent/actions";
import { readEmails, sendEmail, composeEmailWithAI } from "../services/email";
import { ContactCandidate, normalizeSpokenEmailAddress, resolveContact } from "../services/contacts";
import { navigateTo, planAccessibleTrip, findNearby, requestRide } from "../services/maps";
import * as Battery from "expo-battery";
import { getAppSettings } from "../services/appSettings";
import { executeAccessibilityRequest } from "../services/accessibility";

const MAX_HISTORY = 20;

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

type PendingCommunicationAction = "call" | "sms" | "whatsapp" | "email_send";
type PendingContext = {
  action: PendingCommunicationAction | "contact_lookup" | "navigate_plan";
  params: Record<string, string>;
  step?: "contact" | "choose_contact" | "message" | "confirm";
  candidates?: ContactCandidate[];
  resolved?: ContactCandidate;
};

const looksLikePhoneNumber = (value: string): boolean => /\+?[0-9][0-9\s().-]{2,}/.test(value.trim());
const isCancelCommand = (value: string): boolean => /\b(cancel|stop|never mind|nevermind|forget it|abort)\b/i.test(value);
const isAffirmativeCommand = (value: string): boolean => /\b(yes|yeah|yep|correct|right|send|send it|confirm|ok|okay|do it|call him|call her|call them)\b/i.test(value);
const isChangeCommand = (value: string): boolean => /\b(change|edit|different|rewrite|not that|wrong)\b/i.test(value);

function candidateSummary(candidate: ContactCandidate, channel?: PendingCommunicationAction): string {
  const phone = candidate.phoneNumber ? `phone ending ${candidate.phoneNumber.replace(/\D/g, "").slice(-4)}` : "no phone";
  const email = candidate.email ? `email ${candidate.email}` : "no email";
  if (channel === "email_send") return `${candidate.name}, ${email}`;
  if (channel === "call" || channel === "sms" || channel === "whatsapp") return `${candidate.name}, ${phone}`;
  return `${candidate.name}, ${phone}, ${email}`;
}

function candidateList(candidates: ContactCandidate[], channel?: PendingCommunicationAction): string {
  return candidates
    .slice(0, 3)
    .map((candidate, index) => `${index + 1}: ${candidateSummary(candidate, channel)}`)
    .join(". ");
}

function normalizeCommandTarget(value: string, action: PendingCommunicationAction): string {
  const clean = (value || "").replace(/\s+/g, " ").trim();
  const lower = clean.toLowerCase();
  const emptyTargets: Record<PendingCommunicationAction, RegExp> = {
    call: /^(call|phone|ring|dial)$/,
    sms: /^(text|sms|message|send text|send sms|send message)$/,
    whatsapp: /^(whatsapp|whats app|open whatsapp|send whatsapp)$/,
    email_send: /^(email|mail|send email|send mail|write email|compose email)$/,
  };
  return emptyTargets[action].test(lower) ? "" : clean;
}

function pickCandidate(text: string, candidates?: ContactCandidate[]): ContactCandidate | null {
  if (!candidates?.length) return null;
  const lower = text.toLowerCase();
  const ordinal = lower.match(/\b(first|one|1|second|two|2|third|three|3)\b/);
  if (ordinal) {
    const map: Record<string, number> = { first: 0, one: 0, "1": 0, second: 1, two: 1, "2": 1, third: 2, three: 2, "3": 2 };
    return candidates[map[ordinal[1]]] || null;
  }
  return candidates.find((candidate) => lower.includes(candidate.name.toLowerCase())) || null;
}

export function useAgent() {
  const [state, setState] = useState<AgentState>({
    isProcessing: false,
    currentAction: null,
    lastAction: null,
    conversationHistory: [],
    error: null,
  });

  const historyRef = useRef<ConversationMessage[]>([]);
  // Pending multi-step context (e.g., composing email needs recipient then body)
  const pendingContext = useRef<PendingContext | null>(null);

  const addToHistory = useCallback((role: "user" | "assistant", content: string) => {
    const msg: ConversationMessage = { role, content, timestamp: Date.now() };
    historyRef.current = [...historyRef.current.slice(-MAX_HISTORY), msg];
    setState((s) => ({
      ...s,
      conversationHistory: historyRef.current,
    }));
  }, []);

  const getRecentContext = useCallback((): string => {
    return historyRef.current
      .slice(-4)
      .map((m) => `${m.role}: ${m.content}`)
      .join("\n");
  }, []);

  /**
   * Process a voice command through the agent
   * Returns the spoken response
   */
  const processCommand = useCallback(
    async (
      voiceText: string,
      currentFrame?: string | null,
      analyzeFrame?: (base64: string, query?: string) => Promise<string>
    ): Promise<string> => {
      setState((s) => ({ ...s, isProcessing: true, error: null }));
      addToHistory("user", voiceText);

      try {
        // Check if we have a pending multi-step action
        if (pendingContext.current) {
          const result = await handlePendingAction(voiceText);
          addToHistory("assistant", result);
          setState((s) => ({ ...s, isProcessing: false }));
          return result;
        }

        // Route the command
        const action = await routeCommand(voiceText, getRecentContext());
        setState((s) => ({ ...s, currentAction: action.type }));

        // Execute the action
        const result = await executeAction(action, voiceText, currentFrame, analyzeFrame);

        addToHistory("assistant", result);
        setState((s) => ({
          ...s,
          isProcessing: false,
          currentAction: null,
          lastAction: action.type,
        }));

        return result;
      } catch (e: any) {
        const errorMsg = "Sorry, something went wrong. Try again.";
        setState((s) => ({ ...s, isProcessing: false, error: e.message }));
        return errorMsg;
      }
    },
    []
  );

  const continueAfterContact = async (ctx: PendingContext): Promise<string> => {
    const name = ctx.resolved?.name || ctx.params.displayName || ctx.params.contact || ctx.params.to || "that contact";

    if (ctx.action === "call") {
      ctx.step = "confirm";
      pendingContext.current = ctx;
      return `I found ${candidateSummary(ctx.resolved!, ctx.action)}. Should I call ${name}?`;
    }

    if (ctx.action === "sms" || ctx.action === "whatsapp") {
      if (!ctx.params.message) {
        ctx.step = "message";
        pendingContext.current = ctx;
        return `I found ${candidateSummary(ctx.resolved!, ctx.action)}. What message should I send to ${name}?`;
      }
      ctx.step = "confirm";
      pendingContext.current = ctx;
      const channel = ctx.action === "sms" ? "SMS" : "WhatsApp";
      return `${channel} to ${name}: "${ctx.params.message}". Say send to open it, change message, or cancel.`;
    }

    if (ctx.action === "email_send") {
      if (!ctx.params.body) {
        ctx.step = "message";
        pendingContext.current = ctx;
        return `I found ${candidateSummary(ctx.resolved!, ctx.action)}. What should the email say?`;
      }
      ctx.step = "confirm";
      pendingContext.current = ctx;
      return `Email to ${name}: "${ctx.params.body}". Say send to open the email draft, change message, or cancel.`;
    }

    pendingContext.current = null;
    return "Ready.";
  };

  const resolveCommunicationTarget = async (ctx: PendingContext, target: string): Promise<string> => {
    const cleanTarget = normalizeCommandTarget(target, ctx.action as PendingCommunicationAction);
    if (!cleanTarget) {
      ctx.step = "contact";
      pendingContext.current = ctx;
      return ctx.action === "email_send" ? "Who should I email?" : "Who is the contact?";
    }

    if (ctx.action === "email_send") {
      const spokenEmail = normalizeSpokenEmailAddress(cleanTarget);
      if (spokenEmail.includes("@") && spokenEmail.includes(".")) {
        ctx.params.to = spokenEmail;
        ctx.params.resolvedEmail = spokenEmail;
        ctx.params.displayName = spokenEmail;
        ctx.resolved = { name: spokenEmail, phoneNumber: "", email: spokenEmail, score: 1, matchedOn: spokenEmail };
        return await continueAfterContact(ctx);
      }
    }

    if ((ctx.action === "call" || ctx.action === "sms" || ctx.action === "whatsapp") && looksLikePhoneNumber(cleanTarget)) {
      ctx.params.contact = cleanTarget;
      ctx.params.resolvedPhone = cleanTarget;
      ctx.params.displayName = cleanTarget;
      ctx.resolved = { name: cleanTarget, phoneNumber: cleanTarget, score: 1, matchedOn: cleanTarget };
      return await continueAfterContact(ctx);
    }

    const requirePhone = ctx.action === "call" || ctx.action === "sms" || ctx.action === "whatsapp";
    const requireEmail = ctx.action === "email_send";
    const resolution = await resolveContact(cleanTarget, { requirePhone, requireEmail });

    if (resolution.status === "none") {
      if (requireEmail) {
        const nameOnly = await resolveContact(cleanTarget, { requireEmail: false });
        const contacts = nameOnly.status === "single" ? [nameOnly.contact] : nameOnly.status === "ambiguous" ? nameOnly.candidates : [];
        const withoutEmail = contacts.find((candidate) => !candidate.email);
        if (withoutEmail) {
          ctx.step = "contact";
          pendingContext.current = ctx;
          return `I found ${withoutEmail.name}, but that contact has no email address saved. Say their email address, choose another contact, or cancel.`;
        }
      }
      ctx.step = "contact";
      pendingContext.current = ctx;
      return `I heard "${cleanTarget}", but I couldn't find a matching ${requireEmail ? "email contact" : "phone contact"}. Say the name again, spell it, or say the ${requireEmail ? "email address" : "number"}.`;
    }

    if (resolution.status === "ambiguous") {
      ctx.step = "choose_contact";
      ctx.candidates = resolution.candidates;
      pendingContext.current = ctx;
      return `I heard "${cleanTarget}". I found several contacts. ${candidateList(resolution.candidates, ctx.action as PendingCommunicationAction)}. Say first, second, third, or say the name again.`;
    }

    ctx.resolved = resolution.contact;
    ctx.params.displayName = resolution.contact.name;
    if (ctx.action === "email_send") {
      ctx.params.to = resolution.contact.email || cleanTarget;
      ctx.params.resolvedEmail = resolution.contact.email || "";
    } else {
      ctx.params.contact = resolution.contact.name;
      ctx.params.resolvedPhone = resolution.contact.phoneNumber;
    }
    return await continueAfterContact(ctx);
  };

  const executeConfirmedCommunication = async (ctx: PendingContext): Promise<string> => {
    pendingContext.current = null;
    const baseParams: Record<string, string> = {
      ...ctx.params,
      displayName: ctx.resolved?.name || ctx.params.displayName || ctx.params.contact || ctx.params.to || "",
      resolvedPhone: ctx.resolved?.phoneNumber || ctx.params.resolvedPhone || "",
      resolvedEmail: ctx.resolved?.email || ctx.params.resolvedEmail || "",
    };

    if (ctx.action === "call") return await executeCall(baseParams);
    if (ctx.action === "sms") return await executeSMS(baseParams);
    if (ctx.action === "whatsapp") return await executeWhatsApp(baseParams);
    if (ctx.action === "email_send") {
      const composed = await composeEmailWithAI(ctx.params.body || ctx.params.message || "", baseParams.displayName || baseParams.to || "the contact");
      return await sendEmail({
        ...baseParams,
        subject: ctx.params.subject || composed.subject,
        body: composed.body,
      });
    }
    return "Done.";
  };

  const handlePendingAction = async (voiceText: string): Promise<string> => {
    const ctx = pendingContext.current!;

    if (isCancelCommand(voiceText)) {
      pendingContext.current = null;
      return "Okay, cancelled.";
    }

    switch (ctx.action) {
      case "call": {
        if (ctx.step === "confirm") {
          if (isAffirmativeCommand(voiceText)) return await executeConfirmedCommunication(ctx);
          pendingContext.current = ctx;
          return "Please say yes to call, or cancel.";
        }
        if (ctx.step === "choose_contact") {
          const selected = pickCandidate(voiceText, ctx.candidates);
          if (selected) {
            ctx.resolved = selected;
            ctx.params.contact = selected.name;
            ctx.params.displayName = selected.name;
            ctx.params.resolvedPhone = selected.phoneNumber;
            return await continueAfterContact(ctx);
          }
        }
        return await resolveCommunicationTarget(ctx, voiceText);
      }
      case "contact_lookup": {
        ctx.params.contact = voiceText;
        pendingContext.current = null;
        return await executeFindContact(ctx.params);
      }
      case "email_send": {
        if (ctx.step === "confirm") {
          if (isAffirmativeCommand(voiceText)) return await executeConfirmedCommunication(ctx);
          if (isChangeCommand(voiceText)) {
            ctx.params.body = "";
            ctx.step = "message";
            pendingContext.current = ctx;
            return "Sure. What should the email say instead?";
          }
          pendingContext.current = ctx;
          return "Please say send, change message, or cancel.";
        }
        if (ctx.step === "choose_contact") {
          const selected = pickCandidate(voiceText, ctx.candidates);
          if (selected) {
            ctx.resolved = selected;
            ctx.params.to = selected.email || selected.name;
            ctx.params.displayName = selected.name;
            ctx.params.resolvedEmail = selected.email || "";
            return await continueAfterContact(ctx);
          }
        }
        if (ctx.step === "message") {
          ctx.params.body = voiceText;
          return await continueAfterContact(ctx);
        }
        return await resolveCommunicationTarget(ctx, voiceText);
      }
      case "sms": {
        if (ctx.step === "confirm") {
          if (isAffirmativeCommand(voiceText)) return await executeConfirmedCommunication(ctx);
          if (isChangeCommand(voiceText)) {
            ctx.params.message = "";
            ctx.step = "message";
            pendingContext.current = ctx;
            return "Sure. What should the SMS say instead?";
          }
          pendingContext.current = ctx;
          return "Please say send, change message, or cancel.";
        }
        if (ctx.step === "choose_contact") {
          const selected = pickCandidate(voiceText, ctx.candidates);
          if (selected) {
            ctx.resolved = selected;
            ctx.params.contact = selected.name;
            ctx.params.displayName = selected.name;
            ctx.params.resolvedPhone = selected.phoneNumber;
            return await continueAfterContact(ctx);
          }
        }
        if (ctx.step === "message") {
          ctx.params.message = voiceText;
          return await continueAfterContact(ctx);
        }
        return await resolveCommunicationTarget(ctx, voiceText);
      }
      case "whatsapp": {
        if (ctx.step === "confirm") {
          if (isAffirmativeCommand(voiceText)) return await executeConfirmedCommunication(ctx);
          if (isChangeCommand(voiceText)) {
            ctx.params.message = "";
            ctx.step = "message";
            pendingContext.current = ctx;
            return "Sure. What should the WhatsApp message say instead?";
          }
          pendingContext.current = ctx;
          return "Please say send, change message, or cancel.";
        }
        if (ctx.step === "choose_contact") {
          const selected = pickCandidate(voiceText, ctx.candidates);
          if (selected) {
            ctx.resolved = selected;
            ctx.params.contact = selected.name;
            ctx.params.displayName = selected.name;
            ctx.params.resolvedPhone = selected.phoneNumber;
            return await continueAfterContact(ctx);
          }
        }
        if (ctx.step === "message") {
          ctx.params.message = voiceText;
          return await continueAfterContact(ctx);
        }
        return await resolveCommunicationTarget(ctx, voiceText);
      }
      case "navigate_plan": {
        pendingContext.current = null;
        ctx.params.preferences = voiceText;
        return await planAccessibleTrip(ctx.params);
      }
      default:
        pendingContext.current = null;
        return voiceText;
    }
  };

  const beginCommunication = async (action: PendingCommunicationAction, params: Record<string, string>): Promise<string> => {
    const ctx: PendingContext = { action, params: { ...params } };
    const target = normalizeCommandTarget(action === "email_send" ? params.to : params.contact, action);
    if (!target) {
      ctx.step = "contact";
      pendingContext.current = ctx;
      if (action === "call") return "Who should I call? You can say a name, spell it, or say a number.";
      if (action === "email_send") return "Who should I email? Say a contact name or an email address.";
      return action === "sms" ? "Who should I text?" : "Who should I send a WhatsApp to?";
    }
    return await resolveCommunicationTarget(ctx, target);
  };

  const executeAction = async (
    action: AgentAction,
    originalText: string,
    currentFrame?: string | null,
    analyzeFrame?: (base64: string, query?: string) => Promise<string>
  ): Promise<string> => {
    switch (action.type) {
      case "call":
        return await beginCommunication("call", action.params);

      case "sms": {
        return await beginCommunication("sms", action.params);
      }

      case "whatsapp": {
        return await beginCommunication("whatsapp", action.params);
      }

      case "email_read":
        return await readEmails(action.params);

      case "contacts_list":
        return await executeListContacts();

      case "contact_lookup": {
        if (!action.params.contact) {
          pendingContext.current = { action: "contact_lookup", params: action.params };
          return "Which contact should I find?";
        }
        return await executeFindContact(action.params);
      }

      case "email_send": {
        return await beginCommunication("email_send", action.params);
      }

      case "navigate": {
        if (currentFrame && analyzeFrame) {
          return await analyzeFrame(
            currentFrame,
            originalText || "Guide me safely using what is visible ahead. Give one safe next step, then stop."
          );
        }
        return "Point your phone forward at chest height, then say guide me again.";
      }

      case "describe": {
        if (currentFrame && analyzeFrame) {
          return await analyzeFrame(
            currentFrame,
            "Describe what is visible now in clear English. Mention obstacles, people, doors, signs, and the clearest path if visible."
          );
        }
        return "Point your camera at what you want described.";
      }

      case "read_text": {
        if (currentFrame && analyzeFrame) {
          return await analyzeFrame(currentFrame, "Read all visible text. If no text is readable, say that clearly.");
        }
        return "Point your camera at the text you want me to read.";
      }

      case "find_object": {
        const target = action.params.target || originalText;
        if (currentFrame && analyzeFrame) {
          return await analyzeFrame(
            currentFrame,
            `Find "${target}" in this image. If visible, tell me exactly where it is using clock directions and distance. If not visible, say so.`
          );
        }
        return `Point your camera around to find ${target}.`;
      }

      case "time":
        return executeTime();

      case "battery": {
        try {
          const level = await Battery.getBatteryLevelAsync();
          const state = await Battery.getBatteryStateAsync();
          const pct = Math.round(level * 100);
          const charging = state === Battery.BatteryState.CHARGING;
          return `Battery is at ${pct} percent${charging ? ", and charging" : ""}.`;
        } catch {
          return "I couldn't check the battery level.";
        }
      }

      case "open_app":
        return await executeOpenApp(action.params);

      case "system_control":
        return await executeAccessibilityRequest(action.params.request || originalText);

      case "volume":
        return await executeVolume(action.params);

      case "directions":
        return await navigateTo(action.params);

      case "trip_plan": {
        if (!action.params.destination) {
          pendingContext.current = { action: "navigate_plan", params: action.params };
          return "Where would you like to go? I'll plan an accessible route for you.";
        }
        return await planAccessibleTrip(action.params);
      }

      case "find_nearby":
        return await findNearby(action.params);

      case "ride":
        return await requestRide(action.params);

      case "reminder": {
        return "Real reminders are not connected yet, so I will not pretend I saved one. I can open your calendar or clock app if you want to set it there.";
      }

      case "conversation": {
        // General conversation - use AI to respond
        return await handleConversation(originalText);
      }

      default: {
        // Unknown - try AI conversation
        return await handleConversation(originalText);
      }
    }
  };

  const handleConversation = async (text: string): Promise<string> => {
    const settings = getAppSettings();
    const AKASH_API_URL = settings.apiUrl;
    const AKASH_API_KEY = settings.apiKey;

    if (!AKASH_API_KEY.trim()) {
      return "The model API key is not configured yet. Open settings, add the key, and run Test model API.";
    }

    const payload = {
      model: settings.textModel,
      messages: [
        {
          role: "system",
          content: `You are Sentinel, a fluent English assistant for a blind person. Speak naturally, calmly, and clearly. Keep answers to one or two useful sentences. Use conversation history silently to understand what the user means, but do not reveal chain-of-thought. You run on their Android phone and help with camera guidance, calls, texts, WhatsApp app handoff, email app handoff, maps, contacts, Accessibility Service screen reading/tapping/scrolling/typing when enabled, and daily tasks. You cannot directly read Gmail or WhatsApp account data unless the content is visible on screen through Accessibility Service or an official account API is connected and explicitly enabled by the user.`,
        },
        ...historyRef.current.slice(-6).map((m) => ({
          role: m.role,
          content: m.content,
        })),
        { role: "user", content: `${text} /no_think` },
      ],
      max_tokens: 150,
      temperature: 0.7,
      chat_template_kwargs: { enable_thinking: false },
    };

    try {
      const response = await fetchWithTimeout(AKASH_API_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${AKASH_API_KEY}`,
        },
        body: JSON.stringify(payload),
      }, 10000);

      if (!response.ok) return "I am having trouble connecting right now. Please try again in a moment.";
      const data = await response.json();
      return data.choices?.[0]?.message?.content || "I didn't catch that.";
    } catch {
      return "I am having trouble connecting. Please try again.";
    }
  };

  return {
    ...state,
    processCommand,
  };
}
