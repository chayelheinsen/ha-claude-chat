import { describe, it } from "node:test";
import assert from "node:assert/strict";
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
      const streamed = ended.session.messages.find(
        (message: any) => message.role === "assistant" && message.text.includes("Hello from mock"),
      );
      assert.ok(streamed);
      assert.equal(streamed.thinking, "Considering the request.");

      const stored = JSON.parse(readFileSync(join(dataDir, "sessions.json"), "utf8"));
      assert.ok(stored.sessions[0].claudeSessionId);
      const resumeId = stored.sessions[0].claudeSessionId;

      inbox.events.length = 0;
      ws.send(JSON.stringify({ type: "send", sessionId, text: "RESUME_CHECK" }));
      const resumed = await inbox.waitForType("turn_end");
      const assistant = [...resumed.session.messages].reverse().find((message: any) => message.role === "assistant");
      assert.ok(assistant.text.includes(`Resumed ${resumeId}`));
    } finally {
      ws.close();
      await server.close();
    }
  });

  it("separates multi-block assistant text and does not duplicate thinking", async () => {
    const { server, baseUrl } = await startTestServer();
    const ws = await openSocket(baseUrl);
    const inbox = collect(ws);
    try {
      await inbox.waitForType("state");
      ws.send(JSON.stringify({ type: "send", text: "MULTI_BLOCK" }));
      const ended = await inbox.waitForType("turn_end");
      const assistant = [...ended.session.messages].reverse().find((message: any) => message.role === "assistant");
      assert.equal(assistant.thinking, "Planning the reply.");
      assert.equal(assistant.text, "first.\n\nAll four ran");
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
      assert.ok(ended.session);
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
      assert.equal(permission.permission.toolName, "Bash");
      ws.send(JSON.stringify({ type: "permission", requestId: permission.permission.requestId, behavior: "allow" }));
      const ended = await inbox.waitForType("turn_end");
      const assistant = [...ended.session.messages].reverse().find((message: any) => message.role === "assistant");
      assert.ok(assistant.text.includes("Config check finished"));
      assert.ok(assistant.tools?.[0]?.output.includes("Configuration is valid"));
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
      assert.equal(body.includes("should-not-appear-in-response"), false);
      const json = JSON.parse(body) as { loggedIn: boolean };
      assert.equal(typeof json.loggedIn, "boolean");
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
      assert.ok(startBody.loginUrl.includes("https://claude.ai/oauth/authorize"));
      const submitted = await fetch(`${baseUrl}/api/auth/code`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: "good-code" }),
      });
      const done = (await submitted.json()) as { loggedIn: boolean };
      assert.equal(done.loggedIn, true);
    } finally {
      await server.close();
    }
  });
});
