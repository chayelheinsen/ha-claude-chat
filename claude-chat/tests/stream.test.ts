import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  createTurnAccumulator,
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

  it("reads text block starts and completed thinking blocks", () => {
    const start = parseClaudeEvent({
      type: "stream_event",
      event: { type: "content_block_start", content_block: { type: "text", text: "" } },
    });
    const thinking = parseClaudeEvent({
      type: "assistant",
      message: { content: [{ type: "thinking", thinking: "Plan it" }] },
    });
    matchObject(start[0], { kind: "text_start" });
    matchObject(thinking[0], { kind: "thinking", text: "Plan it" });
  });

  it("maps stream status events to short labels and never leaks raw field names", () => {
    matchObject(parseClaudeEvent({ type: "system", subtype: "thinking_tokens", estimated_tokens: 42 })[0], {
      kind: "status",
      text: "Thinking…",
    });
    matchObject(parseClaudeEvent({ type: "system", subtype: "status", status: "compacting" })[0], {
      kind: "status",
      text: "Compacting…",
    });
    matchObject(parseClaudeEvent({ type: "system", subtype: "status", status: "requesting" })[0], {
      kind: "status",
      text: "Working…",
    });
    matchObject(parseClaudeEvent({ type: "tool_progress", tool_name: "Bash" })[0], {
      kind: "status",
      text: "Running Bash…",
    });
    matchObject(parseClaudeEvent({ type: "system", subtype: "api_retry", attempt: 2, error: "timeout" })[0], {
      kind: "status",
      text: "API timeout, retry 2",
    });
    const unknown = parseClaudeEvent({ type: "system", subtype: "mystery_progress" })[0];
    matchObject(unknown, { kind: "status", text: "Working…" });
    assert.equal(String(unknown.text).includes("mystery_progress"), false);
    assert.equal(
      parseClaudeEvent({ type: "system", subtype: "thinking_tokens" }).some((event) =>
        String(event.text ?? "").includes("thinking_tokens"),
      ),
      false,
    );
    matchObject(parseClaudeEvent({ type: "system", subtype: "status", status: null })[0], { kind: "ignore" });
  });
});

describe("createTurnAccumulator", () => {
  it("inserts paragraph breaks between text blocks and skips duplicate completed blocks", () => {
    const turn = createTurnAccumulator();
    const events = [
      { kind: "thinking_delta", text: "Planning the reply." },
      { kind: "text_start" },
      { kind: "text_delta", text: "first." },
      { kind: "tool_use", toolId: "t1", toolName: "Bash" },
      { kind: "text_start" },
      { kind: "text_delta", text: "All four ran" },
      { kind: "thinking", text: "Planning the reply." },
      { kind: "assistant", text: "first." },
      { kind: "assistant", text: "All four ran" },
    ];
    for (const event of events) {
      turn.apply(event);
    }
    const snapshot = turn.snapshot();
    assert.equal(snapshot.thinking, "Planning the reply.");
    assert.equal(snapshot.text, "first.\n\nAll four ran");
    assert.equal(snapshot.text.includes("first.All four"), false);
  });

  it("joins completed assistant text blocks when partial streaming is unavailable", () => {
    const turn = createTurnAccumulator();
    turn.apply({ kind: "assistant", text: "first." });
    turn.apply({ kind: "tool_use", toolId: "t1", toolName: "Read" });
    turn.apply({ kind: "assistant", text: "All four ran" });
    turn.apply({ kind: "thinking", text: "Considering the request." });
    turn.apply({ kind: "thinking", text: "Considering the request." });
    const snapshot = turn.snapshot();
    assert.equal(snapshot.text, "first.\n\nAll four ran");
    assert.equal(snapshot.thinking, "Considering the request.");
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
