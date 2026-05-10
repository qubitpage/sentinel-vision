import { Linking } from "react-native";
import * as MailComposer from "expo-mail-composer";
import { findContact, normalizeSpokenEmailAddress } from "./contacts";
import { ensureConnectorConsent } from "./connectorConsent";
import { getAppSettings } from "./appSettings";
import { fetchLatestEmailHeaders } from "./emailConnector";

function llmConfig() {
  const s = getAppSettings();
  return { url: s.apiUrl, key: s.apiKey, model: s.textModel };
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function openMailApp(): Promise<boolean> {
  const urls = ["googlegmail://", "ms-outlook://", "mailto:"];
  for (const url of urls) {
    try {
      await Linking.openURL(url);
      return true;
    } catch {}
  }
  return false;
}

/**
 * Inbox reading is intentionally blocked until an OAuth provider connector is configured.
 */
export async function readEmails(params: Record<string, string>): Promise<string> {
  if (!(await ensureConnectorConsent("email"))) {
    return "I need your consent before I can use email.";
  }

  const count = Number(params.count || "3");
  const filter = params.filter || "latest";
  const settings = getAppSettings();

  if (settings.email.lastTestResult === "ok") {
    try {
      const summaries = await fetchLatestEmailHeaders(settings.email, Number.isFinite(count) ? count : 3);
      if (summaries.length === 0) return "Your inbox is connected, but I did not find any messages to read.";
      return `Latest ${summaries.length} ${filter} emails: ${summaries.join(". ")}.`;
    } catch (error: any) {
      return `Your email connector is configured, but IMAP reading failed: ${error?.message || "unknown error"}.`;
    }
  }

  const opened = await openMailApp();
  return opened
    ? `I opened your mail app. Configure and test SMTP and IMAP in settings before I read real ${filter} inbox messages in the background.`
    : `Configure and test SMTP and IMAP in settings before I read real ${filter} inbox messages in the background. I could not open a mail app on this device.`;
}

/**
 * Compose and send email via intent
 * This opens the email app with pre-filled fields
 */
export async function sendEmail(params: Record<string, string>): Promise<string> {
  const { subject, body } = params;
  const to = normalizeSpokenEmailAddress(params.resolvedEmail || params.to || "");
  const displayName = params.displayName || params.to || to;

  if (!to) return "Who should I send the email to? Say a name or email address.";
  if (!body && !subject) return `What should I write to ${displayName}?`;

  if (!(await ensureConnectorConsent("email"))) {
    return "I need your consent before I can compose email.";
  }

  // Resolve contact email
  let emailAddress = to;
  if (!to.includes("@")) {
    if (!(await ensureConnectorConsent("contacts"))) {
      return "I need contacts consent to email someone by name. You can also say the email address.";
    }
    const contact = await findContact(to);
    if (contact?.email) {
      emailAddress = contact.email;
    } else {
      // If no email found, still try with the name (might be partial email)
      return `I couldn't find an email address for ${to}. Can you say their email address?`;
    }
  }

  const emailSubject = subject || "Message from Sentinel Vision";
  const emailBody = body || "";

  try {
    const available = await MailComposer.isAvailableAsync();
    if (available) {
      await MailComposer.composeAsync({
        recipients: [emailAddress],
        subject: emailSubject,
        body: emailBody,
      });
      return `Prepared email to ${displayName}. Review it and press send.`;
    }
  } catch {}

  const url = `mailto:${encodeURIComponent(emailAddress)}?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBody)}`;

  try {
    await Linking.openURL(url);
    return `Prepared email to ${displayName}. Review it and press send.`;
  } catch {
    return "Couldn't open email. Make sure you have an email app installed.";
  }
}

/**
 * Use AI to compose an email from natural language
 */
export async function composeEmailWithAI(
  userRequest: string,
  recipientName: string
): Promise<{ subject: string; body: string }> {
  const cfg = llmConfig();
  const payload = {
    model: cfg.model,
    messages: [
      {
        role: "system",
        content: `You are composing an email for a blind user. Write a professional but friendly email based on their voice request. Return ONLY JSON: {"subject": "...", "body": "..."}. Keep it concise. Reason silently and do not include chain-of-thought. /no_think`,
      },
      {
        role: "user",
        content: `Write email to ${recipientName}. User said: "${userRequest}" /no_think`,
      },
    ],
    max_tokens: 300,
    temperature: 0.4,
    chat_template_kwargs: { enable_thinking: false },
  };

  try {
    const response = await fetchWithTimeout(cfg.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.key}`,
      },
      body: JSON.stringify(payload),
    }, 10000);

    if (!response.ok) {
      return { subject: "Message", body: userRequest };
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content || "";
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      return JSON.parse(jsonMatch[0]);
    }
  } catch {}

  return { subject: "Message", body: userRequest };
}
