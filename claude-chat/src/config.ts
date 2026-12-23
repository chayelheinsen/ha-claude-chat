import { readFileSync, existsSync } from "node:fs";
import type { AppOptions, PermissionMode } from "./types.js";

const PERMISSION_MODES: PermissionMode[] = ["default", "acceptEdits", "plan"];

export interface RuntimeConfig {
  port: number;
  dataDir: string;
  homeDir: string;
  claudeBin: string;
  optionsPath: string;
  publicDir: string;
  options: AppOptions;
}

function asPermissionMode(value: unknown): PermissionMode {
  if (typeof value === "string" && PERMISSION_MODES.includes(value as PermissionMode)) {
    return value as PermissionMode;
  }
  return "default";
}

function readOptionsFile(path: string): Record<string, unknown> {
  if (!existsSync(path)) {
    return {};
  }
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
    if (parsed && typeof parsed === "object") {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return {};
  }
  return {};
}

export function loadConfig(overrides: Partial<RuntimeConfig> = {}): RuntimeConfig {
  const dataDir = overrides.dataDir ?? process.env.CLAUDE_CHAT_DATA_DIR ?? process.env.DATA_DIR ?? "/data";
  const optionsPath =
    overrides.optionsPath ?? process.env.OPTIONS_FILE ?? `${dataDir}/options.json`;
  const fileOptions = readOptionsFile(optionsPath);

  const oauthFromFile =
    typeof fileOptions.oauth_token === "string" ? fileOptions.oauth_token.trim() : "";
  const oauthFromEnv = (process.env.CLAUDE_CODE_OAUTH_TOKEN ?? "").trim();

  const workingDir =
    (typeof fileOptions.working_dir === "string" && fileOptions.working_dir.trim()) ||
    process.env.CLAUDE_CHAT_WORKING_DIR ||
    "/homeassistant";

  const defaultModel =
    (typeof fileOptions.default_model === "string" && fileOptions.default_model.trim()) ||
    process.env.CLAUDE_CHAT_DEFAULT_MODEL ||
    "";

  const permissionMode = asPermissionMode(
    fileOptions.permission_mode ?? process.env.CLAUDE_CHAT_PERMISSION_MODE ?? "default",
  );

  const options: AppOptions = {
    oauthToken: oauthFromFile || oauthFromEnv,
    workingDir,
    defaultModel,
    permissionMode,
    ...overrides.options,
  };

  return {
    port: overrides.port ?? Number(process.env.PORT ?? 8099),
    dataDir,
    homeDir: overrides.homeDir ?? process.env.HOME ?? `${dataDir}/home`,
    claudeBin: overrides.claudeBin ?? process.env.CLAUDE_BIN ?? "claude",
    optionsPath,
    publicDir: overrides.publicDir ?? process.env.PUBLIC_DIR ?? "",
    options,
  };
}

export function applyAuthEnv(options: AppOptions): void {
  if (options.oauthToken) {
    process.env.CLAUDE_CODE_OAUTH_TOKEN = options.oauthToken;
  }
}
