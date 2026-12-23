import { describe, expect, it } from "vitest";
import { extractLoginUrl, parseAuthStatusJson, AuthManager } from "../src/auth.js";
import { mockClaude, tempDir } from "./helpers.js";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chmodSync } from "node:fs";

describe("auth helpers", () => {
  it("extracts the OAuth URL from CLI output", () => {
    const text = "If the browser didn't open, visit: https://claude.ai/oauth/authorize?mock=1&client=ha-chat\nPaste code";
    expect(extractLoginUrl(text)).toBe("https://claude.ai/oauth/authorize?mock=1&client=ha-chat");
  });

  it("parses claude auth status JSON", () => {
    const parsed = parseAuthStatusJson(`{
      "loggedIn": true,
      "authMethod": "claude.ai",
      "email": "user@example.com",
      "subscriptionType": "max"
    }`);
    expect(parsed).toMatchObject({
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
    expect(before.loggedIn).toBe(false);

    const started = await auth.startLogin();
    expect(started.loginInProgress).toBe(true);
    expect(started.loginUrl).toContain("https://claude.ai/oauth/authorize");

    const after = await auth.submitCode("good-code");
    expect(after.loggedIn).toBe(true);
    expect(after.loginInProgress).toBe(false);
  });
});
