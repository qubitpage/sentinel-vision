import TcpSocket from "react-native-tcp-socket";
import { EmailConnectorSettings } from "./appSettings";

export const EMAIL_PROVIDER_PRESETS: Record<
  EmailConnectorSettings["provider"],
  Pick<EmailConnectorSettings, "provider" | "smtpHost" | "smtpPort" | "smtpSecure" | "imapHost" | "imapPort" | "imapSecure">
> = {
  gmail: {
    provider: "gmail",
    smtpHost: "smtp.gmail.com",
    smtpPort: "465",
    smtpSecure: true,
    imapHost: "imap.gmail.com",
    imapPort: "993",
    imapSecure: true,
  },
  outlook: {
    provider: "outlook",
    smtpHost: "smtp-mail.outlook.com",
    smtpPort: "587",
    smtpSecure: false,
    imapHost: "outlook.office365.com",
    imapPort: "993",
    imapSecure: true,
  },
  yahoo: {
    provider: "yahoo",
    smtpHost: "smtp.mail.yahoo.com",
    smtpPort: "465",
    smtpSecure: true,
    imapHost: "imap.mail.yahoo.com",
    imapPort: "993",
    imapSecure: true,
  },
  private: {
    provider: "private",
    smtpHost: "mail.example.com",
    smtpPort: "465",
    smtpSecure: true,
    imapHost: "mail.example.com",
    imapPort: "993",
    imapSecure: true,
  },
};

type TestPart = {
  ok: boolean;
  message: string;
};

export type EmailConnectorTestResult = {
  ok: boolean;
  smtp: TestPart;
  imap: TestPart;
};

function encodeBase64(value: string): string {
  const bytes = unescape(encodeURIComponent(value));
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=";
  let output = "";
  let index = 0;

  while (index < bytes.length) {
    const first = bytes.charCodeAt(index++);
    const second = bytes.charCodeAt(index++);
    const third = bytes.charCodeAt(index++);
    const enc1 = first >> 2;
    const enc2 = ((first & 3) << 4) | (second >> 4);
    const enc3 = Number.isNaN(second) ? 64 : ((second & 15) << 2) | (third >> 6);
    const enc4 = Number.isNaN(third) ? 64 : third & 63;
    output += chars.charAt(enc1) + chars.charAt(enc2) + chars.charAt(enc3) + chars.charAt(enc4);
  }

  return output;
}

function quoteImap(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, "\\\"")}"`;
}

function connectAndScript(
  host: string,
  portValue: string,
  secure: boolean,
  makeCommands: (banner: string) => string[],
  isSuccess: (transcript: string) => boolean,
  timeoutMs = 12000
): Promise<TestPart> {
  const port = Number(portValue);
  if (!host || !Number.isFinite(port) || port < 1) {
    return Promise.resolve({ ok: false, message: "Missing host or port." });
  }

  return new Promise((resolve) => {
    let settled = false;
    let transcript = "";
    let commandIndex = 0;
    let commands: string[] = [];
    const socket = TcpSocket.createConnection({ host, port, tls: secure, timeout: timeoutMs });

    const finish = (ok: boolean, message: string) => {
      if (settled) return;
      settled = true;
      try {
        socket.destroy();
      } catch {}
      resolve({ ok, message });
    };

    const timer = setTimeout(() => finish(false, `Timed out connecting to ${host}:${port}.`), timeoutMs);

    socket.setTimeout(timeoutMs);
    socket.on("data", (chunk: unknown) => {
      transcript += String(chunk);
      if (!commands.length) {
        commands = makeCommands(transcript);
      }
      if (commands[commandIndex]) {
        socket.write(commands[commandIndex++]);
        return;
      }
      if (isSuccess(transcript)) {
        clearTimeout(timer);
        finish(true, "Connection and login check completed.");
      }
    });
    socket.on("error", (error: any) => {
      clearTimeout(timer);
      finish(false, error?.message || `Could not connect to ${host}:${port}.`);
    });
    socket.on("timeout", () => {
      clearTimeout(timer);
      finish(false, `Timed out connecting to ${host}:${port}.`);
    });
    socket.on("close", () => {
      clearTimeout(timer);
      if (!settled) finish(isSuccess(transcript), isSuccess(transcript) ? "Connection closed after success." : "Connection closed before login completed.");
    });
  });
}

async function testSmtp(settings: EmailConnectorSettings): Promise<TestPart> {
  const username = settings.smtpUsername || settings.address;
  const password = settings.smtpPassword;
  if (!username || !password) return { ok: false, message: "SMTP username and app password are required." };
  return connectAndScript(
    settings.smtpHost,
    settings.smtpPort,
    settings.smtpSecure,
    () => {
      const commands = [`EHLO sentinelvision.local\r\n`];
      if (username && password && settings.smtpSecure) {
        commands.push(`AUTH LOGIN\r\n`, `${encodeBase64(username)}\r\n`, `${encodeBase64(password)}\r\n`, `QUIT\r\n`);
      } else {
        commands.push(`QUIT\r\n`);
      }
      return commands;
    },
    (transcript) => /\b(235|250|221)\b/.test(transcript) && !/\b(535|534|530|550)\b/.test(transcript)
  );
}

async function testImap(settings: EmailConnectorSettings): Promise<TestPart> {
  const username = settings.imapUsername || settings.address;
  const password = settings.imapPassword;
  if (!username || !password) return { ok: false, message: "IMAP username and app password are required." };
  return connectAndScript(
    settings.imapHost,
    settings.imapPort,
    settings.imapSecure,
    () => {
      if (username && password) {
        return [`a1 LOGIN ${quoteImap(username)} ${quoteImap(password)}\r\n`, `a2 LOGOUT\r\n`];
      }
      return [`a1 CAPABILITY\r\n`, `a2 LOGOUT\r\n`];
    },
    (transcript) => /a1 OK|CAPABILITY/i.test(transcript) && !/a1 NO|a1 BAD/i.test(transcript)
  );
}

export async function testEmailConnector(settings: EmailConnectorSettings): Promise<EmailConnectorTestResult> {
  const [smtp, imap] = await Promise.all([testSmtp(settings), testImap(settings)]);
  return {
    ok: smtp.ok && imap.ok,
    smtp,
    imap,
  };
}

function decodeHeaderValue(value: string): string {
  return value
    .replace(/=\?utf-8\?q\?([^?]+)\?=/gi, (_, body) => decodeURIComponent(body.replace(/_/g, " ").replace(/=([0-9a-f]{2})/gi, "%$1")))
    .replace(/\s+/g, " ")
    .trim();
}

function parseFetchedHeaders(transcript: string, count: number): string[] {
  const chunks = transcript.split(/\* \d+ FETCH/i).slice(1);
  return chunks
    .map((chunk) => {
      const from = decodeHeaderValue(chunk.match(/^From:\s*(.+)$/im)?.[1] || "Unknown sender");
      const subject = decodeHeaderValue(chunk.match(/^Subject:\s*(.+)$/im)?.[1] || "No subject");
      const date = decodeHeaderValue(chunk.match(/^Date:\s*(.+)$/im)?.[1] || "");
      return `${from}. ${subject}${date ? `. ${date}` : ""}`;
    })
    .filter(Boolean)
    .slice(-count);
}

export function fetchLatestEmailHeaders(settings: EmailConnectorSettings, count = 5): Promise<string[]> {
  const username = settings.imapUsername || settings.address;
  const password = settings.imapPassword;
  const port = Number(settings.imapPort);

  if (!settings.imapHost || !username || !password || !Number.isFinite(port)) {
    return Promise.reject(new Error("IMAP host, username, and password are required."));
  }

  return new Promise((resolve, reject) => {
    let transcript = "";
    let state: "banner" | "login" | "select" | "search" | "fetch" | "logout" = "banner";
    let settled = false;
    const socket = TcpSocket.createConnection({ host: settings.imapHost, port, tls: settings.imapSecure, timeout: 15000 });

    const finish = (error?: Error, summaries?: string[]) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket.destroy();
      } catch {}
      if (error) reject(error);
      else resolve(summaries || []);
    };

    const timer = setTimeout(() => finish(new Error("Timed out reading IMAP inbox.")), 15000);

    socket.on("data", (chunk: unknown) => {
      transcript += String(chunk);

      if (state === "banner" && /^\* OK/im.test(transcript)) {
        socket.write(`a1 LOGIN ${quoteImap(username)} ${quoteImap(password)}\r\n`);
        state = "login";
        return;
      }
      if (state === "login") {
        if (/a1 (NO|BAD)/i.test(transcript)) return finish(new Error("IMAP login failed."));
        if (/a1 OK/i.test(transcript)) {
          socket.write(`a2 SELECT INBOX\r\n`);
          state = "select";
          return;
        }
      }
      if (state === "select") {
        if (/a2 (NO|BAD)/i.test(transcript)) return finish(new Error("Could not open INBOX."));
        if (/a2 OK/i.test(transcript)) {
          socket.write(`a3 SEARCH ALL\r\n`);
          state = "search";
          return;
        }
      }
      if (state === "search") {
        if (/a3 (NO|BAD)/i.test(transcript)) return finish(new Error("Could not search INBOX."));
        if (/a3 OK/i.test(transcript)) {
          const idsLine = transcript.match(/^\* SEARCH\s+(.+)$/im)?.[1] || "";
          const ids = idsLine.trim().split(/\s+/).filter(Boolean).slice(-count);
          if (!ids.length) {
            socket.write(`a5 LOGOUT\r\n`);
            state = "logout";
            return finish(undefined, []);
          }
          socket.write(`a4 FETCH ${ids.join(",")} (BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)])\r\n`);
          state = "fetch";
          return;
        }
      }
      if (state === "fetch") {
        if (/a4 (NO|BAD)/i.test(transcript)) return finish(new Error("Could not fetch email headers."));
        if (/a4 OK/i.test(transcript)) {
          const summaries = parseFetchedHeaders(transcript, count);
          socket.write(`a5 LOGOUT\r\n`);
          state = "logout";
          return finish(undefined, summaries);
        }
      }
    });

    socket.on("error", (error: any) => finish(new Error(error?.message || "IMAP connection failed.")));
    socket.on("timeout", () => finish(new Error("Timed out reading IMAP inbox.")));
    socket.on("close", () => {
      if (!settled) finish(new Error("IMAP connection closed before the inbox was read."));
    });
  });
}