import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { extractLoginUrl, parseAuthStatusJson, AuthManager } from "../dist/auth.js";
import { mockClaude, tempDir } from "./helpers.js";
import { mkdirSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { matchObject } from "./assert-helpers.js";

describe("auth helpers", () => {
  it("extracts the OAuth URL from CLI output", () => {
    const text = "If the browser didn't open, visit: https://claude.ai/oauth/authorize?mock=1&client=ha-chat\nPaste code";
    assert.equal(extractLoginUrl(text), "https://claude.ai/oauth/authorize?mock=1&client=ha-chat");
  });

  it("parses claude auth status JSON", () => {
    const parsed = parseAuthStatusJson(`{
      "loggedIn": true,
      "authMethod": "claude.ai",
      "email": "user@example.com",
      "subscriptionType": "max"
    }`);
    matchObject(parsed, {
      loggedIn: true,
      authMethod: "claude.ai",
      email: "user@example.com",
      subscriptionType: "max",
    });
  });
});

describe("interactive login", () => {
  it("starts login, exposes the URL, and accepts a pasted code", async () => {
    chmodSync(mockClaude, 0o755);
    const homeDir = join(tempDir(), "home");
    mkdirSync(homeDir, { recursive: true });
    const auth = new AuthManager(mockClaude, homeDir);
    const before = await auth.status();
    assert.equal(before.loggedIn, false);

    const started = await auth.startLogin();
    assert.equal(started.loginInProgress, true);
    assert.ok(started.loginUrl?.includes("https://claude.ai/oauth/authorize"));

    const after = await auth.submitCode("good-code");
    assert.equal(after.loggedIn, true);
    assert.equal(after.loginInProgress, false);
  });
});
