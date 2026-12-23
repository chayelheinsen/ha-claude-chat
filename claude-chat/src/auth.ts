import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { AuthStatus } from "./types.js";
import { safeError, safeLog } from "./redact.js";

const URL_RE = /https?:\/\/[^\s"'<>]+/i;

export function extractLoginUrl(text: string): string | null {
  const match = text.match(URL_RE);
  if (!match) {
    return null;
  }
  return match[0].replace(/[).,]+$/, "");
}

export function parseAuthStatusJson(raw: string): Partial<AuthStatus> | null {
  const trimmed = raw.trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end <= start) {
    return null;
  }
  try {
    const parsed = JSON.parse(trimmed.slice(start, end + 1)) as Record<string, unknown>;
    return {
      loggedIn: Boolean(parsed.loggedIn ?? parsed.logged_in),
      authMethod:
        typeof parsed.authMethod === "string"
          ? parsed.authMethod
          : typeof parsed.auth_method === "string"
            ? parsed.auth_method
            : null,
      email: typeof parsed.email === "string" ? parsed.email : null,
      subscriptionType:
        typeof parsed.subscriptionType === "string"
          ? parsed.subscriptionType
          : typeof parsed.subscription_type === "string"
            ? parsed.subscription_type
            : null,
    };
  } catch {
    return null;
  }
}

function credentialsExist(homeDir: string): boolean {
  return existsSync(join(homeDir, ".claude", ".credentials.json"));
}

export class AuthManager {
  private loginProc: ChildProcessWithoutNullStreams | null = null;
  private loginUrl: string | null = null;
  private loginError: string | null = null;
  private loginBuffer = "";
  private listeners = new Set<(status: AuthStatus) => void>();

  constructor(
    private readonly claudeBin: string,
    private readonly homeDir: string,
    private readonly extraEnv: NodeJS.ProcessEnv = {},
  ) {}

  onChange(listener: (status: AuthStatus) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async status(): Promise<AuthStatus> {
    const cli = await this.queryCliStatus();
    const envToken = Boolean((process.env.CLAUDE_CODE_OAUTH_TOKEN ?? "").trim());
    const loggedIn = Boolean(cli?.loggedIn) || envToken || credentialsExist(this.homeDir);
    return {
      loggedIn,
      authMethod: cli?.authMethod ?? (envToken ? "oauth_token" : loggedIn ? "claude.ai" : null),
      email: cli?.email ?? null,
      subscriptionType: cli?.subscriptionType ?? null,
      loginInProgress: this.loginProc !== null,
      loginUrl: this.loginUrl,
      loginError: this.loginError,
    };
  }

  async startLogin(): Promise<AuthStatus> {
    this.cancelLogin();
    this.loginError = null;
    this.loginUrl = null;
    this.loginBuffer = "";

    const child = spawn(this.claudeBin, ["auth", "login"], {
      env: this.childEnv(),
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.loginProc = child;

    const onChunk = (chunk: Buffer) => {
      const text = chunk.toString("utf8");
      this.loginBuffer += text;
      const url = extractLoginUrl(this.loginBuffer);
      if (url && url !== this.loginUrl) {
        this.loginUrl = url;
        void this.emit();
      }
    };
    child.stdout.on("data", onChunk);
    child.stderr.on("data", onChunk);

    child.on("error", (error) => {
      this.loginError = error.message;
      this.loginProc = null;
      void this.emit();
    });

    child.on("exit", (code) => {
      this.loginProc = null;
      if (code && code !== 0 && !this.loginError) {
        this.loginError = "Claude login did not complete. Try Sign in again.";
      }
      if (code === 0) {
        this.loginUrl = null;
        this.loginError = null;
      }
      void this.emit();
    });

    const started = Date.now();
    while (!this.loginUrl && this.loginProc && Date.now() - started < 15000) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    if (!this.loginUrl && this.loginProc) {
      safeLog("Claude login started; waiting for the OAuth URL.");
    }
    return this.status();
  }

  async submitCode(code: string): Promise<AuthStatus> {
    const trimmed = code.trim();
    if (!trimmed) {
      this.loginError = "Paste the login code first.";
      return this.status();
    }
    if (!this.loginProc || !this.loginProc.stdin.writable) {
      this.loginError = "No login is in progress. Tap Sign in first.";
      return this.status();
    }
    this.loginError = null;
    this.loginProc.stdin.write(`${trimmed}\n`);
    const started = Date.now();
    while (this.loginProc && Date.now() - started < 20000) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const status = await this.status();
    if (!status.loggedIn && !this.loginProc) {
      this.loginError = this.loginError ?? "Login failed. Check the code and try again.";
    }
    return this.status();
  }

  cancelLogin(): void {
    if (this.loginProc) {
      this.loginProc.kill("SIGTERM");
      this.loginProc = null;
    }
    this.loginUrl = null;
  }

  private async queryCliStatus(): Promise<Partial<AuthStatus> | null> {
    return new Promise((resolve) => {
      const child = spawn(this.claudeBin, ["auth", "status"], {
        env: this.childEnv(),
        stdio: ["ignore", "pipe", "pipe"],
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk) => {
        stdout += chunk.toString("utf8");
      });
      child.stderr.on("data", (chunk) => {
        stderr += chunk.toString("utf8");
      });
      child.on("error", (error) => {
        safeError(`Unable to run claude auth status: ${error.message}`);
        resolve(null);
      });
      child.on("exit", () => {
        resolve(parseAuthStatusJson(stdout) ?? parseAuthStatusJson(stderr));
      });
    });
  }

  private childEnv(): NodeJS.ProcessEnv {
    return {
      ...process.env,
      ...this.extraEnv,
      HOME: this.homeDir,
    };
  }

  private async emit(): Promise<void> {
    const status = await this.status();
    for (const listener of this.listeners) {
      listener(status);
    }
  }
}
