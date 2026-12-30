#!/usr/bin/env node
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import readline from "node:readline";

const args = process.argv.slice(2);
const home = process.env.HOME || "/tmp";
const credsDir = join(home, ".claude");
const credsFile = join(credsDir, ".credentials.json");

function loggedIn() {
  if (process.env.MOCK_LOGGED_IN === "1") return true;
  if (process.env.CLAUDE_CODE_OAUTH_TOKEN) return true;
  return existsSync(credsFile);
}

function write(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

if (args.includes("--help") || args.includes("-h")) {
  process.stdout.write(`Claude Code mock
--print, -p
--input-format
--output-format
--verbose
--include-partial-messages
--permission-mode <mode>  (choices: "acceptEdits", "auto", "bypassPermissions", "manual", "dontAsk", "plan")
--permission-prompts
--permission-prompt-tool
--append-system-prompt
--resume
--model
`);
  process.exit(0);
}

if (args[0] === "auth" && args[1] === "status") {
  const status = {
    loggedIn: loggedIn(),
    authMethod: loggedIn() ? "claude.ai" : "none",
    email: loggedIn() ? "user@example.com" : null,
    subscriptionType: loggedIn() ? "max" : null,
  };
  process.stdout.write(`${JSON.stringify(status, null, 2)}\n`);
  process.exit(loggedIn() ? 0 : 1);
}

if (args[0] === "auth" && args[1] === "login") {
  process.stdout.write("If the browser didn't open, visit: https://claude.ai/oauth/authorize?mock=1&client=ha-chat\n");
  process.stdout.write("Paste code here if prompted >\n");
  const rl = readline.createInterface({ input: process.stdin });
  rl.on("line", (line) => {
    const code = line.trim();
    if (code === "good-code") {
      mkdirSync(credsDir, { recursive: true });
      writeFileSync(credsFile, JSON.stringify({ mock: true, token: "stored" }));
      process.stdout.write("Login successful\n");
      rl.close();
      process.exit(0);
    }
    process.stderr.write("OAuth error: Invalid code\n");
    rl.close();
    process.exit(1);
  });
} else if (args.includes("-p") || args.includes("--print")) {
  const resumeIndex = args.indexOf("--resume");
  const sessionId =
    resumeIndex >= 0 && args[resumeIndex + 1] ? args[resumeIndex + 1] : randomUUID();
  write({
    type: "system",
    subtype: "init",
    session_id: sessionId,
    cwd: process.cwd(),
    model: "mock",
    permissionMode: "auto",
  });

  let pendingPermission = null;
  let slowTimer = null;
  const rl = readline.createInterface({ input: process.stdin });

  function finish(text, extra = {}) {
    write({
      type: "assistant",
      session_id: sessionId,
      message: {
        id: randomUUID(),
        role: "assistant",
        content: [
          { type: "thinking", thinking: "Considering the request." },
          { type: "text", text },
        ],
      },
    });
    write({
      type: "result",
      subtype: extra.subtype || "success",
      session_id: sessionId,
      is_error: Boolean(extra.is_error),
      result: text,
      duration_ms: 12,
    });
  }

  rl.on("line", (line) => {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }

    if (msg.type === "control_request" && msg.request?.subtype === "interrupt") {
      if (slowTimer) {
        clearInterval(slowTimer);
        slowTimer = null;
      }
      write({
        type: "result",
        subtype: "success",
        session_id: sessionId,
        is_error: false,
        result: "Interrupted",
        terminal_reason: "aborted_streaming",
      });
      return;
    }

    if (msg.type === "control_request" && msg.request?.subtype === "set_permission_mode") {
      write({
        type: "control_response",
        response: { subtype: "success", request_id: msg.request_id, response: { mode: msg.request.mode } },
      });
      return;
    }

    if (msg.type === "control_response" && pendingPermission) {
      const behavior = msg.response?.response?.behavior;
      const toolId = pendingPermission.toolId;
      pendingPermission = null;
      if (behavior === "allow") {
        write({
          type: "assistant",
          session_id: sessionId,
          message: {
            role: "assistant",
            content: [{ type: "tool_use", id: toolId, name: "Bash", input: { command: "ha core check" } }],
          },
        });
        write({
          type: "user",
          session_id: sessionId,
          message: {
            role: "user",
            content: [{ type: "tool_result", tool_use_id: toolId, content: "Configuration is valid" }],
          },
        });
        finish("Config check finished.");
      } else {
        finish("Okay, I will not run that command.");
      }
      return;
    }

    if (msg.type === "user") {
      const text = msg.message?.content?.[0]?.text || "";
      if (text.includes("NEED_PERMISSION")) {
        const requestId = "req_mock_1";
        pendingPermission = { requestId, toolId: "toolu_mock_1" };
        write({
          type: "control_request",
          request_id: requestId,
          request: {
            subtype: "can_use_tool",
            tool_name: "Bash",
            description: "Run ha core check",
            input: { command: "ha core check", description: "Run ha core check" },
          },
        });
        return;
      }
      if (text.includes("SLOW") || text.includes("DELAY")) {
        write({
          type: "system",
          subtype: "thinking_tokens",
          session_id: sessionId,
          estimated_tokens: 42,
          estimated_tokens_delta: 42,
        });
        let n = 0;
        const finishAfter = text.includes("DELAY") ? 20 : 0;
        slowTimer = setInterval(() => {
          n += 1;
          write({
            type: "stream_event",
            session_id: sessionId,
            event: {
              type: "content_block_delta",
              delta: { type: "text_delta", text: `tick${n} ` },
            },
          });
          if (finishAfter && n >= finishAfter) {
            clearInterval(slowTimer);
            slowTimer = null;
            finish(`Hello from mock: ${text}`);
          }
        }, 40);
        return;
      }
      if (text.includes("USE_TOOL")) {
        write({
          type: "stream_event",
          session_id: sessionId,
          event: {
            type: "content_block_start",
            content_block: { type: "tool_use", id: "toolu_read", name: "Read", input: { file_path: "/homeassistant/configuration.yaml" } },
          },
        });
        write({
          type: "user",
          session_id: sessionId,
          message: {
            role: "user",
            content: [{ type: "tool_result", tool_use_id: "toolu_read", content: "default_config:" }],
          },
        });
      }
      if (text.includes("MULTI_BLOCK")) {
        write({
          type: "stream_event",
          session_id: sessionId,
          event: { type: "content_block_start", content_block: { type: "thinking", thinking: "" } },
        });
        write({
          type: "stream_event",
          session_id: sessionId,
          event: { type: "content_block_delta", delta: { type: "thinking_delta", thinking: "Planning the reply." } },
        });
        write({
          type: "stream_event",
          session_id: sessionId,
          event: { type: "content_block_start", content_block: { type: "text", text: "" } },
        });
        write({
          type: "stream_event",
          session_id: sessionId,
          event: { type: "content_block_delta", delta: { type: "text_delta", text: "first." } },
        });
        write({
          type: "stream_event",
          session_id: sessionId,
          event: {
            type: "content_block_start",
            content_block: { type: "tool_use", id: "toolu_multi", name: "Bash", input: { command: "ha core check" } },
          },
        });
        write({
          type: "user",
          session_id: sessionId,
          message: {
            role: "user",
            content: [{ type: "tool_result", tool_use_id: "toolu_multi", content: "ok" }],
          },
        });
        write({
          type: "stream_event",
          session_id: sessionId,
          event: { type: "content_block_start", content_block: { type: "text", text: "" } },
        });
        write({
          type: "stream_event",
          session_id: sessionId,
          event: { type: "content_block_delta", delta: { type: "text_delta", text: "All four ran" } },
        });
        write({
          type: "assistant",
          session_id: sessionId,
          message: {
            id: randomUUID(),
            role: "assistant",
            content: [
              { type: "thinking", thinking: "Planning the reply." },
              { type: "text", text: "first." },
              { type: "tool_use", id: "toolu_multi", name: "Bash", input: { command: "ha core check" } },
              { type: "text", text: "All four ran" },
            ],
          },
        });
        write({
          type: "result",
          subtype: "success",
          session_id: sessionId,
          is_error: false,
          result: "All four ran",
          duration_ms: 12,
        });
        return;
      }
      const reply = text.includes("RESUME_CHECK")
        ? `Resumed ${sessionId}`
        : text.includes("TABLE")
          ? [
              "Here is the device summary:",
              "",
              "| Device | Count | Status |",
              "| :--- | ---: | :---: |",
              "| Hatch lights and clocks | 4 | **Not saved** |",
              "| Porch sensor | 1 | Saved |",
            ].join("\n")
          : `Hello from mock: ${text}`;
      write({
        type: "stream_event",
        session_id: sessionId,
        event: { type: "content_block_start", content_block: { type: "thinking", thinking: "" } },
      });
      write({
        type: "stream_event",
        session_id: sessionId,
        event: { type: "content_block_delta", delta: { type: "thinking_delta", thinking: "Considering the request." } },
      });
      write({
        type: "stream_event",
        session_id: sessionId,
        event: { type: "content_block_start", content_block: { type: "text", text: "" } },
      });
      for (const chunk of reply.match(/[\s\S]{1,8}/g) || [reply]) {
        write({
          type: "stream_event",
          session_id: sessionId,
          event: { type: "content_block_delta", delta: { type: "text_delta", text: chunk } },
        });
      }
      finish(reply);
    }
  });
} else {
  process.stderr.write(`mock-claude: unsupported args ${args.join(" ")}\n`);
  process.exit(1);
}

// Keep the credentials reader referenced so unused import lint does not matter.
void readFileSync;
