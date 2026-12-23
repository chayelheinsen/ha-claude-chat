import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { JsonlParser, encodeJsonl } from "../dist/jsonl.js";

describe("JsonlParser", () => {
  it("parses complete lines and keeps partial leftovers", () => {
    const parser = new JsonlParser();
    assert.deepEqual(parser.push('{"type":"system"'), []);
    assert.deepEqual(parser.push(',"subtype":"init"}\n{"type":"result"}\n{"type":'), [
      { type: "system", subtype: "init" },
      { type: "result" },
    ]);
    assert.deepEqual(parser.push('"assistant"}\n'), [{ type: "assistant" }]);
  });

  it("ignores non-json banners", () => {
    const parser = new JsonlParser();
    assert.deepEqual(parser.push('Claude Code\n{"type":"result"}\n'), [{ type: "result" }]);
  });

  it("encodes a single JSON line", () => {
    assert.equal(encodeJsonl({ type: "user" }), '{"type":"user"}\n');
  });
});
