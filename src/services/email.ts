import { Linking, Platform } from "react-native";
import { findContact } from "./contacts";

const AKASH_API_URL = "https://api.akashml.com/v1/chat/completions";
const AKASH_API_KEY = "akml-jMUUspexjNfNhIUvrawSZIkWvtxSadCe";
const MODEL = "Qwen/Qwen3.6-35B-A3B";

/**
 * Read emails - uses Gmail app intent to open inbox
 * For full IMAP reading, we'd need OAuth. For now, open Gmail and use AI to compose.
 */
export async function readEmails(params: Record<string, string>): Promise<string> {
  // Try to open Gmail directly to inbox
  if (Platform.OS === "android") {
    try {
      await Linking.openURL("googlegmail://co");
      return "Opening Gmail. I'll read your latest emails when you come back. Say 'go back' when done.";
    } catch {
      try {
        await Linking.openURL("mailto:");
        return "Opening your email app.";
      } catch {
        return "I couldn't open your email app. Make sure Gmail is installed.";
      }
    }
  } else {
    try {
      await Linking.openURL("googlegmail://");
      return "Opening Gmail.";
    } catch {
      await Linking.openURL("message://");
      return "Opening Mail.";
    }
  }
}

/**
 * Compose and send email via intent
 * This opens the email app with pre-filled fields
 */
export async function sendEmail(params: Record<string, string>): Promise<string> {
  const { to, subject, body } = params;

  if (!to) return "Who should I send the email to? Say a name or email address.";
  if (!body && !subject) return `What should I write to ${to}?`;

  // Resolve contact email
  let emailAddress = to;
  if (!to.includes("@")) {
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

  const url = `mailto:${encodeURIComponent(emailAddress)}?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBody)}`;

  try {
    await Linking.openURL(url);
    return `Opening email to ${to}. Subject: ${subject || "no subject"}. Message: ${body}. Confirm send in your email app.`;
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
  const payload = {
    model: MODEL,
    messages: [
      {
        role: "system",
        content: `You are composing an email for a blind user. Write a professional but friendly email based on their voice request. Return ONLY JSON: {"subject": "...", "body": "..."}. Keep it concise. /no_think`,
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
    const response = await fetch(AKASH_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${AKASH_API_KEY}`,
      },
      body: JSON.stringify(payload),
    });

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
