import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import type { ChatMessage, QueuedMessage, SessionRecord, SessionSummary } from "./types.js";

interface SessionFile {
  activeSessionId: string | null;
  sessions: SessionRecord[];
}

export class SessionStore {
  private filePath: string;
  private data: SessionFile;

  constructor(filePath: string) {
    this.filePath = filePath;
    this.data = this.load();
  }

  private load(): SessionFile {
    if (!existsSync(this.filePath)) {
      return { activeSessionId: null, sessions: [] };
    }
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, "utf8")) as SessionFile;
      return {
        activeSessionId: parsed.activeSessionId ?? null,
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions.map((session) => this.normalize(session)) : [],
      };
    } catch {
      return { activeSessionId: null, sessions: [] };
    }
  }

  save(): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    writeFileSync(this.filePath, `${JSON.stringify(this.data, null, 2)}\n`, "utf8");
  }

  list(): SessionSummary[] {
    return [...this.data.sessions]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((session) => this.toSummary(session));
  }

  get(id: string): SessionRecord | undefined {
    return this.data.sessions.find((session) => session.id === id);
  }

  getActive(): SessionRecord | null {
    if (!this.data.activeSessionId) {
      return this.data.sessions[0] ?? null;
    }
    return this.get(this.data.activeSessionId) ?? this.data.sessions[0] ?? null;
  }

  getActiveId(): string | null {
    return this.getActive()?.id ?? null;
  }

  create(title = "New chat"): SessionRecord {
    const now = new Date().toISOString();
    const session: SessionRecord = {
      id: randomUUID(),
      claudeSessionId: null,
      title,
      createdAt: now,
      updatedAt: now,
      messages: [],
      queue: [],
      queuePaused: false,
    };
    this.data.sessions.unshift(session);
    this.data.activeSessionId = session.id;
    this.save();
    return session;
  }

  setActive(id: string): SessionRecord | undefined {
    const session = this.get(id);
    if (!session) {
      return undefined;
    }
    this.data.activeSessionId = id;
    this.save();
    return session;
  }

  rename(id: string, title: string): SessionRecord | undefined {
    const session = this.get(id);
    if (!session) {
      return undefined;
    }
    session.title = title.trim() || session.title;
    session.updatedAt = new Date().toISOString();
    this.save();
    return session;
  }

  delete(id: string): boolean {
    const before = this.data.sessions.length;
    this.data.sessions = this.data.sessions.filter((session) => session.id !== id);
    if (this.data.sessions.length === before) {
      return false;
    }
    if (this.data.activeSessionId === id) {
      this.data.activeSessionId = this.data.sessions[0]?.id ?? null;
    }
    this.save();
    return true;
  }

  setClaudeSessionId(id: string, claudeSessionId: string): void {
    const session = this.get(id);
    if (!session) {
      return;
    }
    session.claudeSessionId = claudeSessionId;
    session.updatedAt = new Date().toISOString();
    this.save();
  }

  appendMessage(id: string, message: ChatMessage): SessionRecord | undefined {
    const session = this.get(id);
    if (!session) {
      return undefined;
    }
    session.messages.push(message);
    session.updatedAt = message.createdAt;
    if (session.title === "New chat" && message.role === "user" && message.text.trim()) {
      session.title = message.text.trim().slice(0, 48);
    }
    this.save();
    return session;
  }

  updateMessage(id: string, messageId: string, updater: (message: ChatMessage) => void): ChatMessage | undefined {
    const session = this.get(id);
    const message = session?.messages.find((item) => item.id === messageId);
    if (!session || !message) {
      return undefined;
    }
    updater(message);
    session.updatedAt = new Date().toISOString();
    this.save();
    return message;
  }

  touch(id: string): void {
    const session = this.get(id);
    if (!session) {
      return;
    }
    session.updatedAt = new Date().toISOString();
    this.save();
  }

  enqueue(id: string, text: string): QueuedMessage | undefined {
    const session = this.get(id);
    if (!session) {
      return undefined;
    }
    const item: QueuedMessage = {
      id: randomUUID(),
      text,
      createdAt: new Date().toISOString(),
    };
    session.queue.push(item);
    session.updatedAt = item.createdAt;
    this.save();
    return item;
  }

  removeQueued(id: string, queueId: string): QueuedMessage | undefined {
    const session = this.get(id);
    if (!session) {
      return undefined;
    }
    const index = session.queue.findIndex((item) => item.id === queueId);
    if (index < 0) {
      return undefined;
    }
    const [removed] = session.queue.splice(index, 1);
    session.updatedAt = new Date().toISOString();
    this.save();
    return removed;
  }

  shiftQueued(id: string): QueuedMessage | undefined {
    const session = this.get(id);
    if (!session || !session.queue.length) {
      return undefined;
    }
    const next = session.queue.shift();
    session.updatedAt = new Date().toISOString();
    this.save();
    return next;
  }

  setQueuePaused(id: string, paused: boolean): void {
    const session = this.get(id);
    if (!session || session.queuePaused === paused) {
      return;
    }
    session.queuePaused = paused;
    session.updatedAt = new Date().toISOString();
    this.save();
  }

  private normalize(session: SessionRecord): SessionRecord {
    return {
      ...session,
      messages: Array.isArray(session.messages) ? session.messages : [],
      queue: Array.isArray(session.queue) ? session.queue : [],
      queuePaused: Boolean(session.queuePaused),
    };
  }

  private toSummary(session: SessionRecord): SessionSummary {
    const last = [...session.messages].reverse().find((message) => message.text.trim());
    return {
      id: session.id,
      title: session.title,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      preview: last?.text.trim().slice(0, 80) ?? "",
    };
  }
}
