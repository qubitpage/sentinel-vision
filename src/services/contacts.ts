import * as Contacts from "expo-contacts";

export interface ResolvedContact {
  name: string;
  phoneNumber: string;
  email?: string;
}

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

/**
 * Find a contact by fuzzy name match
 */
export async function findContact(query: string): Promise<ResolvedContact | null> {
  const contacts = await loadContacts();
  if (contacts.length === 0) return null;

  const lower = query.toLowerCase().trim();

  // Exact name match first
  let match = contacts.find(
    (c) => c.name?.toLowerCase() === lower
  );

  // Partial match (first name or last name)
  if (!match) {
    match = contacts.find(
      (c) =>
        c.firstName?.toLowerCase() === lower ||
        c.lastName?.toLowerCase() === lower
    );
  }

  // Contains match
  if (!match) {
    match = contacts.find(
      (c) =>
        c.name?.toLowerCase().includes(lower) ||
        lower.includes(c.firstName?.toLowerCase() || "___")
    );
  }

  if (!match) return null;

  const phone = match.phoneNumbers?.[0]?.number || "";
  const email = match.emails?.[0]?.email || "";

  return {
    name: match.name || match.firstName || query,
    phoneNumber: phone,
    email: email || undefined,
  };
}

/**
 * Get all contacts (for listing)
 */
export async function getAllContacts(): Promise<ResolvedContact[]> {
  const contacts = await loadContacts();
  return contacts
    .filter((c) => c.phoneNumbers && c.phoneNumbers.length > 0)
    .slice(0, 100)
    .map((c) => ({
      name: c.name || c.firstName || "Unknown",
      phoneNumber: c.phoneNumbers![0].number || "",
      email: c.emails?.[0]?.email || undefined,
    }));
}
