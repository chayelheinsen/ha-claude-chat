import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  parseClaudeEvent,
  permissionAllowPayload,
  permissionDenyPayload,
  summarizeTool,
  userTurnPayload,
} from "../dist/stream.js";
import { matchObject } from "./assert-helpers.js";

describe("parseClaudeEvent", () => {
  it("reads init session ids", () => {
    matchObject(parseClaudeEvent({ type: "system", subtype: "init", session_id: "abc" })[0], {
      kind: "init",
      sessionId: "abc",
    });
  });

  it("reads streaming text and thinking deltas", () => {
    const text = parseClaudeEvent({
      type: "stream_event",
      event: { type: "content_block_delta", delta: { type: "text_delta", text: "Hi" } },
    });
    const thinking = parseClaudeEvent({
      type: "stream_event",
      event: { type: "content_block_delta", delta: { type: "thinking_delta", thinking: "Hmm" } },
    });
    matchObject(text[0], { kind: "text_delta", text: "Hi" });
    matchObject(thinking[0], { kind: "thinking_delta", text: "Hmm" });
  });

  it("reads tool use, tool results, permission requests, and final results", () => {
    const tool = parseClaudeEvent({
      type: "assistant",
      message: { content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "ls" } }] },
    });
    const result = parseClaudeEvent({
      type: "user",
      message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "ok" }] },
    });
    const permission = parseClaudeEvent({
      type: "control_request",
      request_id: "req1",
      request: { subtype: "can_use_tool", tool_name: "Bash", input: { command: "ls" }, description: "List files" },
    });
    const done = parseClaudeEvent({ type: "result", is_error: false, result: "Done", session_id: "s1" });
    matchObject(tool[0], { kind: "tool_use", toolId: "t1", toolName: "Bash" });
    matchObject(result[0], { kind: "tool_result", toolId: "t1", toolOutput: "ok" });
    matchObject(permission[0], { kind: "permission", requestId: "req1", toolName: "Bash" });
    matchObject(done[0], { kind: "result", resultText: "Done" });
  });
});

describe("payload helpers", () => {
  it("builds user and permission payloads", () => {
    matchObject(userTurnPayload("hello") as Record<string, unknown>, { type: "user" });
    assert.deepEqual(permissionAllowPayload("req1", { command: "ls" }), {
      type: "control_response",
      response: {
        subtype: "success",
        request_id: "req1",
        response: { behavior: "allow", updatedInput: { command: "ls" } },
      },
    });
    matchObject(
      (permissionDenyPayload("req1") as { response: { response: Record<string, unknown> } }).response.response,
      { behavior: "deny" },
    );
  });

  it("summarizes tool cards", () => {
    assert.equal(summarizeTool("Bash", { command: "ha core check" }), "ha core check");
    assert.equal(
      summarizeTool("Read", { file_path: "/homeassistant/configuration.yaml" }),
      "/homeassistant/configuration.yaml",
    );
  });
});
