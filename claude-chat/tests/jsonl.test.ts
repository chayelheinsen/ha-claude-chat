import { describe, expect, it } from "vitest";
import { JsonlParser, encodeJsonl } from "../src/jsonl.js";

describe("JsonlParser", () => {
  it("parses complete lines and keeps partial leftovers", () => {
    const parser = new JsonlParser();
    expect(parser.push('{"type":"system"')).toEqual([]);
    expect(parser.push(',"subtype":"init"}\n{"type":"result"}\n{"type":')).toEqual([
      { type: "system", subtype: "init" },
      { type: "result" },
    ]);
    expect(parser.push('"assistant"}\n')).toEqual([{ type: "assistant" }]);
  });

  it("ignores non-json banners", () => {
    const parser = new JsonlParser();
    expect(parser.push("Claude Code\n{\"type\":\"result\"}\n")).toEqual([{ type: "result" }]);
  });

  it("encodes a single JSON line", () => {
    expect(encodeJsonl({ type: "user" })).toBe('{"type":"user"}\n');
  });
});
