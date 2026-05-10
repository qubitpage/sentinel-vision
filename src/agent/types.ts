// Agent action types - what the AI can do for the user

export type ActionType =
  | "navigate"       // Continue vision/navigation (default)
  | "call"           // Make a phone call
  | "sms"            // Send SMS
  | "whatsapp"       // Send WhatsApp message
  | "email_read"     // Read recent emails
  | "email_send"     // Compose and send email
  | "contacts_list"  // List contacts with consent
  | "contact_lookup" // Find one contact with consent
  | "describe"       // Detailed scene description
  | "read_text"      // OCR - read text in view
  | "find_object"    // Find specific object in view
  | "time"           // Tell current time/date
  | "battery"        // Battery level
  | "weather"        // Weather info
  | "reminder"       // Set a reminder
  | "open_app"       // Open an app
  | "system_control" // Explain native accessibility requirement for full OS/app control
  | "volume"         // Adjust volume
  | "directions"     // Get walking directions to a place
  | "trip_plan"      // Plan accessible trip
  | "find_nearby"    // Find nearby places
  | "ride"           // Request Uber/Lyft
  | "conversation"   // General conversation/question
  | "unknown";

export interface AgentAction {
  type: ActionType;
  params: Record<string, string>;
  confidence: number;
  spokenResponse?: string; // What to say to user before executing
}

export interface ConversationMessage {
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: number;
}

export interface AgentState {
  isProcessing: boolean;
  currentAction: ActionType | null;
  lastAction: ActionType | null;
  conversationHistory: ConversationMessage[];
  error: string | null;
}
