import { describe, expect, it } from "vitest";
import { redactSecrets } from "../src/redact.js";

describe("redactSecrets", () => {
  it("never leaves tokens in log lines", () => {
    process.env.CLAUDE_CODE_OAUTH_TOKEN = "super-secret-oauth-token";
    const line = redactSecrets("token=super-secret-oauth-token Authorization: Bearer abc.def");
    expect(line).not.toContain("super-secret-oauth-token");
    expect(line).toContain("[redacted]");
    delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
  });
});
