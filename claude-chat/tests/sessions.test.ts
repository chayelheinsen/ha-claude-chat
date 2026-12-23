import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { SessionStore } from "../src/sessions.js";
import { tempDir } from "./helpers.js";

describe("SessionStore", () => {
  it("creates, lists, renames, persists, and deletes sessions", () => {
    const file = join(tempDir(), "sessions.json");
    const store = new SessionStore(file);
    const created = store.create();
    expect(store.list()).toHaveLength(1);
    store.appendMessage(created.id, {
      id: "m1",
      role: "user",
      text: "Check HA config",
      createdAt: new Date().toISOString(),
    });
    expect(store.get(created.id)?.title).toBe("Check HA config");
    store.rename(created.id, "Config check");
    store.setClaudeSessionId(created.id, "claude-session-1");

    const reloaded = new SessionStore(file);
    const session = reloaded.get(created.id);
    expect(session?.title).toBe("Config check");
    expect(session?.claudeSessionId).toBe("claude-session-1");
    expect(reloaded.getActiveId()).toBe(created.id);

    reloaded.delete(created.id);
    expect(reloaded.list()).toHaveLength(0);
  });
});
