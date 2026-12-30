export interface ParsedStreamEvent {
  kind:
    | "init"
    | "text_delta"
    | "text_start"
    | "thinking_delta"
    | "thinking"
    | "assistant"
    | "tool_use"
    | "tool_result"
    | "permission"
    | "status"
    | "result"
    | "control_response"
    | "ignore";
  sessionId?: string;
  text?: string;
  toolId?: string;
  toolName?: string;
  toolInput?: unknown;
  toolOutput?: string;
  isError?: boolean;
  requestId?: string;
  description?: string;
  resultText?: string;
  raw?: unknown;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object") {
    return value as Record<string, unknown>;
  }
  return null;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function contentBlocks(message: unknown): Record<string, unknown>[] {
  const rec = asRecord(message);
  const content = rec?.content;
  if (!Array.isArray(content)) {
    return [];
  }
  return content.filter((item): item is Record<string, unknown> => Boolean(asRecord(item)));
}

export function friendlySystemStatus(event: Record<string, unknown>): string | undefined {
  const subtype = asString(event.subtype);
  if (!subtype || subtype === "init") {
    return undefined;
  }
  if (subtype === "api_retry") {
    const attempt = event.attempt ?? "?";
    const error = asString(event.error) ?? "retrying";
    return `API ${error}, retry ${attempt}`;
  }
  if (subtype === "thinking_tokens" || subtype === "thinking") {
    return "Thinking…";
  }
  if (subtype === "status") {
    const status = asString(event.status);
    if (!status) {
      return undefined;
    }
    if (status === "compacting") {
      return "Compacting…";
    }
    return "Working…";
  }
  if (subtype === "compact_boundary") {
    return undefined;
  }
  return "Working…";
}

function toolResultText(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((item) => {
        const rec = asRecord(item);
        if (rec && typeof rec.text === "string") {
          return rec.text;
        }
        return typeof item === "string" ? item : JSON.stringify(item);
      })
      .join("\n");
  }
  if (content == null) {
    return "";
  }
  return JSON.stringify(content);
}

export function summarizeTool(name: string, input: unknown): string {
  const rec = asRecord(input) ?? {};
  const command = asString(rec.command);
  const filePath = asString(rec.file_path) ?? asString(rec.path);
  const pattern = asString(rec.pattern);
  const description = asString(rec.description);
  if (command) {
    return command.length > 80 ? `${command.slice(0, 77)}...` : command;
  }
  if (filePath) {
    return filePath;
  }
  if (pattern) {
    return pattern;
  }
  if (description) {
    return description;
  }
  if (name === "AskUserQuestion") {
    return "Question for you";
  }
  return name;
}

export function parseClaudeEvent(event: unknown): ParsedStreamEvent[] {
  const rec = asRecord(event);
  if (!rec || typeof rec.type !== "string") {
    return [{ kind: "ignore", raw: event }];
  }

  const sessionId = asString(rec.session_id);

  if (rec.type === "system") {
    if (rec.subtype === "init") {
      return [{ kind: "init", sessionId, raw: event }];
    }
    const text = friendlySystemStatus(rec);
    return text ? [{ kind: "status", sessionId, text, raw: event }] : [{ kind: "ignore", sessionId, raw: event }];
  }

  if (rec.type === "stream_event") {
    const inner = asRecord(rec.event);
    if (!inner) {
      return [{ kind: "ignore", sessionId, raw: event }];
    }
    if (inner.type === "content_block_delta") {
      const delta = asRecord(inner.delta);
      if (delta?.type === "text_delta" && typeof delta.text === "string") {
        return [{ kind: "text_delta", sessionId, text: delta.text, raw: event }];
      }
      if (
        (delta?.type === "thinking_delta" || delta?.type === "reasoning_delta") &&
        typeof delta.thinking === "string"
      ) {
        return [{ kind: "thinking_delta", sessionId, text: delta.thinking, raw: event }];
      }
      if (delta?.type === "thinking_delta" && typeof delta.text === "string") {
        return [{ kind: "thinking_delta", sessionId, text: delta.text, raw: event }];
      }
    }
    if (inner.type === "content_block_start") {
      const block = asRecord(inner.content_block);
      if (block?.type === "tool_use") {
        return [
          {
            kind: "tool_use",
            sessionId,
            toolId: asString(block.id),
            toolName: asString(block.name) ?? "Tool",
            toolInput: block.input ?? {},
            raw: event,
          },
        ];
      }
      if (block?.type === "text") {
        const started: ParsedStreamEvent[] = [{ kind: "text_start", sessionId, raw: event }];
        if (typeof block.text === "string" && block.text) {
          started.push({ kind: "text_delta", sessionId, text: block.text, raw: event });
        }
        return started;
      }
      if (block?.type === "thinking") {
        return [{ kind: "ignore", sessionId, raw: event }];
      }
    }
    return [{ kind: "ignore", sessionId, raw: event }];
  }

  if (rec.type === "assistant") {
    const blocks = contentBlocks(rec.message);
    const parsed: ParsedStreamEvent[] = [];
    for (const block of blocks) {
      if (block.type === "text" && typeof block.text === "string") {
        parsed.push({ kind: "assistant", sessionId, text: block.text, raw: event });
      } else if (block.type === "thinking" && typeof block.thinking === "string") {
        parsed.push({ kind: "thinking", sessionId, text: block.thinking, raw: event });
      } else if (block.type === "tool_use") {
        parsed.push({
          kind: "tool_use",
          sessionId,
          toolId: asString(block.id),
          toolName: asString(block.name) ?? "Tool",
          toolInput: block.input ?? {},
          raw: event,
        });
      }
    }
    return parsed.length ? parsed : [{ kind: "ignore", sessionId, raw: event }];
  }

  if (rec.type === "user") {
    const blocks = contentBlocks(rec.message);
    const parsed: ParsedStreamEvent[] = [];
    for (const block of blocks) {
      if (block.type === "tool_result") {
        parsed.push({
          kind: "tool_result",
          sessionId,
          toolId: asString(block.tool_use_id),
          toolOutput: toolResultText(block.content),
          isError: Boolean(block.is_error),
          raw: event,
        });
      }
    }
    return parsed.length ? parsed : [{ kind: "ignore", sessionId, raw: event }];
  }

  if (rec.type === "control_request") {
    const request = asRecord(rec.request);
    if (request?.subtype === "can_use_tool") {
      return [
        {
          kind: "permission",
          sessionId,
          requestId: asString(rec.request_id),
          toolName: asString(request.tool_name) ?? "Tool",
          toolInput: request.input ?? {},
          description:
            asString(request.description) ??
            asString(request.decision_reason) ??
            `Allow ${asString(request.tool_name) ?? "this tool"}?`,
          raw: event,
        },
      ];
    }
    return [{ kind: "ignore", sessionId, raw: event }];
  }

  if (rec.type === "control_response") {
    return [{ kind: "control_response", sessionId, raw: event }];
  }

  if (rec.type === "result") {
    const isError = Boolean(rec.is_error);
    const resultText = asString(rec.result) ?? asString(rec.error) ?? "";
    return [
      {
        kind: "result",
        sessionId,
        isError,
        resultText,
        text: resultText,
        raw: event,
      },
    ];
  }

  if (rec.type === "tool_progress") {
    const name = asString(rec.tool_name) ?? "Tool";
    return [{ kind: "status", sessionId, text: `Running ${name}…`, raw: event }];
  }

  return [{ kind: "ignore", sessionId, raw: event }];
}

export function userTurnPayload(text: string): unknown {
  return {
    type: "user",
    message: {
      role: "user",
      content: [{ type: "text", text }],
    },
  };
}

export function permissionAllowPayload(requestId: string, input: unknown): unknown {
  return {
    type: "control_response",
    response: {
      subtype: "success",
      request_id: requestId,
      response: {
        behavior: "allow",
        updatedInput: input ?? {},
      },
    },
  };
}

export function permissionDenyPayload(requestId: string, message = "User denied this action"): unknown {
  return {
    type: "control_response",
    response: {
      subtype: "success",
      request_id: requestId,
      response: {
        behavior: "deny",
        message,
      },
    },
  };
}

export function interruptPayload(requestId: string): unknown {
  return {
    type: "control_request",
    request_id: requestId,
    request: { subtype: "interrupt" },
  };
}

export function setPermissionModePayload(requestId: string, mode: string): unknown {
  return {
    type: "control_request",
    request_id: requestId,
    request: { subtype: "set_permission_mode", mode },
  };
}

export interface TurnAccumulator {
  text: string;
  thinking: string;
}

export interface AccumulatorUpdate {
  textAppend?: string;
  thinkingAppend?: string;
}

export function createTurnAccumulator(): {
  snapshot: () => TurnAccumulator;
  apply: (event: ParsedStreamEvent) => AccumulatorUpdate;
} {
  let text = "";
  let thinking = "";
  let sawTextDelta = false;
  let sawThinkingDelta = false;
  let needsTextBreak = false;

  const appendBreakIfNeeded = (): string => {
    needsTextBreak = false;
    if (!text || text.endsWith("\n\n")) {
      return "";
    }
    text += "\n\n";
    return "\n\n";
  };

  return {
    snapshot: () => ({ text, thinking }),
    apply: (event) => {
      if (event.kind === "text_start") {
        if (text) {
          needsTextBreak = true;
          const gap = appendBreakIfNeeded();
          return gap ? { textAppend: gap } : {};
        }
        return {};
      }
      if (event.kind === "text_delta" && event.text) {
        sawTextDelta = true;
        let prefix = "";
        if (needsTextBreak) {
          prefix = appendBreakIfNeeded();
        }
        text += event.text;
        return { textAppend: prefix + event.text };
      }
      if (event.kind === "thinking_delta" && event.text) {
        sawThinkingDelta = true;
        thinking += event.text;
        return { thinkingAppend: event.text };
      }
      if (event.kind === "thinking" && event.text) {
        if (sawThinkingDelta) {
          if (!thinking) {
            thinking = event.text;
            return { thinkingAppend: event.text };
          }
          return {};
        }
        if (thinking === event.text || thinking.includes(event.text)) {
          return {};
        }
        const prefix = thinking && !thinking.endsWith("\n") ? "\n" : "";
        thinking += prefix + event.text;
        return { thinkingAppend: prefix + event.text };
      }
      if (event.kind === "assistant" && event.text) {
        if (sawTextDelta) {
          return {};
        }
        let prefix = "";
        if (text) {
          needsTextBreak = true;
          prefix = appendBreakIfNeeded();
        }
        text += event.text;
        return { textAppend: prefix + event.text };
      }
      if (event.kind === "tool_use") {
        if (text) {
          needsTextBreak = true;
        }
        return {};
      }
      return {};
    },
  };
}
