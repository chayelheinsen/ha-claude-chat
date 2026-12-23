import { mkdtempSync, mkdirSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createChatServer, type ChatServer } from "../src/server.js";

export const mockClaude = fileURLToPath(new URL("./mock-claude.mjs", import.meta.url));

export function tempDir(prefix = "ha-claude-chat-"): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

export async function startTestServer(options: { loggedIn?: boolean } = {}): Promise<{
  server: ChatServer;
  dataDir: string;
  homeDir: string;
  baseUrl: string;
}> {
  chmodSync(mockClaude, 0o755);
  const dataDir = tempDir();
  const homeDir = join(dataDir, "home");
  mkdirSync(homeDir, { recursive: true });
  mkdirSync(join(dataDir, "work"), { recursive: true });
  if (options.loggedIn !== false) {
    mkdirSync(join(homeDir, ".claude"), { recursive: true });
    writeFileSync(join(homeDir, ".claude", ".credentials.json"), JSON.stringify({ mock: true }));
  }
  writeFileSync(
    join(dataDir, "options.json"),
    JSON.stringify({
      oauth_token: "",
      working_dir: join(dataDir, "work"),
      default_model: "",
      permission_mode: "default",
    }),
  );
  process.env.HOME = homeDir;
  const server = await createChatServer({
    port: 0,
    dataDir,
    homeDir,
    claudeBin: mockClaude,
    optionsPath: join(dataDir, "options.json"),
    publicDir: fileURLToPath(new URL("../public", import.meta.url)),
    options: {
      oauthToken: "",
      workingDir: join(dataDir, "work"),
      defaultModel: "",
      permissionMode: "default",
    },
  });
  const port = await server.listen();
  return { server, dataDir, homeDir, baseUrl: `http://127.0.0.1:${port}` };
}

export async function waitFor(
  predicate: () => boolean | Promise<boolean>,
  timeoutMs = 5000,
): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("Timed out waiting for condition");
}
