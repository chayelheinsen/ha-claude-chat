import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createContext, runInNewContext } from "node:vm";

function loadRenderer(): (source: string) => string {
  const source = readFileSync(new URL("../public/markdown.js", import.meta.url), "utf8");
  const context = { window: {} as { renderMarkdown?: (source: string) => string } };
  runInNewContext(source, createContext(context));
  if (!context.window.renderMarkdown) {
    throw new Error("renderMarkdown was not registered");
  }
  return context.window.renderMarkdown;
}

describe("renderMarkdown tables", () => {
  const renderMarkdown = loadRenderer();

  it("renders GFM tables with alignment and inline formatting", () => {
    const html = renderMarkdown(
      [
        "| Device | Count | Status |",
        "| :--- | ---: | :---: |",
        "| Hatch lights and clocks | 4 | **Not saved** |",
        "| `porch` | 1 | [ok](https://example.com) |",
      ].join("\n"),
    );
    assert.match(html, /<div class="table-wrap"><table>/);
    assert.match(html, /<th style="text-align:left">Device<\/th>/);
    assert.match(html, /<th style="text-align:right">Count<\/th>/);
    assert.match(html, /<th style="text-align:center">Status<\/th>/);
    assert.match(html, /<td style="text-align:left">Hatch lights and clocks<\/td>/);
    assert.match(html, /<td style="text-align:right">4<\/td>/);
    assert.match(html, /<strong>Not saved<\/strong>/);
    assert.match(html, /<code>porch<\/code>/);
    assert.match(html, /<a href="https:\/\/example.com"/);
    assert.equal(html.includes("| Hatch lights and clocks |"), false);
  });

  it("keeps surrounding paragraphs outside the table", () => {
    const html = renderMarkdown("Summary first.\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\nDone.");
    assert.match(html, /<p>Summary first\.<\/p>/);
    assert.match(html, /<table>/);
    assert.match(html, /<p>Done\.<\/p>/);
  });
});
