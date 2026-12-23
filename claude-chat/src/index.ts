import { createChatServer } from "./server.js";
import { safeError } from "./redact.js";

const server = await createChatServer();
await server.listen();

const shutdown = async () => {
  await server.close();
  process.exit(0);
};

process.on("SIGINT", () => {
  void shutdown();
});
process.on("SIGTERM", () => {
  void shutdown();
});
process.on("uncaughtException", (error) => {
  safeError(`Uncaught exception: ${error.message}`);
});
