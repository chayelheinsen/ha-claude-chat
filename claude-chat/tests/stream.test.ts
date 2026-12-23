import { describe, expect, it } from "vitest";
import {
  parseClaudeEvent,
  permissionAllowPayload,
  permissionDenyPayload,
  summarizeTool,
  userTurnPayload,
} from "../src/stream.js";

describe("parseClaudeEvent", () => {
  it("reads init session ids", () => {
    expect(parseClaudeEvent({ type: "system", subtype: "init", session_id: "abc" })[0]).toMatchObject({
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
    expect(text[0]).toMatchObject({ kind: "text_delta", text: "Hi" });
    expect(thinking[0]).toMatchObject({ kind: "thinking_delta", text: "Hmm" });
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
    expect(tool[0]).toMatchObject({ kind: "tool_use", toolId: "t1", toolName: "Bash" });
    expect(result[0]).toMatchObject({ kind: "tool_result", toolId: "t1", toolOutput: "ok" });
    expect(permission[0]).toMatchObject({ kind: "permission", requestId: "req1", toolName: "Bash" });
    expect(done[0]).toMatchObject({ kind: "result", resultText: "Done" });
  });
});

describe("payload helpers", () => {
  it("builds user and permission payloads", () => {
    expect(userTurnPayload("hello")).toMatchObject({ type: "user" });
    expect(permissionAllowPayload("req1", { command: "ls" })).toMatchObject({
      type: "control_response",
      response: { request_id: "req1", response: { behavior: "allow", updatedInput: { command: "ls" } } },
    });
    expect(permissionDenyPayload("req1")).toMatchObject({
      response: { response: { behavior: "deny" } },
    });
  });

  it("summarizes tool cards", () => {
    expect(summarizeTool("Bash", { command: "ha core check" })).toBe("ha core check");
    expect(summarizeTool("Read", { file_path: "/homeassistant/configuration.yaml" })).toBe(
      "/homeassistant/configuration.yaml",
    );
  });
});
