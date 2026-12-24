(function (global) {
  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderInline(text) {
    let html = escapeHtml(text);
    html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
    html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    html = html.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    html = html.replace(
      /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>',
    );
    return html;
  }

  function splitTableRow(line) {
    let value = String(line || "").trim();
    if (value.startsWith("|")) {
      value = value.slice(1);
    }
    if (value.endsWith("|")) {
      value = value.slice(0, -1);
    }
    const cells = [];
    let current = "";
    for (let i = 0; i < value.length; i += 1) {
      const char = value[i];
      if (char === "\\" && value[i + 1] === "|") {
        current += "|";
        i += 1;
        continue;
      }
      if (char === "|") {
        cells.push(current.trim());
        current = "";
        continue;
      }
      current += char;
    }
    cells.push(current.trim());
    return cells;
  }

  function isTableRow(line) {
    const trimmed = String(line || "").trim();
    if (!trimmed || trimmed.startsWith("#") || /^[-*]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed)) {
      return false;
    }
    return trimmed.includes("|");
  }

  function isSeparatorRow(line) {
    if (!isTableRow(line)) {
      return false;
    }
    const cells = splitTableRow(line);
    return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell.replace(/\s+/g, "")));
  }

  function alignmentOf(cell) {
    const token = String(cell || "").replace(/\s+/g, "");
    const left = token.startsWith(":");
    const right = token.endsWith(":");
    if (left && right) {
      return "center";
    }
    if (right) {
      return "right";
    }
    if (left) {
      return "left";
    }
    return "";
  }

  function renderTable(headerLine, separatorLine, bodyLines) {
    const headers = splitTableRow(headerLine);
    const alignments = splitTableRow(separatorLine).map(alignmentOf);
    const columnCount = Math.max(headers.length, alignments.length, 1);

    function cellHtml(tag, value, index) {
      const align = alignments[index] ? ' style="text-align:' + alignments[index] + '"' : "";
      return "<" + tag + align + ">" + renderInline(value || "") + "</" + tag + ">";
    }

    const head =
      "<thead><tr>" +
      Array.from({ length: columnCount }, function (_, index) {
        return cellHtml("th", headers[index] || "", index);
      }).join("") +
      "</tr></thead>";

    const body =
      "<tbody>" +
      bodyLines
        .map(function (line) {
          const cells = splitTableRow(line);
          return (
            "<tr>" +
            Array.from({ length: columnCount }, function (_, index) {
              return cellHtml("td", cells[index] || "", index);
            }).join("") +
            "</tr>"
          );
        })
        .join("") +
      "</tbody>";

    return '<div class="table-wrap"><table>' + head + body + "</table></div>";
  }

  function renderMarkdown(source) {
    const text = String(source || "");
    const parts = [];
    const fence = /```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g;
    let last = 0;
    let match;
    while ((match = fence.exec(text))) {
      if (match.index > last) {
        parts.push({ type: "text", value: text.slice(last, match.index) });
      }
      parts.push({ type: "code", lang: match[1] || "", value: match[2].replace(/\n$/, "") });
      last = match.index + match[0].length;
    }
    if (last < text.length) {
      parts.push({ type: "text", value: text.slice(last) });
    }

    return parts
      .map((part) => {
        if (part.type === "code") {
          const encoded = encodeURIComponent(part.value);
          return (
            '<div class="code-block">' +
            '<div class="code-head"><span>' +
            escapeHtml(part.lang || "code") +
            '</span><button type="button" class="copy-btn" data-code="' +
            encoded +
            '">Copy</button></div>' +
            "<pre><code>" +
            escapeHtml(part.value) +
            "</code></pre></div>"
          );
        }
        return renderTextBlock(part.value);
      })
      .join("");
  }

  function renderTextBlock(text) {
    const lines = text.replace(/\r\n/g, "\n").split("\n");
    const html = [];
    let listType = null;

    function closeList() {
      if (listType) {
        html.push(listType === "ol" ? "</ol>" : "</ul>");
        listType = null;
      }
    }

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const next = lines[i + 1];
      if (isTableRow(line) && next && isSeparatorRow(next)) {
        closeList();
        const body = [];
        i += 2;
        while (i < lines.length && isTableRow(lines[i]) && !isSeparatorRow(lines[i])) {
          body.push(lines[i]);
          i += 1;
        }
        i -= 1;
        html.push(renderTable(line, next, body));
        continue;
      }

      const heading = line.match(/^(#{1,3})\s+(.*)$/);
      const ul = line.match(/^\s*[-*]\s+(.*)$/);
      const ol = line.match(/^\s*\d+\.\s+(.*)$/);
      if (heading) {
        closeList();
        const level = heading[1].length;
        html.push("<h" + level + ">" + renderInline(heading[2]) + "</h" + level + ">");
      } else if (ul) {
        if (listType !== "ul") {
          closeList();
          html.push("<ul>");
          listType = "ul";
        }
        html.push("<li>" + renderInline(ul[1]) + "</li>");
      } else if (ol) {
        if (listType !== "ol") {
          closeList();
          html.push("<ol>");
          listType = "ol";
        }
        html.push("<li>" + renderInline(ol[1]) + "</li>");
      } else if (!line.trim()) {
        closeList();
      } else {
        closeList();
        html.push("<p>" + renderInline(line) + "</p>");
      }
    }
    closeList();
    return html.join("");
  }

  global.renderMarkdown = renderMarkdown;
})(typeof window !== "undefined" ? window : globalThis);
