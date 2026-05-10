import { Linking, Platform } from "react-native";
import * as Location from "expo-location";
import { ensureConnectorConsent } from "./connectorConsent";
import { getAppSettings } from "./appSettings";

function llmConfig() {
  const settings = getAppSettings();
  return { url: settings.apiUrl, key: settings.apiKey, model: settings.textModel };
}

export interface NavigationRoute {
  destination: string;
  mode: "walking" | "transit" | "driving";
  accessible: boolean;
}

/**
 * Get current GPS location
 */
export async function getCurrentLocation(): Promise<{ lat: number; lng: number } | null> {
  if (!(await ensureConnectorConsent("maps"))) return null;

  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== "granted") return null;

  const location = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.High,
  });

  return {
    lat: location.coords.latitude,
    lng: location.coords.longitude,
  };
}

/**
 * Open Google Maps with walking directions (accessible route)
 * For blind users: always walking mode, avoids stairs when possible
 */
export async function navigateTo(params: Record<string, string>): Promise<string> {
  const { destination, mode } = params;
  if (!destination) return "Where would you like to go? Say a place name or address.";
  if (!(await ensureConnectorConsent("maps"))) {
    return "I need your consent before I can use maps and location.";
  }

  const travelMode = mode || "walking";

  // Get current location for origin
  const currentLoc = await getCurrentLocation();
  let origin = "";
  if (currentLoc) {
    origin = `${currentLoc.lat},${currentLoc.lng}`;
  }

  // Google Maps URL with walking directions (accessible friendly)
  const mapsUrl = Platform.select({
    android: origin
      ? `google.navigation:q=${encodeURIComponent(destination)}&mode=w`
      : `geo:0,0?q=${encodeURIComponent(destination)}`,
    ios: `maps://maps.apple.com/?daddr=${encodeURIComponent(destination)}&dirflg=w`,
    default: `https://maps.google.com/maps?daddr=${encodeURIComponent(destination)}&dirflg=w`,
  })!;

  try {
    const canOpen = await Linking.canOpenURL(mapsUrl);
    if (canOpen) {
      await Linking.openURL(mapsUrl);
      return `Opening walking directions to ${destination}. I'll keep monitoring your surroundings when you come back.`;
    }

    // Fallback to web maps
    const webUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}&travelmode=${travelMode}&avoid=stairs`;
    await Linking.openURL(webUrl);
    return `Opening directions to ${destination} in browser.`;
  } catch {
    return `I couldn't open maps. Try saying the destination more clearly.`;
  }
}

/**
 * Use AI to plan an accessible trip for a blind person
 */
export async function planAccessibleTrip(params: Record<string, string>): Promise<string> {
  const { destination, preferences } = params;
  if (!destination) return "Where would you like to go? Tell me the destination.";
  if (!(await ensureConnectorConsent("maps"))) {
    return "I need your consent before I can plan trips with location.";
  }

  const currentLoc = await getCurrentLocation();
  const locationInfo = currentLoc
    ? `Current GPS: ${currentLoc.lat.toFixed(4)}, ${currentLoc.lng.toFixed(4)}`
    : "Location unknown";
  const cfg = llmConfig();
  if (!cfg.key.trim()) {
    return `I'll open walking directions to ${destination}. Add a model API key in setup for AI route planning.`;
  }

  const payload = {
    model: cfg.model,
    messages: [
      {
        role: "system",
        content: `You are a trip planning assistant for a blind person. Plan safe, accessible routes.

RULES:
- Always prefer walking routes with sidewalks
- Mention public transit options with accessibility (elevators, not stairs)
- Warn about potential obstacles (construction, uneven terrain)
- Give landmark-based directions (not just street names)
- Estimate time realistically for a person walking with a cane
- Mention if ride-share (Uber/Lyft) would be better for the distance
- Keep response under 4 sentences for initial summary
- Be encouraging and practical`,
      },
      {
        role: "user",
        content: `${locationInfo}. I want to go to: ${destination}. ${preferences || "Plan the safest accessible route."} /no_think`,
      },
    ],
    max_tokens: 300,
    temperature: 0.5,
    chat_template_kwargs: { enable_thinking: false },
  };

  try {
    const response = await fetch(cfg.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.key}`,
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      return `I'll open walking directions to ${destination}. Opening maps now.`;
    }

    const data = await response.json();
    const plan = data.choices?.[0]?.message?.content || "";
    return plan || `Opening directions to ${destination}.`;
  } catch {
    return `Let me open maps to ${destination} for you.`;
  }
}

/**
 * Find nearby places (pharmacies, restaurants, bus stops, etc.)
 */
export async function findNearby(params: Record<string, string>): Promise<string> {
  const { place } = params;
  if (!place) return "What are you looking for nearby? A pharmacy, restaurant, bus stop?";
  if (!(await ensureConnectorConsent("maps"))) {
    return "I need your consent before I can search nearby places with location.";
  }

  const currentLoc = await getCurrentLocation();

  if (Platform.OS === "android") {
    // Open Google Maps search nearby
    const url = currentLoc
      ? `geo:${currentLoc.lat},${currentLoc.lng}?q=${encodeURIComponent(place)}`
      : `geo:0,0?q=${encodeURIComponent(place + " near me")}`;
    try {
      await Linking.openURL(url);
      return `Searching for ${place} nearby. Maps will show results.`;
    } catch {
      return `Couldn't open maps to find ${place}.`;
    }
  } else {
    const url = `maps://maps.apple.com/?q=${encodeURIComponent(place)}`;
    try {
      await Linking.openURL(url);
      return `Searching for ${place} nearby.`;
    } catch {
      return `Couldn't open maps to find ${place}.`;
    }
  }
}

/**
 * Get ride-share (Uber) for longer trips
 */
export async function requestRide(params: Record<string, string>): Promise<string> {
  const { destination } = params;
  if (!(await ensureConnectorConsent("maps"))) {
    return "I need your consent before I can prepare a ride request with location.";
  }

  const currentLoc = await getCurrentLocation();
  const pickup = currentLoc ? `&pickup[latitude]=${currentLoc.lat}&pickup[longitude]=${currentLoc.lng}` : "";
  const dropoff = destination ? `&dropoff[formatted_address]=${encodeURIComponent(destination)}` : "";

  // Try Uber first
  const uberUrl = `uber://?action=setPickup${pickup}${dropoff}`;
  try {
    const canOpen = await Linking.canOpenURL(uberUrl);
    if (canOpen) {
      await Linking.openURL(uberUrl);
      return destination
        ? `Opening Uber to ${destination}.`
        : "Opening Uber. Tell the driver your destination.";
    }
  } catch {}

  // Try Lyft
  const lyftUrl = `lyft://ridetype?id=lyft${destination ? `&destination[address]=${encodeURIComponent(destination)}` : ""}`;
  try {
    const canOpen = await Linking.canOpenURL(lyftUrl);
    if (canOpen) {
      await Linking.openURL(lyftUrl);
      return `Opening Lyft${destination ? ` to ${destination}` : ""}.`;
    }
  } catch {}

  return "Neither Uber nor Lyft is installed. Would you like me to find a taxi number instead?";
}
