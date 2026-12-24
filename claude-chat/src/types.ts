export type PermissionMode = "default" | "acceptEdits" | "plan";

export type ChatRole = "user" | "assistant" | "system";

export interface ToolCard {
  id: string;
  name: string;
  summary: string;
  input: unknown;
  output?: string;
  isError?: boolean;
  status: "running" | "done" | "error";
}

export interface PermissionCard {
  requestId: string;
  toolName: string;
  description: string;
  input: unknown;
  status: "pending" | "allowed" | "denied";
}

export interface ChatMessage {
  id: string;
  role: ChatRole;
  text: string;
  thinking?: string;
  tools?: ToolCard[];
  permission?: PermissionCard;
  createdAt: string;
}

export interface SessionRecord {
  id: string;
  claudeSessionId: string | null;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface SessionSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  preview: string;
}

export interface AuthStatus {
  loggedIn: boolean;
  authMethod: string | null;
  email: string | null;
  subscriptionType: string | null;
  loginInProgress: boolean;
  loginUrl: string | null;
  loginError: string | null;
}

export interface AppOptions {
  oauthToken: string;
  workingDir: string;
  defaultModel: string;
  permissionMode: PermissionMode;
}

export type ClientEvent =
  | { type: "hello" }
  | { type: "send"; sessionId?: string; text: string }
  | { type: "abort"; sessionId?: string }
  | { type: "permission"; requestId: string; behavior: "allow" | "deny" }
  | { type: "set_permission_mode"; mode: PermissionMode }
  | { type: "switch_session"; sessionId: string }
  | { type: "new_session" }
  | { type: "rename_session"; sessionId: string; title: string }
  | { type: "delete_session"; sessionId: string };

export type ServerEvent =
  | {
      type: "state";
      sessions: SessionSummary[];
      activeSessionId: string | null;
      session: SessionRecord | null;
      auth: AuthStatus;
      permissionMode: PermissionMode;
      streaming: boolean;
      workingDir: string;
    }
  | { type: "session"; session: SessionRecord; sessions: SessionSummary[] }
  | { type: "delta"; sessionId: string; messageId: string; text: string }
  | { type: "thinking"; sessionId: string; messageId: string; text: string }
  | { type: "status"; sessionId: string; text: string }
  | { type: "tool_use"; sessionId: string; messageId: string; tool: ToolCard }
  | { type: "tool_result"; sessionId: string; messageId: string; tool: ToolCard }
  | {
      type: "permission_request";
      sessionId: string;
      messageId: string;
      permission: PermissionCard;
    }
  | { type: "turn_end"; sessionId: string; session: SessionRecord; error?: string }
  | { type: "auth"; auth: AuthStatus }
  | { type: "error"; message: string };
