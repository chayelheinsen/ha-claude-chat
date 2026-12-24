import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { htmlBaseHref, injectBaseHref, stripIngressPrefix } from "../dist/ingress.js";
import { startTestServer } from "./helpers.js";

describe("ingress helpers", () => {
  it("strips the ingress prefix from request paths", () => {
    assert.equal(
      stripIngressPrefix("/api/hassio_ingress/token/api/status", "/api/hassio_ingress/token"),
      "/api/status",
    );
    assert.equal(stripIngressPrefix("/api/status", ""), "/api/status");
  });

  it("injects a base href for ingress and local use", () => {
    assert.equal(htmlBaseHref("/api/hassio_ingress/token"), "/api/hassio_ingress/token/");
    assert.equal(htmlBaseHref(""), "/");
    const html = injectBaseHref("<html><head></head></html>", "/api/hassio_ingress/token");
    assert.ok(html.includes('<base href="/api/hassio_ingress/token/">'));
  });
});

describe("ingress HTTP routing", () => {
  it("serves the UI and API under an ingress prefix and locally", async () => {
    const { server, baseUrl } = await startTestServer();
    try {
      const local = await fetch(`${baseUrl}/`);
      const localHtml = await local.text();
      assert.equal(local.status, 200);
      assert.ok(localHtml.includes('<base href="/">'));
      assert.ok(localHtml.includes('href="styles.css"'));

      const ingress = await fetch(`${baseUrl}/api/hassio_ingress/abc123/`, {
        headers: { "X-Ingress-Path": "/api/hassio_ingress/abc123" },
      });
      const ingressHtml = await ingress.text();
      assert.equal(ingress.status, 200);
      assert.ok(ingressHtml.includes('<base href="/api/hassio_ingress/abc123/">'));

      const forwarded = await fetch(`${baseUrl}/api/status`, {
        headers: { "X-Forwarded-Prefix": "/api/hassio_ingress/abc123" },
      });
      assert.equal(forwarded.status, 200);

      const prefixedApi = await fetch(`${baseUrl}/api/hassio_ingress/abc123/api/sessions`, {
        headers: { "X-Ingress-Path": "/api/hassio_ingress/abc123" },
      });
      assert.equal(prefixedApi.status, 200);
      const body = (await prefixedApi.json()) as { sessions: unknown[] };
      assert.equal(Array.isArray(body.sessions), true);
    } finally {
      await server.close();
    }
  });
});
