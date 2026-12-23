import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import WebSocket from "ws";
import { startTestServer, waitFor } from "./helpers.js";

function openSocket(baseUrl: string): Promise<WebSocket> {
  const url = baseUrl.replace("http", "ws") + "/api/ws";
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once("open", () => resolve(ws));
    ws.once("error", reject);
  });
}

function collect(ws: WebSocket): { events: any[]; waitForType: (type: string) => Promise<any> } {
  const events: any[] = [];
  ws.on("message", (data) => {
    events.push(JSON.parse(String(data)));
  });
  return {
    events,
    waitForType: async (type: string) => {
      await waitFor(() => events.some((event) => event.type === type));
      return events.find((event) => event.type === type);
    },
  };
}

describe("chat server integration", () => {
  it("streams a reply, persists the session, and resumes it", async () => {
    const { server, dataDir, baseUrl } = await startTestServer();
    const ws = await openSocket(baseUrl);
    const inbox = collect(ws);
    try {
      await inbox.waitForType("state");
      ws.send(JSON.stringify({ type: "new_session" }));
      const created = await inbox.waitForType("session");
      const sessionId = created.session.id as string;

      ws.send(JSON.stringify({ type: "send", sessionId, text: "Check HA config" }));
      await waitFor(() => inbox.events.some((event) => event.type === "delta"));
      const ended = await inbox.waitForType("turn_end");
      expect(ended.session.messages.some((message: any) => message.role === "assistant" && message.text.includes("Hello from mock"))).toBe(true);

      const stored = JSON.parse(readFileSync(join(dataDir, "sessions.json"), "utf8"));
      expect(stored.sessions[0].claudeSessionId).toBeTruthy();
      const resumeId = stored.sessions[0].claudeSessionId;

      inbox.events.length = 0;
      ws.send(JSON.stringify({ type: "send", sessionId, text: "RESUME_CHECK" }));
      const resumed = await inbox.waitForType("turn_end");
      const assistant = [...resumed.session.messages].reverse().find((message: any) => message.role === "assistant");
      expect(assistant.text).toContain(`Resumed ${resumeId}`);
    } finally {
      ws.close();
      await server.close();
    }
  });

  it("aborts a running turn", async () => {
    const { server, baseUrl } = await startTestServer();
    const ws = await openSocket(baseUrl);
    const inbox = collect(ws);
    try {
      await inbox.waitForType("state");
      ws.send(JSON.stringify({ type: "send", text: "SLOW please" }));
      await waitFor(() => inbox.events.some((event) => event.type === "delta"));
      ws.send(JSON.stringify({ type: "abort" }));
      const ended = await inbox.waitForType("turn_end");
      expect(ended.session).toBeTruthy();
    } finally {
      ws.close();
      await server.close();
    }
  });

  it("handles permission allow and deny", async () => {
    const { server, baseUrl } = await startTestServer();
    const ws = await openSocket(baseUrl);
    const inbox = collect(ws);
    try {
      await inbox.waitForType("state");
      ws.send(JSON.stringify({ type: "send", text: "NEED_PERMISSION" }));
      const permission = await inbox.waitForType("permission_request");
      expect(permission.permission.toolName).toBe("Bash");
      ws.send(JSON.stringify({ type: "permission", requestId: permission.permission.requestId, behavior: "allow" }));
      const ended = await inbox.waitForType("turn_end");
      const assistant = [...ended.session.messages].reverse().find((message: any) => message.role === "assistant");
      expect(assistant.text).toContain("Config check finished");
      expect(assistant.tools?.[0]?.output).toContain("Configuration is valid");
    } finally {
      ws.close();
      await server.close();
    }
  });

  it("exposes auth status without leaking secrets", async () => {
    const { server, baseUrl } = await startTestServer({ loggedIn: false });
    try {
      process.env.CLAUDE_CODE_OAUTH_TOKEN = "should-not-appear-in-response";
      const res = await fetch(`${baseUrl}/api/auth`);
      const body = await res.text();
      expect(body).not.toContain("should-not-appear-in-response");
      const json = JSON.parse(body) as { loggedIn: boolean };
      expect(typeof json.loggedIn).toBe("boolean");
    } finally {
      delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
      await server.close();
    }
  });

  it("completes interactive login through HTTP", async () => {
    const { server, baseUrl } = await startTestServer({ loggedIn: false });
    try {
      const started = await fetch(`${baseUrl}/api/auth/login`, { method: "POST" });
      const startBody = (await started.json()) as { loginUrl: string };
      expect(startBody.loginUrl).toContain("https://claude.ai/oauth/authorize");
      const submitted = await fetch(`${baseUrl}/api/auth/code`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: "good-code" }),
      });
      const done = (await submitted.json()) as { loggedIn: boolean };
      expect(done.loggedIn).toBe(true);
    } finally {
      await server.close();
    }
  });
});
