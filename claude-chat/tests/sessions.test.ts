import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { SessionStore } from "../dist/sessions.js";
import { tempDir } from "./helpers.js";

describe("SessionStore", () => {
  it("creates, lists, renames, persists, and deletes sessions", () => {
    const file = join(tempDir(), "sessions.json");
    const store = new SessionStore(file);
    const created = store.create();
    assert.equal(store.list().length, 1);
    store.appendMessage(created.id, {
      id: "m1",
      role: "user",
      text: "Check HA config",
      createdAt: new Date().toISOString(),
    });
    assert.equal(store.get(created.id)?.title, "Check HA config");
    store.rename(created.id, "Config check");
    store.setClaudeSessionId(created.id, "claude-session-1");
    store.enqueue(created.id, "Follow up after this");
    store.setQueuePaused(created.id, true);

    const reloaded = new SessionStore(file);
    const session = reloaded.get(created.id);
    assert.equal(session?.title, "Config check");
    assert.equal(session?.claudeSessionId, "claude-session-1");
    assert.equal(session?.queue[0]?.text, "Follow up after this");
    assert.equal(session?.queuePaused, true);
    assert.equal(reloaded.getActiveId(), created.id);

    reloaded.delete(created.id);
    assert.equal(reloaded.list().length, 0);
  });
});
