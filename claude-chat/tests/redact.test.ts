import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { redactSecrets } from "../dist/redact.js";

describe("redactSecrets", () => {
  it("never leaves tokens in log lines", () => {
    process.env.CLAUDE_CODE_OAUTH_TOKEN = "super-secret-oauth-token";
    const line = redactSecrets("token=super-secret-oauth-token Authorization: Bearer abc.def");
    assert.equal(line.includes("super-secret-oauth-token"), false);
    assert.ok(line.includes("[redacted]"));
    delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
  });
});
