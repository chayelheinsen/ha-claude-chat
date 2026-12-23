import { describe, expect, it } from "vitest";
import { buildClaudeArgs } from "../src/cli-help.js";

describe("buildClaudeArgs", () => {
  it("uses stream-json flags, resume, and host permission prompts", () => {
    const args = buildClaudeArgs({
      permissionMode: "plan",
      model: "sonnet",
      resumeId: "sess-1",
      workingDir: "/homeassistant",
      capabilities: {
        permissionPromptsHost: true,
        permissionPromptTool: true,
        includePartialMessages: true,
        appendSystemPrompt: true,
      },
      systemPrompt: "HA",
    });
    expect(args).toEqual(
      expect.arrayContaining([
        "-p",
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--verbose",
        "--permission-mode",
        "plan",
        "--include-partial-messages",
        "--permission-prompts",
        "host",
        "--model",
        "sonnet",
        "--resume",
        "sess-1",
      ]),
    );
  });
});
