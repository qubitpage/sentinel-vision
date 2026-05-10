import * as Contacts from "expo-contacts";

export interface ResolvedContact {
  name: string;
  phoneNumber: string;
  email?: string;
}

export interface ContactCandidate extends ResolvedContact {
  score: number;
  matchedOn: string;
}

export type ContactResolution =
  | { status: "none"; query: string; candidates: ContactCandidate[] }
  | { status: "single"; query: string; contact: ContactCandidate; candidates: ContactCandidate[]; needsConfirmation: boolean }
  | { status: "ambiguous"; query: string; candidates: ContactCandidate[] };

let contactsCache: Contacts.Contact[] | null = null;
let cacheTime = 0;
const CACHE_TTL = 60000; // 1 minute

async function loadContacts(): Promise<Contacts.Contact[]> {
  if (contactsCache && Date.now() - cacheTime < CACHE_TTL) {
    return contactsCache;
  }

  const { status } = await Contacts.requestPermissionsAsync();
  if (status !== "granted") {
    return [];
  }

  const { data } = await Contacts.getContactsAsync({
    fields: [
      Contacts.Fields.PhoneNumbers,
      Contacts.Fields.Emails,
      Contacts.Fields.Name,
      Contacts.Fields.FirstName,
      Contacts.Fields.LastName,
    ],
  });

  contactsCache = data;
  cacheTime = Date.now();
  return data;
}

export function normalizeSpokenEmailAddress(input: string): string {
  return input
    .toLowerCase()
    .replace(/\s+at\s+/g, "@")
    .replace(/\s+dot\s+/g, ".")
    .replace(/\s+underscore\s+/g, "_")
    .replace(/\s+dash\s+|\s+hyphen\s+/g, "-")
    .replace(/\s+plus\s+/g, "+")
    .replace(/\s+/g, "")
    .replace(/\.com$/i, ".com")
    .trim();
}

function normalizeText(input: string): string {
  const foldedLetters = input.replace(/\b([a-zA-Z])(?:\s+([a-zA-Z])){2,}\b/g, (match) => match.replace(/\s+/g, ""));
  return foldedLetters
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/violetta/g, "violeta")
    .replace(/jhon/g, "john")
    .replace(/steven/g, "stephen")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9@.+\s-]/g, " ")
    .replace(/\b(my|the|a|an|please|to|for|contact|person|number|phone|email|mail|text|sms|message|whatsapp|call|send|with|called|named)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function looseText(input: string): string {
  return normalizeText(input)
    .replace(/([a-z])\1+/g, "$1")
    .replace(/tt/g, "t")
    .replace(/ll/g, "l")
    .replace(/nn/g, "n")
    .replace(/ph/g, "f")
    .replace(/ck/g, "k")
    .replace(/q/g, "k")
    .replace(/x/g, "ks")
    .replace(/[yw]/g, "i")
    .replace(/\s+/g, "")
    .trim();
}

function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const rows = a.length + 1;
  const cols = b.length + 1;
  const dist = Array.from({ length: rows }, (_, row) => Array.from({ length: cols }, (_, col) => (row === 0 ? col : col === 0 ? row : 0)));

  for (let row = 1; row < rows; row += 1) {
    for (let col = 1; col < cols; col += 1) {
      const cost = a[row - 1] === b[col - 1] ? 0 : 1;
      dist[row][col] = Math.min(
        dist[row - 1][col] + 1,
        dist[row][col - 1] + 1,
        dist[row - 1][col - 1] + cost
      );
    }
  }

  return 1 - dist[a.length][b.length] / Math.max(a.length, b.length);
}

function scoreContact(query: string, contact: Contacts.Contact): ContactCandidate | null {
  const displayName = contact.name || [contact.firstName, contact.lastName].filter(Boolean).join(" ") || "Unknown";
  const phone = contact.phoneNumbers?.[0]?.number || "";
  const email = contact.emails?.[0]?.email || "";
  const queryNorm = normalizeText(query);
  const queryLoose = looseText(query);
  const spokenEmail = normalizeSpokenEmailAddress(query);
  const names = [displayName, contact.firstName, contact.lastName].filter(Boolean) as string[];
  const searchable = [...names, email, email.split("@")[0]].filter(Boolean);

  let bestScore = 0;
  let matchedOn = displayName;

  for (const value of searchable) {
    const valueNorm = normalizeText(value);
    const valueLoose = looseText(value);
    const valueTokens = valueNorm.split(" ").filter(Boolean);
    const queryTokens = queryNorm.split(" ").filter(Boolean);
    let score = 0;

    if (valueNorm === queryNorm || valueLoose === queryLoose) score = 1;
    else if (valueNorm.startsWith(queryNorm) || valueLoose.startsWith(queryLoose)) score = 0.92;
    else if (queryNorm.includes(valueNorm) || valueNorm.includes(queryNorm)) score = 0.84;
    else if (queryTokens.some((token) => valueTokens.includes(token))) score = 0.78;
    else if (queryTokens.some((token) => valueTokens.some((valueToken) => similarity(token, valueToken) >= 0.82))) score = 0.74;
    else score = Math.max(similarity(queryNorm, valueNorm), similarity(queryLoose, valueLoose));

    if (email && (spokenEmail === email.toLowerCase() || spokenEmail === email.split("@")[0].toLowerCase())) {
      score = 1;
    }

    if (score > bestScore) {
      bestScore = score;
      matchedOn = value;
    }
  }

  if (phone && query.replace(/\D/g, "").length >= 4 && phone.replace(/\D/g, "").includes(query.replace(/\D/g, ""))) {
    bestScore = Math.max(bestScore, 0.96);
    matchedOn = phone;
  }

  if (bestScore < 0.52) return null;

  return {
    name: displayName,
    phoneNumber: phone,
    email: email || undefined,
    score: Number(bestScore.toFixed(3)),
    matchedOn,
  };
}

export async function findContactCandidates(
  query: string,
  options: { requirePhone?: boolean; requireEmail?: boolean; limit?: number } = {}
): Promise<ContactCandidate[]> {
  const contacts = await loadContacts();
  if (contacts.length === 0 || !query.trim()) return [];

  return contacts
    .filter((contact) => (!options.requirePhone || Boolean(contact.phoneNumbers?.[0]?.number)) && (!options.requireEmail || Boolean(contact.emails?.[0]?.email)))
    .map((contact) => scoreContact(query, contact))
    .filter((candidate): candidate is ContactCandidate => Boolean(candidate))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, options.limit ?? 5);
}

export async function resolveContact(
  query: string,
  options: { requirePhone?: boolean; requireEmail?: boolean } = {}
): Promise<ContactResolution> {
  const candidates = await findContactCandidates(query, { ...options, limit: 4 });
  if (candidates.length === 0) return { status: "none", query, candidates };

  const [best, second] = candidates;
  if (second && best.score < 0.93 && best.score - second.score < 0.12) {
    return { status: "ambiguous", query, candidates };
  }

  return {
    status: "single",
    query,
    contact: best,
    candidates,
    needsConfirmation: best.score < 0.93 || normalizeText(query) !== normalizeText(best.name),
  };
}

/**
 * Find a contact by fuzzy name match.
 */
export async function findContact(query: string): Promise<ResolvedContact | null> {
  const resolution = await resolveContact(query);
  if (resolution.status === "none") return null;
  return resolution.status === "single" ? resolution.contact : resolution.candidates[0];
}

/**
 * Get all contacts (for listing)
 */
export async function getAllContacts(): Promise<ResolvedContact[]> {
  const contacts = await loadContacts();
  return contacts
    .filter((c) => (c.phoneNumbers && c.phoneNumbers.length > 0) || (c.emails && c.emails.length > 0))
    .slice(0, 100)
    .map((c) => ({
      name: c.name || c.firstName || "Unknown",
      phoneNumber: c.phoneNumbers![0].number || "",
      email: c.emails?.[0]?.email || undefined,
    }));
}
