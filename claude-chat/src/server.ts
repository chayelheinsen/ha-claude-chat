import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { WebSocketServer, type WebSocket } from "ws";
import { applyAuthEnv, loadConfig, type RuntimeConfig } from "./config.js";
import { injectBaseHref, requestPath } from "./ingress.js";
import { SessionStore } from "./sessions.js";
import { AuthManager } from "./auth.js";
import { ClaudeProcess } from "./claude-process.js";
import { detectClaudeCapabilities, HA_SYSTEM_PROMPT, type ClaudeCliCapabilities } from "./cli-help.js";
import { summarizeTool, type ParsedStreamEvent } from "./stream.js";
import { safeError, safeLog } from "./redact.js";
import type {
  ChatMessage,
  ClientEvent,
  PermissionMode,
  ServerEvent,
  SessionRecord,
  ToolCard,
} from "./types.js";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
  ".ico": "image/x-icon",
};

export interface ChatServer {
  config: RuntimeConfig;
  store: SessionStore;
  auth: AuthManager;
  listen: () => Promise<number>;
  close: () => Promise<void>;
  port: () => number;
}

interface TurnState {
  sessionId: string;
  assistantId: string;
  process: ClaudeProcess;
}

export async function createChatServer(overrides: Partial<RuntimeConfig> = {}): Promise<ChatServer> {
  const config = loadConfig(overrides);
  applyAuthEnv(config.options);
  mkdirSync(config.dataDir, { recursive: true });
  mkdirSync(config.homeDir, { recursive: true });

  const here = fileURLToPath(new URL(".", import.meta.url));
  const publicDir =
    config.publicDir ||
    [join(here, "public"), join(here, "..", "public")].find((dir) => existsSync(join(dir, "index.html"))) ||
    join(here, "public");
  const store = new SessionStore(join(config.dataDir, "sessions.json"));
  const auth = new AuthManager(config.claudeBin, config.homeDir);
  let permissionMode: PermissionMode = config.options.permissionMode;
  let capabilities: ClaudeCliCapabilities = {
    permissionPromptsHost: true,
    permissionPromptTool: true,
    includePartialMessages: true,
    appendSystemPrompt: true,
  };
  try {
    capabilities = await detectClaudeCapabilities(config.claudeBin, {
      ...process.env,
      HOME: config.homeDir,
    });
  } catch (error) {
    safeError(`Could not inspect claude --help: ${(error as Error).message}`);
  }

  const sockets = new Set<WebSocket>();
  let turn: TurnState | null = null;
  const processes = new Map<string, ClaudeProcess>();

  const broadcast = (event: ServerEvent) => {
    const payload = JSON.stringify(event);
    for (const socket of sockets) {
      if (socket.readyState === socket.OPEN) {
        socket.send(payload);
      }
    }
  };

  const snapshot = async (): Promise<ServerEvent> => {
    const authStatus = await auth.status();
    const active = store.getActive();
    return {
      type: "state",
      sessions: store.list(),
      activeSessionId: store.getActiveId(),
      session: active,
      auth: authStatus,
      permissionMode,
      streaming: turn !== null,
      workingDir: config.options.workingDir,
    };
  };

  auth.onChange((status) => broadcast({ type: "auth", auth: status }));

  const ensureAssistant = (session: SessionRecord): ChatMessage => {
    const last = session.messages[session.messages.length - 1];
    if (last && last.role === "assistant" && turn?.assistantId === last.id) {
      return last;
    }
    const message: ChatMessage = {
      id: randomUUID(),
      role: "assistant",
      text: "",
      thinking: "",
      tools: [],
      createdAt: new Date().toISOString(),
    };
    store.appendMessage(session.id, message);
    return message;
  };

  const upsertTool = (sessionId: string, messageId: string, tool: ToolCard) => {
    store.updateMessage(sessionId, messageId, (message) => {
      const tools = message.tools ?? [];
      const index = tools.findIndex((item) => item.id === tool.id);
      if (index >= 0) {
        tools[index] = { ...tools[index], ...tool };
      } else {
        tools.push(tool);
      }
      message.tools = tools;
    });
  };

  const handleClaudeEvents = (sessionId: string, events: ParsedStreamEvent[]) => {
    const session = store.get(sessionId);
    if (!session || !turn || turn.sessionId !== sessionId) {
      for (const event of events) {
        if (event.kind === "init" && event.sessionId) {
          store.setClaudeSessionId(sessionId, event.sessionId);
        }
      }
      return;
    }
    const assistant = ensureAssistant(session);
    for (const event of events) {
      if (event.kind === "init" && event.sessionId) {
        store.setClaudeSessionId(sessionId, event.sessionId);
      } else if (event.kind === "text_delta" && event.text) {
        store.updateMessage(sessionId, assistant.id, (message) => {
          message.text += event.text;
        });
        broadcast({ type: "delta", sessionId, messageId: assistant.id, text: event.text });
      } else if (event.kind === "thinking_delta" && event.text) {
        store.updateMessage(sessionId, assistant.id, (message) => {
          message.thinking = `${message.thinking ?? ""}${event.text}`;
        });
        broadcast({ type: "thinking", sessionId, messageId: assistant.id, text: event.text });
      } else if (event.kind === "assistant" && event.text) {
        store.updateMessage(sessionId, assistant.id, (message) => {
          if (!message.text) {
            message.text = event.text ?? "";
          } else if (!message.text.includes(event.text ?? "")) {
            message.text = event.text ?? message.text;
          }
        });
      } else if (event.kind === "tool_use" && event.toolId) {
        const tool: ToolCard = {
          id: event.toolId,
          name: event.toolName ?? "Tool",
          summary: summarizeTool(event.toolName ?? "Tool", event.toolInput),
          input: event.toolInput ?? {},
          status: "running",
        };
        upsertTool(sessionId, assistant.id, tool);
        broadcast({ type: "tool_use", sessionId, messageId: assistant.id, tool });
      } else if (event.kind === "tool_result" && event.toolId) {
        const existing = store
          .get(sessionId)
          ?.messages.find((message) => message.id === assistant.id)
          ?.tools?.find((tool) => tool.id === event.toolId);
        const tool: ToolCard = {
          id: event.toolId,
          name: existing?.name ?? "Tool",
          summary: existing?.summary ?? "Tool",
          input: existing?.input ?? {},
          output: event.toolOutput ?? "",
          isError: event.isError,
          status: event.isError ? "error" : "done",
        };
        upsertTool(sessionId, assistant.id, tool);
        broadcast({ type: "tool_result", sessionId, messageId: assistant.id, tool });
      } else if (event.kind === "permission" && event.requestId) {
        const permission = {
          requestId: event.requestId,
          toolName: event.toolName ?? "Tool",
          description: event.description ?? "Claude wants to use a tool.",
          input: event.toolInput ?? {},
          status: "pending" as const,
        };
        store.updateMessage(sessionId, assistant.id, (message) => {
          message.permission = permission;
        });
        broadcast({
          type: "permission_request",
          sessionId,
          messageId: assistant.id,
          permission,
        });
      } else if (event.kind === "status" && event.text) {
        broadcast({ type: "status", sessionId, text: event.text });
      } else if (event.kind === "result") {
        const latest = store.get(sessionId);
        if (latest) {
          const current = latest.messages.find((message) => message.id === assistant.id);
          if (current && !current.text && event.resultText) {
            store.updateMessage(sessionId, assistant.id, (message) => {
              message.text = event.resultText ?? "";
            });
          }
        }
        const finished = store.get(sessionId);
        turn = null;
        if (finished) {
          broadcast({
            type: "turn_end",
            sessionId,
            session: finished,
            error: event.isError ? event.resultText || "Claude returned an error" : undefined,
          });
        }
      }
    }
  };

  const getProcess = (session: SessionRecord): ClaudeProcess => {
    const existing = processes.get(session.id);
    if (existing?.running) {
      return existing;
    }
    const cwd = existsSync(config.options.workingDir) ? config.options.workingDir : process.cwd();
    const proc = new ClaudeProcess(
      {
        claudeBin: config.claudeBin,
        cwd,
        homeDir: config.homeDir,
        permissionMode,
        model: config.options.defaultModel || undefined,
        resumeId: session.claudeSessionId,
        capabilities,
        systemPrompt: HA_SYSTEM_PROMPT,
      },
      (events) => handleClaudeEvents(session.id, events),
      () => {
        processes.delete(session.id);
        if (turn?.sessionId === session.id) {
          const finished = store.get(session.id);
          turn = null;
          if (finished) {
            broadcast({ type: "turn_end", sessionId: session.id, session: finished });
          }
        }
      },
    );
    proc.start();
    processes.set(session.id, proc);
    return proc;
  };

  const sendMessage = async (sessionId: string | undefined, text: string) => {
    const trimmed = text.trim();
    if (!trimmed) {
      return;
    }
    if (turn) {
      broadcast({ type: "error", message: "Wait for the current reply to finish, or tap Stop." });
      return;
    }
    const authStatus = await auth.status();
    if (!authStatus.loggedIn) {
      broadcast({ type: "error", message: "Sign in with your Claude subscription first." });
      return;
    }
    let session = sessionId ? store.get(sessionId) : store.getActive();
    if (!session) {
      session = store.create();
    }
    store.setActive(session.id);
    store.appendMessage(session.id, {
      id: randomUUID(),
      role: "user",
      text: trimmed,
      createdAt: new Date().toISOString(),
    });
    const assistant: ChatMessage = {
      id: randomUUID(),
      role: "assistant",
      text: "",
      thinking: "",
      tools: [],
      createdAt: new Date().toISOString(),
    };
    store.appendMessage(session.id, assistant);
    const proc = getProcess(session);
    turn = { sessionId: session.id, assistantId: assistant.id, process: proc };
    broadcast({
      type: "session",
      session: store.get(session.id)!,
      sessions: store.list(),
    });
    try {
      proc.sendUser(trimmed);
    } catch (error) {
      turn = null;
      broadcast({ type: "error", message: (error as Error).message });
    }
  };

  const handleClientEvent = async (event: ClientEvent) => {
    switch (event.type) {
      case "hello":
        broadcast(await snapshot());
        break;
      case "send":
        await sendMessage(event.sessionId, event.text);
        break;
      case "abort": {
        if (turn) {
          turn.process.abort();
        }
        break;
      }
      case "permission": {
        if (!turn) {
          break;
        }
        const ok = turn.process.answerPermission(event.requestId, event.behavior);
        if (ok) {
          store.updateMessage(turn.sessionId, turn.assistantId, (message) => {
            if (message.permission?.requestId === event.requestId) {
              message.permission.status = event.behavior === "allow" ? "allowed" : "denied";
            }
          });
          const session = store.get(turn.sessionId);
          if (session) {
            broadcast({ type: "session", session, sessions: store.list() });
          }
        }
        break;
      }
      case "set_permission_mode":
        permissionMode = event.mode;
        for (const proc of processes.values()) {
          proc.setPermissionMode(event.mode);
        }
        broadcast(await snapshot());
        break;
      case "switch_session": {
        const session = store.setActive(event.sessionId);
        if (session) {
          broadcast({ type: "session", session, sessions: store.list() });
        }
        break;
      }
      case "new_session": {
        const session = store.create();
        broadcast({ type: "session", session, sessions: store.list() });
        break;
      }
      case "rename_session": {
        const session = store.rename(event.sessionId, event.title);
        if (session) {
          broadcast({ type: "session", session, sessions: store.list() });
        }
        break;
      }
      case "delete_session": {
        processes.get(event.sessionId)?.stop();
        processes.delete(event.sessionId);
        store.delete(event.sessionId);
        broadcast(await snapshot());
        break;
      }
      default:
        break;
    }
  };

  const server = createServer(async (req, res) => {
    try {
      await handleHttp(req, res);
    } catch (error) {
      safeError(`HTTP error: ${(error as Error).message}`);
      if (!res.headersSent) {
        json(res, 500, { error: "Internal server error" });
      }
    }
  });

  const wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", (req, socket, head) => {
    const { path } = requestPath(req);
    if (path !== "/api/ws" && path !== "/ws") {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  });

  wss.on("connection", (ws) => {
    sockets.add(ws);
    void snapshot().then((state) => ws.send(JSON.stringify(state)));
    ws.on("message", (data) => {
      try {
        const event = JSON.parse(String(data)) as ClientEvent;
        void handleClientEvent(event);
      } catch {
        ws.send(JSON.stringify({ type: "error", message: "Invalid message" }));
      }
    });
    ws.on("close", () => sockets.delete(ws));
  });

  async function handleHttp(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const { path, prefix } = requestPath(req);
    const method = req.method ?? "GET";

    if (path === "/health") {
      json(res, 200, { ok: true });
      return;
    }

    if (path === "/api/status" && method === "GET") {
      json(res, 200, await snapshot());
      return;
    }

    if (path === "/api/auth" && method === "GET") {
      json(res, 200, await auth.status());
      return;
    }

    if (path === "/api/auth/login" && method === "POST") {
      json(res, 200, await auth.startLogin());
      return;
    }

    if (path === "/api/auth/code" && method === "POST") {
      const body = await readJson(req);
      const code = typeof body.code === "string" ? body.code : "";
      json(res, 200, await auth.submitCode(code));
      return;
    }

    if (path === "/api/auth/cancel" && method === "POST") {
      auth.cancelLogin();
      json(res, 200, await auth.status());
      return;
    }

    if (path === "/api/sessions" && method === "GET") {
      json(res, 200, { sessions: store.list(), activeSessionId: store.getActiveId() });
      return;
    }

    if (path === "/api/sessions" && method === "POST") {
      const session = store.create();
      json(res, 201, session);
      return;
    }

    const sessionMatch = path.match(/^\/api\/sessions\/([^/]+)$/);
    if (sessionMatch && method === "GET") {
      const session = store.get(sessionMatch[1]);
      if (!session) {
        json(res, 404, { error: "Session not found" });
        return;
      }
      json(res, 200, session);
      return;
    }
    if (sessionMatch && method === "PATCH") {
      const body = await readJson(req);
      const title = typeof body.title === "string" ? body.title : "";
      const session = store.rename(sessionMatch[1], title);
      if (!session) {
        json(res, 404, { error: "Session not found" });
        return;
      }
      json(res, 200, session);
      return;
    }
    if (sessionMatch && method === "DELETE") {
      processes.get(sessionMatch[1])?.stop();
      processes.delete(sessionMatch[1]);
      const ok = store.delete(sessionMatch[1]);
      json(res, ok ? 200 : 404, { ok });
      return;
    }

    if (path === "/api/permission-mode" && method === "POST") {
      const body = await readJson(req);
      if (body.mode === "default" || body.mode === "acceptEdits" || body.mode === "plan") {
        permissionMode = body.mode;
        for (const proc of processes.values()) {
          proc.setPermissionMode(permissionMode);
        }
      }
      json(res, 200, { permissionMode });
      return;
    }

    serveStatic(path, prefix, res);
  }

  function serveStatic(path: string, prefix: string, res: ServerResponse): void {
    const relative = path === "/" ? "/index.html" : path;
    const safe = normalize(relative).replace(/^(\.\.(\/|\\|$))+/, "");
    const filePath = join(publicDir, safe);
    if (!filePath.startsWith(publicDir) || !existsSync(filePath) || !statSync(filePath).isFile()) {
      if (path === "/" || !extname(path)) {
        const indexPath = join(publicDir, "index.html");
        const html = injectBaseHref(readFileSync(indexPath, "utf8"), prefix);
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
        res.end(html);
        return;
      }
      json(res, 404, { error: "Not found" });
      return;
    }
    if (filePath.endsWith("index.html")) {
      const html = injectBaseHref(readFileSync(filePath, "utf8"), prefix);
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(html);
      return;
    }
    const type = MIME[extname(filePath)] ?? "application/octet-stream";
    res.writeHead(200, { "content-type": type });
    res.end(readFileSync(filePath));
  }

  let boundPort = config.port;

  return {
    config,
    store,
    auth,
    port: () => boundPort,
    listen: () =>
      new Promise((resolve, reject) => {
        server.listen(config.port, "0.0.0.0", () => {
          const address = server.address();
          boundPort = typeof address === "object" && address ? address.port : config.port;
          safeLog(`Claude Chat listening on ${boundPort}`);
          resolve(boundPort);
        });
        server.on("error", reject);
      }),
    close: () =>
      new Promise((resolve) => {
        for (const proc of processes.values()) {
          proc.stop();
        }
        auth.cancelLogin();
        wss.close();
        server.close(() => resolve());
      }),
  };
}

function json(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(payload);
}

function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    req.on("end", () => {
      if (!chunks.length) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>);
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}
