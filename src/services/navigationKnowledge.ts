export type MobilityContext = {
  isMobility: boolean;
  context: string;
  query: string;
};

const MOBILITY_PATTERN = /guide|which way|walk|walking|move|room|get out|go out|outside|exit|door|obstacle|avoid|stairs|step|left|right|ahead|forward|back|cross|path|safe|unsafe|fall|chair|table|wall|floor|street|sidewalk|entrance|hallway|corridor|turn|curb|cane|blind|bus|platform|elevator|escalator|car|traffic/i;

const KNOWLEDGE_BLOCKS = [
  {
    tags: /room|door|exit|get out|inside|hallway|corridor|wall|chair|table|floor/i,
    text: [
      "Indoor room guidance: identify the nearest clear walking corridor, doorways, walls, furniture, cables, low tables, and chairs.",
      "Give one action at a time: stop, turn left/right by degrees, take one or two small steps, keep a wall on one side, or slowly pan the phone.",
      "For exits, guide toward the visible doorway only. Do not assume what is beyond the door."
    ].join(" "),
  },
  {
    tags: /street|outside|sidewalk|cross|traffic|car|curb|road|bus|platform/i,
    text: [
      "Outdoor guidance: prioritize cars, bikes, curbs, crossings, poles, uneven pavement, crowds, and stairs.",
      "Never tell the user to cross unless the crossing, curb, and immediate path are visible and safe.",
      "Use conservative language: stop, wait, or ask for a slow pan when traffic or curb details are unclear."
    ].join(" "),
  },
  {
    tags: /stairs|step|elevator|escalator|curb/i,
    text: [
      "Vertical hazards: stairs, steps, curbs, escalators, and platform edges are urgent hazards.",
      "Start with Stop when these are near the walking path. Estimate direction and distance before suggesting movement."
    ].join(" "),
  },
  {
    tags: /read|sign|label|screen|text|number|door number/i,
    text: [
      "Text reading: read visible words exactly when possible. If text is too small or blurry, ask the user to move closer or hold steady.",
      "For signs and door numbers, give location first, then read the text."
    ].join(" "),
  },
  {
    tags: /find|where is|locate|object|keys|phone|bag|bottle|chair|table|door/i,
    text: [
      "Object finding: say whether the object is visible, then give clock direction, side of frame, approximate distance, and a safe reach or walking action.",
      "If not visible, ask for a slow pan left, then right."
    ].join(" "),
  },
];

const BASE_GUIDANCE = [
  "Blind mobility baseline: be calm, fluent, and direct. Do not sound robotic.",
  "Use the camera frame only for local movement. Ignore GPS, city, weather, and stored destinations unless the user asks for far-distance directions.",
  "Safety order: urgent hazard first, then clear path, then one short next action.",
  "Use body-centered language: directly ahead, slightly left, right side, at your feet, chest height, about one meter, two small steps.",
  "If confidence is low, say so and ask the user to stop and slowly pan the phone left and right.",
  "Never invent unseen routes. For a blind user, conservative guidance is better than confident guessing."
].join(" ");

export function isMobilityCommand(text: string): boolean {
  return MOBILITY_PATTERN.test(text || "");
}

export function getMobilityContext(userQuery?: string): MobilityContext {
  const query = userQuery || "Guide me safely using the camera.";
  const matches = KNOWLEDGE_BLOCKS
    .filter((block) => block.tags.test(query))
    .map((block) => block.text);

  return {
    isMobility: isMobilityCommand(query),
    query,
    context: [BASE_GUIDANCE, ...matches].join("\n"),
  };
}

export function buildVisionPrompt(userQuery?: string): string {
  const mobility = getMobilityContext(userQuery);
  const request = mobility.isMobility
    ? "This is immediate blind mobility guidance. Use only the live camera frame."
    : "Use the live camera frame to answer the user's request.";

  return [
    request,
    "User request: " + mobility.query,
    "Relevant guidance knowledge:",
    mobility.context,
    "Response format: one short fluent English sentence, or two brief sentences only if safety needs it. If movement is needed, give exactly one next physical action, then stop.",
    "/no_think",
  ].join("\n");
}
