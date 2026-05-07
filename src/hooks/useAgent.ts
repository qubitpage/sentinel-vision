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
} from "../agent/actions";
import { readEmails, sendEmail, composeEmailWithAI } from "../services/email";
import { navigateTo, planAccessibleTrip, findNearby, requestRide } from "../services/maps";
import * as tts from "../services/tts";
import { confirmHaptic, alertHaptic } from "../services/haptics";
import * as Battery from "expo-battery";

const MAX_HISTORY = 20;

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
  const pendingContext = useRef<{ action: string; params: Record<string, string> } | null>(null);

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
      analyzeFrame?: (base64: string, query?: string) => void
    ): Promise<string> => {
      setState((s) => ({ ...s, isProcessing: true, error: null }));
      addToHistory("user", voiceText);

      try {
        // Check if we have a pending multi-step action
        if (pendingContext.current) {
          const result = await handlePendingAction(voiceText);
          pendingContext.current = null;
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

  const handlePendingAction = async (voiceText: string): Promise<string> => {
    const ctx = pendingContext.current!;

    switch (ctx.action) {
      case "email_send": {
        if (!ctx.params.to) {
          ctx.params.to = voiceText;
          pendingContext.current = ctx;
          return `Sending to ${voiceText}. What should the email say?`;
        }
        if (!ctx.params.body) {
          // Use AI to compose proper email
          const composed = await composeEmailWithAI(voiceText, ctx.params.to);
          return await sendEmail({
            to: ctx.params.to,
            subject: composed.subject,
            body: composed.body,
          });
        }
        return await sendEmail(ctx.params);
      }
      case "sms": {
        if (!ctx.params.contact) {
          ctx.params.contact = voiceText;
          pendingContext.current = ctx;
          return `Texting ${voiceText}. What's the message?`;
        }
        ctx.params.message = voiceText;
        return await executeSMS(ctx.params);
      }
      case "whatsapp": {
        if (!ctx.params.contact) {
          ctx.params.contact = voiceText;
          pendingContext.current = ctx;
          return `WhatsApp to ${voiceText}. What should I say?`;
        }
        ctx.params.message = voiceText;
        return await executeWhatsApp(ctx.params);
      }
      case "navigate_plan": {
        ctx.params.preferences = voiceText;
        return await planAccessibleTrip(ctx.params);
      }
      default:
        return voiceText;
    }
  };

  const executeAction = async (
    action: AgentAction,
    originalText: string,
    currentFrame?: string | null,
    analyzeFrame?: (base64: string, query?: string) => void
  ): Promise<string> => {
    switch (action.type) {
      case "call":
        return await executeCall(action.params);

      case "sms": {
        if (!action.params.contact || !action.params.message) {
          pendingContext.current = { action: "sms", params: action.params };
          if (!action.params.contact) return "Who should I text?";
          return `Texting ${action.params.contact}. What's the message?`;
        }
        return await executeSMS(action.params);
      }

      case "whatsapp": {
        if (!action.params.contact) {
          pendingContext.current = { action: "whatsapp", params: action.params };
          return "Who should I send a WhatsApp to?";
        }
        if (!action.params.message) {
          pendingContext.current = { action: "whatsapp", params: action.params };
          return `WhatsApp to ${action.params.contact}. What should I say?`;
        }
        return await executeWhatsApp(action.params);
      }

      case "email_read":
        return await readEmails(action.params);

      case "email_send": {
        if (!action.params.to) {
          pendingContext.current = { action: "email_send", params: action.params };
          return "Who should I send the email to?";
        }
        if (!action.params.body) {
          pendingContext.current = { action: "email_send", params: action.params };
          return `Email to ${action.params.to}. What should I write?`;
        }
        // AI-compose the email
        const composed = await composeEmailWithAI(action.params.body, action.params.to);
        return await sendEmail({
          to: action.params.to,
          subject: composed.subject,
          body: composed.body,
        });
      }

      case "navigate": {
        // Continue vision navigation - trigger frame analysis
        if (currentFrame && analyzeFrame) {
          analyzeFrame(currentFrame);
          return action.spokenResponse || "";
        }
        return "Navigation active. Point your phone ahead.";
      }

      case "describe": {
        if (currentFrame && analyzeFrame) {
          analyzeFrame(currentFrame, "Describe everything you see in complete detail. Objects, colors, people, text, signs, distances.");
          return "Looking around...";
        }
        return "Point your camera at what you want described.";
      }

      case "read_text": {
        if (currentFrame && analyzeFrame) {
          analyzeFrame(currentFrame, "Read ALL text visible in this image. Signs, labels, screens, documents. Read them word for word.");
          return "Reading text...";
        }
        return "Point your camera at the text you want me to read.";
      }

      case "find_object": {
        const target = action.params.target || originalText;
        if (currentFrame && analyzeFrame) {
          analyzeFrame(currentFrame, `Find "${target}" in this image. If visible, tell me exactly where it is using clock directions and distance. If not visible, say so.`);
          return `Looking for ${target}...`;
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
        // For now, speak confirmation - full reminder needs notification scheduling
        const text = action.params.text || originalText;
        const time = action.params.time || "soon";
        return `I'll remind you: "${text}" at ${time}. Note: Full reminders coming in next update.`;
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
    const AKASH_API_URL = "https://api.akashml.com/v1/chat/completions";
    const AKASH_API_KEY = "akml-jMUUspexjNfNhIUvrawSZIkWvtxSadCe";

    const payload = {
      model: "Qwen/Qwen3.6-35B-A3B",
      messages: [
        {
          role: "system",
          content: `You are Sentinel, a friendly AI assistant for a blind person. Answer questions helpfully and concisely (max 3 sentences). You run on their phone and help them with daily tasks. Be warm but efficient.`,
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
      const response = await fetch(AKASH_API_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${AKASH_API_KEY}`,
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) return "I'm having trouble connecting right now. Try again in a moment.";
      const data = await response.json();
      return data.choices?.[0]?.message?.content || "I didn't catch that.";
    } catch {
      return "Connection issue. Try again.";
    }
  };

  return {
    ...state,
    processCommand,
  };
}
