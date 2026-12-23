import { describe, expect, it } from "vitest";
import { htmlBaseHref, injectBaseHref, stripIngressPrefix } from "../src/ingress.js";
import { startTestServer } from "./helpers.js";

describe("ingress helpers", () => {
  it("strips the ingress prefix from request paths", () => {
    expect(stripIngressPrefix("/api/hassio_ingress/token/api/status", "/api/hassio_ingress/token")).toBe(
      "/api/status",
    );
    expect(stripIngressPrefix("/api/status", "")).toBe("/api/status");
  });

  it("injects a base href for ingress and local use", () => {
    expect(htmlBaseHref("/api/hassio_ingress/token")).toBe("/api/hassio_ingress/token/");
    expect(htmlBaseHref("")).toBe("/");
    const html = injectBaseHref("<html><head></head></html>", "/api/hassio_ingress/token");
    expect(html).toContain('<base href="/api/hassio_ingress/token/">');
  });
});

describe("ingress HTTP routing", () => {
  it("serves the UI and API under an ingress prefix and locally", async () => {
    const { server, baseUrl } = await startTestServer();
    try {
      const local = await fetch(`${baseUrl}/`);
      const localHtml = await local.text();
      expect(local.status).toBe(200);
      expect(localHtml).toContain('<base href="/">');
      expect(localHtml).toContain('href="styles.css"');

      const ingress = await fetch(`${baseUrl}/api/hassio_ingress/abc123/`, {
        headers: { "X-Ingress-Path": "/api/hassio_ingress/abc123" },
      });
      const ingressHtml = await ingress.text();
      expect(ingress.status).toBe(200);
      expect(ingressHtml).toContain('<base href="/api/hassio_ingress/abc123/">');

      const forwarded = await fetch(`${baseUrl}/api/status`, {
        headers: { "X-Forwarded-Prefix": "/api/hassio_ingress/abc123" },
      });
      expect(forwarded.status).toBe(200);

      const prefixedApi = await fetch(`${baseUrl}/api/hassio_ingress/abc123/api/sessions`, {
        headers: { "X-Ingress-Path": "/api/hassio_ingress/abc123" },
      });
      expect(prefixedApi.status).toBe(200);
      const body = (await prefixedApi.json()) as { sessions: unknown[] };
      expect(Array.isArray(body.sessions)).toBe(true);
    } finally {
      await server.close();
    }
  });
});
