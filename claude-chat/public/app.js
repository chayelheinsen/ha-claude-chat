(function () {
  const transcript = document.getElementById("transcript");
  const input = document.getElementById("input");
  const composer = document.getElementById("composer");
  const sendBtn = document.getElementById("sendBtn");
  const steerBtn = document.getElementById("steerBtn");
  const queueTray = document.getElementById("queueTray");
  const stopBtn = document.getElementById("stopBtn");
  const newChatBtn = document.getElementById("newChatBtn");
  const menuBtn = document.getElementById("menuBtn");
  const drawer = document.getElementById("drawer");
  const drawerScrim = document.getElementById("drawerScrim");
  const closeDrawerBtn = document.getElementById("closeDrawerBtn");
  const sessionList = document.getElementById("sessionList");
  const sessionTitle = document.getElementById("sessionTitle");
  const statusLine = document.getElementById("statusLine");
  const statusDot = document.getElementById("statusDot");
  const authBtn = document.getElementById("authBtn");
  const authModal = document.getElementById("authModal");
  const authSummary = document.getElementById("authSummary");
  const loginLink = document.getElementById("loginLink");
  const loginCode = document.getElementById("loginCode");
  const authError = document.getElementById("authError");
  const startLoginBtn = document.getElementById("startLoginBtn");
  const submitCodeBtn = document.getElementById("submitCodeBtn");
  const closeAuthBtn = document.getElementById("closeAuthBtn");
  const statusToast = document.getElementById("statusToast");

  const state = {
    sessions: [],
    activeSessionId: null,
    session: null,
    auth: { loggedIn: false },
    streaming: false,
    stickToBottom: true,
  };

  function queuedItems() {
    return state.session?.queue || [];
  }

  let socket = null;
  let reconnectTimer = null;
  const openTools = new Set();
  let toolsGroupOpen = false;

  function apiUrl(path) {
    return path.replace(/^\//, "");
  }

  function wsUrl() {
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const base = document.querySelector("base")?.href || location.href;
    const url = new URL("api/ws", base);
    return proto + "//" + url.host + url.pathname;
  }

  function setStatus(text, kind) {
    statusLine.textContent = text;
    statusDot.setAttribute("data-state", kind || "ready");
  }

  function connect() {
    if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
      return;
    }
    socket = new WebSocket(wsUrl());
    socket.addEventListener("open", function () {
      setStatus("Connected", "ready");
    });
    socket.addEventListener("message", function (event) {
      try {
        handleEvent(JSON.parse(event.data));
      } catch (err) {
        console.error(err);
      }
    });
    socket.addEventListener("close", function () {
      setStatus("Reconnecting…", "connecting");
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(connect, 1200);
    });
  }

  function send(event) {
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      connect();
      return;
    }
    socket.send(JSON.stringify(event));
  }

  function handleEvent(event) {
    if (event.type === "state") {
      Object.assign(state, {
        sessions: event.sessions || [],
        activeSessionId: event.activeSessionId,
        session: event.session,
        auth: event.auth || state.auth,
        streaming: Boolean(event.streaming),
      });
      renderAll();
      return;
    }
    if (event.type === "session") {
      state.session = event.session;
      state.sessions = event.sessions || state.sessions;
      state.activeSessionId = event.session?.id || state.activeSessionId;
      if (typeof event.streaming === "boolean") {
        state.streaming = event.streaming;
      }
      renderAll();
      return;
    }
    if (event.type === "delta") {
      const message = findMessage(event.messageId);
      if (message) {
        message.text = (message.text || "") + event.text;
        renderTranscript();
      }
      showWorkStatus("Writing…");
      return;
    }
    if (event.type === "thinking") {
      const message = findMessage(event.messageId);
      if (message) {
        message.thinking = (message.thinking || "") + event.text;
        renderTranscript();
      }
      showWorkStatus("Thinking…");
      return;
    }
    if (event.type === "tool_use" || event.type === "tool_result") {
      const message = findMessage(event.messageId);
      if (message) {
        message.tools = message.tools || [];
        const index = message.tools.findIndex(function (tool) {
          return tool.id === event.tool.id;
        });
        if (index >= 0) message.tools[index] = event.tool;
        else message.tools.push(event.tool);
        renderTranscript();
      }
      if (event.type === "tool_use") {
        showWorkStatus("Running " + (event.tool?.name || "tool") + "…");
      }
      return;
    }
    if (event.type === "permission_request") {
      const message = findMessage(event.messageId);
      if (message) {
        message.permission = event.permission;
        renderTranscript();
      }
      return;
    }
    if (event.type === "status") {
      if (event.text) showWorkStatus(event.text);
      return;
    }
    if (event.type === "turn_end") {
      state.streaming = Boolean(event.streaming);
      state.session = event.session;
      if (event.error) showToast(event.error);
      else if (!state.streaming) hideWorkStatus();
      renderAll();
      return;
    }
    if (event.type === "auth") {
      state.auth = event.auth;
      renderAuth();
      return;
    }
    if (event.type === "error") {
      showToast(event.message);
    }
  }

  function findMessage(id) {
    return state.session?.messages?.find(function (message) {
      return message.id === id;
    });
  }

  function renderAll() {
    sessionTitle.textContent = state.session?.title || "Claude Chat";
    stopBtn.classList.toggle("hidden", !state.streaming);
    sendBtn.disabled = false;
    sendBtn.textContent = state.streaming ? "Queue" : "Send";
    sendBtn.setAttribute("aria-label", state.streaming ? "Queue" : "Send");
    input.disabled = false;
    renderSteerButton();
    renderQueue();
    renderAuth();
    renderSessions();
    renderTranscript();
    if (state.streaming) {
      if (statusToast.classList.contains("hidden")) showWorkStatus("Working…");
    } else if (!statusToast.classList.contains("error")) {
      hideWorkStatus();
    }
  }

  function renderSteerButton() {
    const show = state.streaming && Boolean(input.value.trim());
    steerBtn.classList.toggle("hidden", !show);
  }

  function renderQueue() {
    const items = queuedItems();
    if (!items.length) {
      queueTray.classList.add("hidden");
      queueTray.innerHTML = "";
      pinTranscript();
      return;
    }
    queueTray.classList.remove("hidden");
    const paused = Boolean(state.session?.queuePaused) && !state.streaming;
    queueTray.innerHTML =
      (paused ? '<div class="queue-paused">Queue paused. Steer a message or send another to continue.</div>' : "") +
      items
        .map(function (item) {
          return (
            '<div class="queue-chip" data-queue-id="' +
            escapeHtml(item.id) +
            '"><div class="queue-text"></div>' +
            '<button type="button" class="queue-steer" data-steer="' +
            escapeHtml(item.id) +
            '">Steer</button>' +
            '<button type="button" class="queue-remove" data-remove="' +
            escapeHtml(item.id) +
            '" aria-label="Remove queued message">×</button></div>'
          );
        })
        .join("");
    Array.prototype.forEach.call(queueTray.querySelectorAll(".queue-chip"), function (chip, index) {
      chip.querySelector(".queue-text").textContent = items[index].text;
    });
    pinTranscript();
  }

  function renderAuth() {
    const loggedIn = Boolean(state.auth?.loggedIn);
    authBtn.setAttribute("aria-label", loggedIn ? "Account" : "Sign in");
    authBtn.title = loggedIn ? "Account" : "Sign in";
    if (loggedIn) {
      const bits = [state.auth.email, state.auth.subscriptionType, state.auth.authMethod].filter(Boolean);
      authSummary.textContent = bits.length ? "Signed in: " + bits.join(" · ") : "Signed in with Claude.";
      setStatus(state.streaming ? "Working…" : "Ready", state.streaming ? "working" : "ready");
    } else {
      authSummary.textContent = "Sign in with your Claude Pro, Max, or Ultra subscription.";
      setStatus("Sign in", "signin");
    }
    if (state.auth?.loginUrl) {
      loginLink.href = state.auth.loginUrl;
      loginLink.classList.remove("hidden");
    } else {
      loginLink.classList.add("hidden");
    }
    if (state.auth?.loginError) {
      authError.textContent = state.auth.loginError;
      authError.classList.remove("hidden");
    } else {
      authError.classList.add("hidden");
    }
  }

  function renderSessions() {
    sessionList.innerHTML = "";
    state.sessions.forEach(function (session) {
      const row = document.createElement("div");
      row.className = "session-item" + (session.id === state.activeSessionId ? " active" : "");
      row.innerHTML =
        '<button type="button" class="session-open" data-open="' +
        session.id +
        '"><strong></strong><span></span></button>' +
        '<button type="button" class="icon-btn" data-rename="' +
        session.id +
        '" aria-label="Rename">✎</button>' +
        '<button type="button" class="icon-btn" data-delete="' +
        session.id +
        '" aria-label="Delete">✕</button>';
      row.querySelector("strong").textContent = session.title;
      row.querySelector("span").textContent = session.preview || "Empty chat";
      sessionList.appendChild(row);
    });
  }

  function captureOpenTools() {
    transcript.querySelectorAll("details.tool-card[open]").forEach(function (node) {
      const id = node.getAttribute("data-tool-id");
      if (id) openTools.add(id);
    });
    transcript.querySelectorAll("details.tool-card:not([open])").forEach(function (node) {
      const id = node.getAttribute("data-tool-id");
      if (id) openTools.delete(id);
    });
    const group = transcript.querySelector("details.tool-group");
    if (group) toolsGroupOpen = group.open;
  }

  function renderTranscript() {
    captureOpenTools();
    const messages = state.session?.messages || [];
    if (!messages.length) {
      transcript.innerHTML =
        '<div class="empty"><h2>Ask Claude about Home Assistant</h2>' +
        "<p>This chat uses your Claude subscription and can read your HA config.</p>" +
        '<div class="quick-prompts">' +
        '<button type="button" data-prompt="Check HA config">Check HA config</button>' +
        '<button type="button" data-prompt="Check recent HA logs">Check recent HA logs</button>' +
        '<button type="button" data-prompt="Review my automations">Review my automations</button>' +
        "</div></div>";
      return;
    }
    transcript.innerHTML = messages.map(renderMessage).join("");
    pinTranscript();
  }

  function renderTool(tool) {
    const open = openTools.has(tool.id) ? " open" : "";
    return (
      '<details class="tool-card" data-tool-id="' +
      escapeHtml(tool.id) +
      '"' +
      open +
      "><summary><span class=\"tool-name\">" +
      escapeHtml(tool.name) +
      '</span><span class="tool-summary">' +
      escapeHtml(tool.summary || "") +
      "</span></summary><pre>" +
      escapeHtml(JSON.stringify(tool.input || {}, null, 2)) +
      "</pre>" +
      (tool.output ? "<pre>" + escapeHtml(tool.output) + "</pre>" : "") +
      "</details>"
    );
  }

  function renderTools(tools) {
    if (!tools.length) return "";
    const cards = tools.map(renderTool).join("");
    if (tools.length === 1) return cards;
    return (
      '<details class="tool-group"' +
      (toolsGroupOpen ? " open" : "") +
      "><summary>Used " +
      tools.length +
      " tools</summary>" +
      cards +
      "</details>"
    );
  }

  function renderMessage(message) {
    const tools = renderTools(message.tools || []);
    let permission = "";
    if (message.permission) {
      const pending = message.permission.status === "pending";
      permission =
        '<div class="perm-card"><div class="perm-head"><span class="tool-name">' +
        escapeHtml(message.permission.toolName) +
        "</span></div><p style=\"padding:0 12px\">" +
        escapeHtml(message.permission.description || "") +
        "</p><pre>" +
        escapeHtml(JSON.stringify(message.permission.input || {}, null, 2)) +
        "</pre>" +
        (pending
          ? '<div class="perm-actions"><button type="button" class="perm-btn allow" data-allow="' +
            message.permission.requestId +
            '">Allow</button><button type="button" class="perm-btn deny" data-deny="' +
            message.permission.requestId +
            '">Deny</button></div>'
          : "<p style=\"padding:0 12px 12px\">" + escapeHtml(message.permission.status) + "</p>") +
        "</div>";
    }
    const thinking = message.thinking
      ? '<div class="thinking">' + escapeHtml(message.thinking) + "</div>"
      : "";
    const body =
      message.role === "assistant"
        ? '<div class="markdown">' + window.renderMarkdown(message.text || (state.streaming ? "…" : "")) + "</div>"
        : "<div>" + escapeHtml(message.text || "") + "</div>";
    return (
      '<article class="msg ' +
      message.role +
      '"><div class="bubble">' +
      thinking +
      body +
      tools +
      permission +
      "</div></article>"
    );
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function pinTranscript() {
    if (state.stickToBottom) {
      transcript.scrollTop = transcript.scrollHeight;
    }
  }

  function showWorkStatus(text) {
    statusToast.textContent = text;
    statusToast.classList.remove("hidden", "error");
    clearTimeout(showToast.timer);
    pinTranscript();
  }

  function hideWorkStatus() {
    statusToast.classList.add("hidden");
    statusToast.classList.remove("error");
    pinTranscript();
  }

  function showToast(text) {
    statusToast.textContent = text;
    statusToast.classList.remove("hidden");
    statusToast.classList.add("error");
    clearTimeout(showToast.timer);
    pinTranscript();
    showToast.timer = setTimeout(function () {
      if (state.streaming) {
        showWorkStatus("Working…");
        return;
      }
      hideWorkStatus();
    }, 2400);
  }

  function openDrawer(open) {
    drawer.classList.toggle("hidden", !open);
    drawerScrim.classList.toggle("hidden", !open);
    drawer.setAttribute("aria-hidden", open ? "false" : "true");
  }

  transcript.addEventListener("scroll", function () {
    const distance = transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight;
    state.stickToBottom = distance < 48;
  });

  transcript.addEventListener("click", function (event) {
    const target = event.target;
    if (!target || target.nodeType !== 1) return;
    const prompt = target.getAttribute("data-prompt");
    if (prompt) {
      input.value = prompt;
      composer.requestSubmit();
      return;
    }
    const copy = target.closest(".copy-btn");
    if (copy) {
      const code = decodeURIComponent(copy.getAttribute("data-code") || "");
      navigator.clipboard.writeText(code).then(function () {
        copy.textContent = "Copied";
        setTimeout(function () {
          copy.textContent = "Copy";
        }, 1200);
      });
      return;
    }
    const allow = target.getAttribute("data-allow");
    const deny = target.getAttribute("data-deny");
    if (allow) send({ type: "permission", requestId: allow, behavior: "allow" });
    if (deny) send({ type: "permission", requestId: deny, behavior: "deny" });
  });

  sessionList.addEventListener("click", function (event) {
    const target = event.target.closest("button");
    if (!target) return;
    const open = target.getAttribute("data-open");
    const rename = target.getAttribute("data-rename");
    const del = target.getAttribute("data-delete");
    if (open) {
      send({ type: "switch_session", sessionId: open });
      openDrawer(false);
    } else if (rename) {
      const title = prompt("Rename chat", "");
      if (title) send({ type: "rename_session", sessionId: rename, title: title });
    } else if (del) {
      if (confirm("Delete this chat?")) send({ type: "delete_session", sessionId: del });
    }
  });

  function submitComposer(mode) {
    const text = input.value.trim();
    if (!text) return;
    if (!state.streaming) {
      state.streaming = true;
      stopBtn.classList.remove("hidden");
      setStatus("Working…", "working");
      showWorkStatus("Working…");
    }
    send({
      type: "send",
      sessionId: state.activeSessionId,
      text: text,
      mode: mode || "queue",
    });
    input.value = "";
    input.style.height = "44px";
    renderSteerButton();
  }

  composer.addEventListener("submit", function (event) {
    event.preventDefault();
    submitComposer("queue");
  });

  steerBtn.addEventListener("click", function () {
    submitComposer("steer");
  });

  queueTray.addEventListener("click", function (event) {
    const target = event.target;
    if (!target || target.nodeType !== 1) return;
    const steerId = target.getAttribute("data-steer");
    const removeId = target.getAttribute("data-remove");
    if (steerId) {
      send({ type: "steer_queue", sessionId: state.activeSessionId, queueId: steerId });
    } else if (removeId) {
      send({ type: "cancel_queue", sessionId: state.activeSessionId, queueId: removeId });
    }
  });

  input.addEventListener("input", function () {
    input.style.height = "44px";
    input.style.height = Math.min(input.scrollHeight, 140) + "px";
    renderSteerButton();
  });

  input.addEventListener("keydown", function (event) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      composer.requestSubmit();
    }
  });

  stopBtn.addEventListener("click", function () {
    send({ type: "abort", sessionId: state.activeSessionId });
  });
  newChatBtn.addEventListener("click", function () {
    send({ type: "new_session" });
  });
  menuBtn.addEventListener("click", function () {
    openDrawer(true);
  });
  closeDrawerBtn.addEventListener("click", function () {
    openDrawer(false);
  });
  drawerScrim.addEventListener("click", function () {
    openDrawer(false);
  });
  authBtn.addEventListener("click", function () {
    authModal.classList.remove("hidden");
    renderAuth();
  });
  closeAuthBtn.addEventListener("click", function () {
    authModal.classList.add("hidden");
  });
  startLoginBtn.addEventListener("click", async function () {
    authError.classList.add("hidden");
    const res = await fetch(apiUrl("api/auth/login"), { method: "POST" });
    state.auth = await res.json();
    renderAuth();
  });
  submitCodeBtn.addEventListener("click", async function () {
    const res = await fetch(apiUrl("api/auth/code"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: loginCode.value }),
    });
    state.auth = await res.json();
    loginCode.value = "";
    renderAuth();
    if (state.auth.loggedIn) {
      authModal.classList.add("hidden");
    }
  });

  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", function () {
      document.documentElement.style.setProperty("--vvh", window.visualViewport.height + "px");
    });
  }

  connect();
})();
