export class JsonlParser {
  private buffer = "";

  push(chunk: string): unknown[] {
    this.buffer += chunk;
    const lines = this.buffer.split(/\r?\n/);
    this.buffer = lines.pop() ?? "";
    const events: unknown[] = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        continue;
      }
      try {
        events.push(JSON.parse(trimmed));
      } catch {
        // Ignore non-JSON stdout such as CLI banners.
      }
    }
    return events;
  }

  flush(): unknown[] {
    const leftover = this.buffer.trim();
    this.buffer = "";
    if (!leftover) {
      return [];
    }
    try {
      return [JSON.parse(leftover)];
    } catch {
      return [];
    }
  }
}

export function encodeJsonl(value: unknown): string {
  return `${JSON.stringify(value)}\n`;
}
