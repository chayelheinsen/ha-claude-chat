const SECRET_ENV_KEYS = [
  "CLAUDE_CODE_OAUTH_TOKEN",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "SUPERVISOR_TOKEN",
  "HASSIO_TOKEN",
];

const SECRET_PATTERNS: RegExp[] = [
  /(?:sk-ant-|sk-)[A-Za-z0-9_\-]{8,}/g,
  /Bearer\s+[A-Za-z0-9._\-]+/gi,
  /CLAUDE_CODE_OAUTH_TOKEN\s*[=:]\s*\S+/gi,
  /oauth_token["']?\s*[:=]\s*["']?[^"',\s]+/gi,
];

export function redactSecrets(value: string, extraSecrets: string[] = []): string {
  let out = value;
  for (const secret of extraSecrets) {
    if (secret && secret.length >= 6) {
      out = out.split(secret).join("[redacted]");
    }
  }
  for (const key of SECRET_ENV_KEYS) {
    const envValue = process.env[key];
    if (envValue && envValue.length >= 6) {
      out = out.split(envValue).join("[redacted]");
    }
  }
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, "[redacted]");
  }
  return out;
}

export function safeLog(message: string, extraSecrets: string[] = []): void {
  const line = redactSecrets(message, extraSecrets);
  process.stdout.write(`${line}\n`);
}

export function safeError(message: string, extraSecrets: string[] = []): void {
  const line = redactSecrets(message, extraSecrets);
  process.stderr.write(`${line}\n`);
}
