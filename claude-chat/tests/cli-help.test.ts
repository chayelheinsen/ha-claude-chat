import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildClaudeArgs, helpSupportsAutoMode, resolvePermissionMode } from "../dist/cli-help.js";
import { includesAll } from "./assert-helpers.js";

const capabilities = {
  permissionPromptsHost: true,
  permissionPromptTool: true,
  includePartialMessages: true,
  appendSystemPrompt: true,
  permissionModeAuto: true,
};

describe("buildClaudeArgs", () => {
  it("uses stream-json flags, auto permission mode, resume, and host permission prompts", () => {
    const args = buildClaudeArgs({
      permissionMode: "auto",
      model: "sonnet",
      resumeId: "sess-1",
      workingDir: "/homeassistant",
      capabilities,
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
      "auto",
      "--include-partial-messages",
      "--permission-prompts",
      "host",
      "--model",
      "sonnet",
      "--resume",
      "sess-1",
    ]);
    assert.equal(args[args.indexOf("--permission-mode") + 1], "auto");
  });

  it("falls back when a CLI build does not advertise auto mode", () => {
    const args = buildClaudeArgs({
      permissionMode: "auto",
      workingDir: "/homeassistant",
      capabilities: { ...capabilities, permissionModeAuto: false },
    });
    assert.equal(args[args.indexOf("--permission-mode") + 1], "default");
  });
});

describe("permission mode detection", () => {
  it("recognizes auto in current Claude Code help text", () => {
    const help = `
  --permission-mode <mode>              Permission mode to use for the session
                                        (choices: "acceptEdits", "auto",
                                        "bypassPermissions", "manual",
                                        "dontAsk", "plan")
`;
    assert.equal(helpSupportsAutoMode(help), true);
    assert.equal(resolvePermissionMode(help), "auto");
  });

  it("falls back when help lists permission modes without auto", () => {
    const help = "--permission-mode <mode>  (choices: default, acceptEdits, plan)";
    assert.equal(helpSupportsAutoMode(help), false);
    assert.equal(resolvePermissionMode(help), "default");
  });
});
