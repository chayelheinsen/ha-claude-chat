import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { JsonlParser, encodeJsonl } from "./jsonl.js";
import {
  interruptPayload,
  parseClaudeEvent,
  permissionAllowPayload,
  permissionDenyPayload,
  setPermissionModePayload,
  userTurnPayload,
  type ParsedStreamEvent,
} from "./stream.js";
import { buildClaudeArgs, type ClaudeCliCapabilities } from "./cli-help.js";
import { safeError, safeLog } from "./redact.js";

export interface ClaudeProcessOptions {
  claudeBin: string;
  cwd: string;
  homeDir: string;
  permissionMode: string;
  model?: string;
  resumeId?: string | null;
  capabilities: ClaudeCliCapabilities;
  systemPrompt?: string;
}

export class ClaudeProcess {
  private child: ChildProcessWithoutNullStreams | null = null;
  private parser = new JsonlParser();
  private pendingPermissions = new Map<string, unknown>();
  private closed = false;
  private abortTimer: ReturnType<typeof setTimeout> | null = null;
  private interruptPending = false;

  constructor(
    private readonly options: ClaudeProcessOptions,
    private readonly onEvents: (events: ParsedStreamEvent[]) => void,
    private readonly onExit: (code: number | null) => void,
  ) {}

  get running(): boolean {
    return this.child !== null && !this.closed;
  }

  start(): void {
    if (this.child) {
      return;
    }
    const args = buildClaudeArgs({
      permissionMode: this.options.permissionMode,
      model: this.options.model,
      resumeId: this.options.resumeId,
      workingDir: this.options.cwd,
      capabilities: this.options.capabilities,
      systemPrompt: this.options.systemPrompt,
    });
    safeLog(`Starting Claude Code (${args.filter((arg) => !arg.includes(" ")).join(" ")})`);
    const child = spawn(this.options.claudeBin, args, {
      cwd: this.options.cwd,
      env: {
        ...process.env,
        HOME: this.options.homeDir,
      },
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.child = child;
    this.closed = false;

    child.stdout.on("data", (chunk: Buffer) => {
      const events = this.parser.push(chunk.toString("utf8")).flatMap((item) => parseClaudeEvent(item));
      this.capturePermissions(events);
      this.noteTurnEvents(events);
      if (events.length) {
        this.onEvents(events);
      }
    });
    child.stderr.on("data", (chunk: Buffer) => {
      const text = chunk.toString("utf8").trim();
      if (text) {
        safeError(`claude: ${text}`);
      }
    });
    child.on("error", (error) => {
      safeError(`Failed to start claude: ${error.message}`);
      this.onEvents([{ kind: "result", isError: true, resultText: error.message }]);
    });
    child.on("exit", (code) => {
      const leftover = this.parser.flush().flatMap((item) => parseClaudeEvent(item));
      if (leftover.length) {
        this.onEvents(leftover);
      }
      this.child = null;
      this.closed = true;
      this.clearAbortTimer();
      this.onExit(code);
    });
  }

  sendUser(text: string): void {
    this.clearAbortTimer();
    this.interruptPending = false;
    this.write(userTurnPayload(text));
  }

  answerPermission(requestId: string, behavior: "allow" | "deny"): boolean {
    if (!this.pendingPermissions.has(requestId)) {
      return false;
    }
    const input = this.pendingPermissions.get(requestId);
    this.pendingPermissions.delete(requestId);
    if (behavior === "allow") {
      this.write(permissionAllowPayload(requestId, input));
    } else {
      this.write(permissionDenyPayload(requestId));
    }
    return true;
  }

  setPermissionMode(mode: string): void {
    this.options.permissionMode = mode;
    if (this.running) {
      this.write(setPermissionModePayload(randomUUID(), mode));
    }
  }

  abort(): void {
    for (const requestId of [...this.pendingPermissions.keys()]) {
      this.answerPermission(requestId, "deny");
    }
    if (!this.running) {
      return;
    }
    this.interruptPending = true;
    this.write(interruptPayload(randomUUID()));
    this.clearAbortTimer();
    this.abortTimer = setTimeout(() => {
      if (this.child && !this.closed) {
        this.child.kill("SIGINT");
      }
    }, 1500);
  }

  cancelAbortFallback(): void {
    this.clearAbortTimer();
    this.interruptPending = false;
  }

  stop(): void {
    this.closed = true;
    this.clearAbortTimer();
    if (this.child) {
      this.child.kill("SIGTERM");
      this.child = null;
    }
  }

  pendingPermissionInput(requestId: string): unknown {
    return this.pendingPermissions.get(requestId);
  }

  private capturePermissions(events: ParsedStreamEvent[]): void {
    for (const event of events) {
      if (event.kind === "permission" && event.requestId) {
        this.pendingPermissions.set(event.requestId, event.toolInput ?? {});
      }
    }
  }

  private noteTurnEvents(events: ParsedStreamEvent[]): void {
    for (const event of events) {
      if (event.kind === "init") {
        // Later turns can acknowledge an interrupt that arrived before init and then ignore it.
        if (this.interruptPending && this.running) {
          this.write(interruptPayload(randomUUID()));
        }
      } else if (event.kind === "result") {
        this.cancelAbortFallback();
      }
    }
  }

  private clearAbortTimer(): void {
    if (this.abortTimer) {
      clearTimeout(this.abortTimer);
      this.abortTimer = null;
    }
  }

  private write(payload: unknown): void {
    if (!this.child || !this.child.stdin.writable) {
      throw new Error("Claude Code is not running");
    }
    this.child.stdin.write(encodeJsonl(payload));
  }
}
