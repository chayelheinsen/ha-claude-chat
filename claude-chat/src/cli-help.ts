import { spawn } from "node:child_process";

export interface ClaudeCliCapabilities {
  permissionPromptsHost: boolean;
  permissionPromptTool: boolean;
  includePartialMessages: boolean;
  appendSystemPrompt: boolean;
  permissionModeAuto: boolean;
}

export const DEFAULT_PERMISSION_MODE = "auto";

export function helpSupportsAutoMode(help: string): boolean {
  if (!help.trim()) {
    return true;
  }
  if (!help.includes("--permission-mode")) {
    return true;
  }
  return /(?:^|[\s,"'|])auto(?:$|[\s,"'|)])/m.test(help);
}

export function resolvePermissionMode(help: string, requested = DEFAULT_PERMISSION_MODE): string {
  if (requested === "auto" && !helpSupportsAutoMode(help)) {
    if (/\bmanual\b/.test(help)) {
      return "manual";
    }
    return "default";
  }
  return requested;
}

export async function detectClaudeCapabilities(
  claudeBin: string,
  env: NodeJS.ProcessEnv,
): Promise<ClaudeCliCapabilities> {
  const help = await readHelp(claudeBin, env);
  return {
    permissionPromptsHost: help.includes("--permission-prompts"),
    permissionPromptTool: help.includes("--permission-prompt-tool"),
    includePartialMessages: help.includes("--include-partial-messages"),
    appendSystemPrompt: help.includes("--append-system-prompt"),
    permissionModeAuto: helpSupportsAutoMode(help),
  };
}

function readHelp(claudeBin: string, env: NodeJS.ProcessEnv): Promise<string> {
  return new Promise((resolve) => {
    const child = spawn(claudeBin, ["--help"], {
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    child.stdout.on("data", (chunk) => {
      out += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk) => {
      out += chunk.toString("utf8");
    });
    child.on("error", () => resolve(""));
    child.on("exit", () => resolve(out));
  });
}

export function buildClaudeArgs(options: {
  permissionMode: string;
  model?: string;
  resumeId?: string | null;
  workingDir: string;
  capabilities: ClaudeCliCapabilities;
  systemPrompt?: string;
}): string[] {
  const permissionMode =
    options.permissionMode === "auto" && options.capabilities.permissionModeAuto === false
      ? "default"
      : options.permissionMode || DEFAULT_PERMISSION_MODE;
  const args = [
    "-p",
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--verbose",
    "--permission-mode",
    permissionMode,
  ];
  if (options.capabilities.includePartialMessages) {
    args.push("--include-partial-messages");
  }
  if (options.capabilities.permissionPromptsHost) {
    args.push("--permission-prompts", "host");
  } else if (options.capabilities.permissionPromptTool) {
    args.push("--permission-prompt-tool", "stdio");
  }
  if (options.model) {
    args.push("--model", options.model);
  }
  if (options.resumeId) {
    args.push("--resume", options.resumeId);
  }
  if (options.systemPrompt && options.capabilities.appendSystemPrompt) {
    args.push("--append-system-prompt", options.systemPrompt);
  }
  return args;
}

export const HA_SYSTEM_PROMPT = [
  "You are Claude Code running inside a Home Assistant app.",
  "Home Assistant configuration is mounted at /homeassistant.",
  "Shared files are at /share, media at /media, backups at /backup (read-only), and TLS material at /ssl (read-only).",
  "The Supervisor API is at http://supervisor and the Home Assistant Core API is at http://supervisor/core/api.",
  "Authenticate those HTTP calls with Authorization: Bearer $SUPERVISOR_TOKEN.",
  "Prefer reading real files and APIs over guessing. Be concise and phone-friendly.",
].join(" ");
