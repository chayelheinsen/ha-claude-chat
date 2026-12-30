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

  it("maps thinking token progress to a friendly status label", async () => {
    const { server, baseUrl } = await startTestServer();
    const ws = await openSocket(baseUrl);
    const inbox = collect(ws);
    try {
      await inbox.waitForType("state");
      ws.send(JSON.stringify({ type: "send", text: "SLOW thinking" }));
      await waitFor(() => inbox.events.some((event) => event.type === "status"));
      const statuses = inbox.events.filter((event) => event.type === "status");
      assert.ok(statuses.some((event) => event.text === "Thinking…"));
      assert.equal(
        statuses.some((event) => String(event.text).includes("thinking_tokens")),
        false,
      );
      ws.send(JSON.stringify({ type: "abort" }));
      await inbox.waitForType("turn_end");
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

  it("queues follow-ups while busy and auto-dispatches them FIFO", async () => {
    const { server, baseUrl } = await startTestServer();
    const ws = await openSocket(baseUrl);
    const inbox = collect(ws);
    try {
      await inbox.waitForType("state");
      ws.send(JSON.stringify({ type: "new_session" }));
      const created = await inbox.waitForType("session");
      const sessionId = created.session.id as string;

      const idle = await fetch(`${baseUrl}/api/sessions/${sessionId}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: "DELAY first", mode: "queue" }),
      });
      assert.equal(idle.status, 200);
      await waitFor(() => inbox.events.some((event) => event.type === "delta"));

      const firstQueue = await fetch(`${baseUrl}/api/sessions/${sessionId}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: "follow-up one", mode: "queue" }),
      });
      const firstBody = (await firstQueue.json()) as { queued: boolean; session: { queue: { text: string }[] } };
      assert.equal(firstBody.queued, true);
      assert.equal(firstBody.session.queue[0]?.text, "follow-up one");

      ws.send(JSON.stringify({ type: "send", sessionId, text: "follow-up two", mode: "queue" }));
      await waitFor(() => {
        const latest = [...inbox.events].reverse().find((event) => event.session?.queue);
        return (latest?.session?.queue?.length ?? 0) >= 2;
      });

      await waitFor(() => {
        const ended = [...inbox.events].reverse().find((event) => event.type === "turn_end" && event.streaming === false);
        const users = ended?.session?.messages?.filter((message: any) => message.role === "user").map((message: any) => message.text) ?? [];
        return users.includes("follow-up one") && users.includes("follow-up two");
      }, 8000);

      const status = (await (await fetch(`${baseUrl}/api/status`)).json()) as {
        session: { messages: { role: string; text: string }[]; queue: unknown[] };
      };
      const userTexts = status.session.messages.filter((message) => message.role === "user").map((message) => message.text);
      assert.deepEqual(userTexts, ["DELAY first", "follow-up one", "follow-up two"]);
      assert.equal(status.session.queue.length, 0);
    } finally {
      ws.close();
      await server.close();
    }
  });

  it("cancels a queued item before dispatch", async () => {
    const { server, baseUrl } = await startTestServer();
    const ws = await openSocket(baseUrl);
    const inbox = collect(ws);
    try {
      await inbox.waitForType("state");
      ws.send(JSON.stringify({ type: "send", text: "DELAY cancel" }));
      await waitFor(() => inbox.events.some((event) => event.type === "delta"));
      const sessionId = inbox.events.find((event) => event.type === "session")?.session?.id as string;

      const queued = await fetch(`${baseUrl}/api/sessions/${sessionId}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: "drop me", mode: "queue" }),
      });
      const queuedBody = (await queued.json()) as { item: { id: string }; session: { id: string } };
      await fetch(`${baseUrl}/api/sessions/${sessionId}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: "keep me", mode: "queue" }),
      });
      const removed = await fetch(`${baseUrl}/api/sessions/${sessionId}/queue/${queuedBody.item.id}`, { method: "DELETE" });
      assert.equal(removed.status, 200);

      await waitFor(() => {
        const ended = [...inbox.events].reverse().find((event) => event.type === "turn_end" && event.streaming === false);
        const users = ended?.session?.messages?.filter((message: any) => message.role === "user").map((message: any) => message.text) ?? [];
        return users.includes("keep me");
      }, 8000);

      const session = (await (await fetch(`${baseUrl}/api/sessions/${sessionId}`)).json()) as {
        messages: { role: string; text: string }[];
        queue: unknown[];
      };
      const userTexts = session.messages.filter((message) => message.role === "user").map((message) => message.text);
      assert.equal(userTexts.includes("drop me"), false);
      assert.deepEqual(userTexts, ["DELAY cancel", "keep me"]);
      assert.equal(session.queue.length, 0);
    } finally {
      ws.close();
      await server.close();
    }
  });

  it("steers mid-turn on the same session", async () => {
    const { server, dataDir, baseUrl } = await startTestServer();
    const ws = await openSocket(baseUrl);
    const inbox = collect(ws);
    try {
      await inbox.waitForType("state");
      ws.send(JSON.stringify({ type: "send", text: "SLOW original" }));
      await waitFor(() => inbox.events.some((event) => event.type === "delta"));
      const sessionEvent = [...inbox.events].reverse().find((event) => event.type === "session" && event.session);
      const sessionId = sessionEvent.session.id as string;
      const before = JSON.parse(readFileSync(join(dataDir, "sessions.json"), "utf8"));
      const claudeSessionId = before.sessions[0].claudeSessionId;

      ws.send(JSON.stringify({ type: "send", sessionId, text: "steer this way", mode: "steer" }));
      await waitFor(() => {
        const ended = [...inbox.events].reverse().find((event) => event.type === "turn_end" && event.streaming === false);
        const assistant = [...(ended?.session?.messages ?? [])].reverse().find((message: any) => message.role === "assistant");
        return Boolean(assistant?.text?.includes("Hello from mock: steer this way"));
      }, 8000);

      const session = (await (await fetch(`${baseUrl}/api/sessions/${sessionId}`)).json()) as {
        id: string;
        claudeSessionId: string;
        messages: { role: string; text: string }[];
      };
      assert.equal(session.id, sessionId);
      assert.equal(session.claudeSessionId, claudeSessionId);
      const userTexts = session.messages.filter((message) => message.role === "user").map((message) => message.text);
      assert.deepEqual(userTexts, ["SLOW original", "steer this way"]);
      const steerReplies = session.messages.filter(
        (message) => message.role === "assistant" && message.text.includes("Hello from mock: steer this way"),
      );
      assert.equal(steerReplies.length, 1);
    } finally {
      ws.close();
      await server.close();
    }
  });

  it("includes queue state in snapshots for reconnects", async () => {
    const { server, baseUrl } = await startTestServer();
    const ws = await openSocket(baseUrl);
    const inbox = collect(ws);
    try {
      await inbox.waitForType("state");
      ws.send(JSON.stringify({ type: "send", text: "SLOW snapshot" }));
      await waitFor(() => inbox.events.some((event) => event.type === "delta"));
      ws.send(JSON.stringify({ type: "send", text: "queued for reconnect", mode: "queue" }));
      await waitFor(() => inbox.events.some((event) => event.session?.queue?.[0]?.text === "queued for reconnect"));

      const status = (await (await fetch(`${baseUrl}/api/status`)).json()) as {
        streaming: boolean;
        session: { queue: { id: string; text: string; createdAt: string }[] };
      };
      assert.equal(status.streaming, true);
      assert.equal(status.session.queue[0]?.text, "queued for reconnect");
      assert.ok(status.session.queue[0]?.id);
      assert.ok(status.session.queue[0]?.createdAt);

      ws.close();
      const ws2 = await openSocket(baseUrl);
      const inbox2 = collect(ws2);
      const state = await inbox2.waitForType("state");
      assert.equal(state.session.queue[0]?.text, "queued for reconnect");
      assert.equal(state.streaming, true);
      ws2.send(JSON.stringify({ type: "abort" }));
      await inbox2.waitForType("turn_end");
      ws2.close();
    } finally {
      await server.close();
    }
  });

  it("does not auto-dispatch queued items after Stop", async () => {
    const { server, baseUrl } = await startTestServer();
    const ws = await openSocket(baseUrl);
    const inbox = collect(ws);
    try {
      await inbox.waitForType("state");
      ws.send(JSON.stringify({ type: "send", text: "SLOW stop" }));
      await waitFor(() => inbox.events.some((event) => event.type === "delta"));
      ws.send(JSON.stringify({ type: "send", text: "queued after stop", mode: "queue" }));
      await waitFor(() => inbox.events.some((event) => event.session?.queue?.[0]?.text === "queued after stop"));
      ws.send(JSON.stringify({ type: "abort" }));
      const ended = await inbox.waitForType("turn_end");
      assert.equal(ended.streaming, false);
      await new Promise((resolve) => setTimeout(resolve, 400));

      const status = (await (await fetch(`${baseUrl}/api/status`)).json()) as {
        streaming: boolean;
        session: {
          queuePaused: boolean;
          queue: { id: string; text: string }[];
          messages: { role: string; text: string }[];
        };
      };
      assert.equal(status.streaming, false);
      assert.equal(status.session.queuePaused, true);
      assert.equal(status.session.queue[0]?.text, "queued after stop");
      assert.equal(
        status.session.messages.some((message) => message.role === "user" && message.text === "queued after stop"),
        false,
      );

      const steered = await fetch(
        `${baseUrl}/api/sessions/${ended.session.id}/queue/${status.session.queue[0].id}/steer`,
        { method: "POST" },
      );
      assert.equal(steered.status, 200);
      await waitFor(() => {
        const latest = [...inbox.events].reverse().find((event) => event.type === "turn_end" && event.streaming === false);
        return latest?.session?.messages?.some(
          (message: any) => message.role === "assistant" && message.text.includes("Hello from mock: queued after stop"),
        );
      }, 8000);
    } finally {
      ws.close();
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
