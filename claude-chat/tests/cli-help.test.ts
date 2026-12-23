import { describe, it } from "node:test";
import { buildClaudeArgs } from "../dist/cli-help.js";
import { includesAll } from "./assert-helpers.js";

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
    includesAll(args, [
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
    ]);
  });
});
