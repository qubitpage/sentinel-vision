const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const outDir = path.join(root, "diagnostics", "agent-pipeline-out");
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const compileArgs = [
  "tsc",
  "src/agent/localRoute.ts",
  "src/agent/types.ts",
  "src/services/accessibilityCommands.ts",
  "--module",
  "commonjs",
  "--target",
  "es2020",
  "--skipLibCheck",
  "--outDir",
  outDir,
];

if (process.platform === "win32") {
  execFileSync(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", `npx ${compileArgs.join(" ")}`], { cwd: root, stdio: "inherit" });
} else {
  execFileSync("npx", compileArgs, { cwd: root, stdio: "inherit" });
}

const { fallbackRoute } = require(path.join(outDir, "agent", "localRoute.js"));
const { parseAccessibilityRequest } = require(path.join(outDir, "services", "accessibilityCommands.js"));

const cases = [
  ["check my email", "email_read", 0.78],
  ["to check my email", "email_read", 0.78],
  ["chick my email", "email_read", 0.78],
  ["open gmail and check emails", "email_read", 0.78],
  ["read my last email", "email_read", 0.78],
  ["read this", "read_text", 0.78],
  ["red this", "read_text", 0.78],
  ["read something", "read_text", 0.78],
  ["look around", "describe", 0.78],
  ["call mom", "call", 0.78],
  ["send email", "email_send", 0.78],
  ["compose email", "email_send", 0.78],
  ["tap accept in another app", "system_control", 0.78],
];

let failures = 0;
for (const [text, expected, minConfidence] of cases) {
  const route = fallbackRoute(text);
  const ok = route.type === expected && route.confidence >= minConfidence;
  console.log(`${ok ? "PASS" : "FAIL"} ${text} => ${route.type} confidence=${route.confidence}`);
  if (!ok) failures += 1;
}

if (failures > 0) {
  console.error(`agent-pipeline-test failed: ${failures} case(s)`);
  process.exit(1);
}

const accessibilityCases = [
  ["read this screen", "read_screen", ""],
  ["tap accept", "click_text", "accept"],
  ["press allow button", "click_text", "allow"],
  ["scroll down", "scroll_forward", ""],
  ["go back", "back", ""],
  ["type hello world", "type_text", "hello world"],
  ["open accessibility settings", "open_settings", ""],
];

for (const [text, expectedAction, expectedArgument] of accessibilityCases) {
  const command = parseAccessibilityRequest(text);
  const ok = command.action === expectedAction && command.argument === expectedArgument;
  console.log(`${ok ? "PASS" : "FAIL"} accessibility ${text} => ${command.action} argument=${command.argument}`);
  if (!ok) failures += 1;
}

if (failures > 0) {
  console.error(`agent-pipeline-test failed: ${failures} case(s)`);
  process.exit(1);
}

console.log("agent-pipeline-test passed");