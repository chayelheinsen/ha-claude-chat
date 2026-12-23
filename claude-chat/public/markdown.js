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

    for (const line of lines) {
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
})(window);
