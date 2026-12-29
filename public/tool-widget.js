// ============================================================================
// FEATURE: Uveriq Embeddable Tool Agent Chat Widget (Modern Glassmorphic UI)
// Supports:
// - Claude-style cycling shimmering thinking status (Thinking, Cogitating…)
// - Real-time tool execution pills (REST API, RAG docs, MCP servers)
// - Rich markdown formatting, auto-expanding composer, mobile responsive
// - Connects with X-Stream-Events: 1 (NDJSON) for live status events
// ============================================================================

(function (_scriptTag) {
  const scriptTag = _scriptTag || document.currentScript;
  if (!scriptTag) return;

  const serviceId = scriptTag.getAttribute("data-service-id");
  const apiKey = scriptTag.getAttribute("data-api-key");
  const apiBase = (scriptTag.getAttribute("data-api-base") || "https://uveriq.vercel.app").replace(/\/+$/, "");

  if (!serviceId || !apiKey) {
    console.error("[Uveriq tool widget] Missing data-service-id or data-api-key");
    return;
  }

  let sessionId = null;

  const THINKING_VERBS = [
    "Thinking…",
    "Cogitating…",
    "Reasoning…",
    "Planning steps…",
    "Evaluating tools…",
    "Synthesizing…",
  ];

  function hexToRgba(hex, alpha) {
    if (!hex || typeof hex !== "string") return `rgba(99, 102, 241, ${alpha})`;
    let c = hex.replace("#", "").trim();
    if (c.length === 3) c = c.split("").map((x) => x + x).join("");
    if (c.length !== 6) return `rgba(99, 102, 241, ${alpha})`;
    const r = parseInt(c.slice(0, 2), 16);
    const g = parseInt(c.slice(2, 4), 16);
    const b = parseInt(c.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function darkenHex(hex, percent) {
    if (!hex || typeof hex !== "string") return "#4f46e5";
    let c = hex.replace("#", "").trim();
    if (c.length === 3) c = c.split("").map((x) => x + x).join("");
    if (c.length !== 6) return "#4f46e5";
    let r = parseInt(c.slice(0, 2), 16);
    let g = parseInt(c.slice(2, 4), 16);
    let b = parseInt(c.slice(4, 6), 16);
    r = Math.max(0, Math.floor(r * (1 - percent / 100)));
    g = Math.max(0, Math.floor(g * (1 - percent / 100)));
    b = Math.max(0, Math.floor(b * (1 - percent / 100)));
    return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function formatMarkdown(text) {
    if (!text) return "";
    let s = escapeHtml(text);
    s = s.replace(/```([a-z0-9_-]*)\n?([\s\S]*?)```/gi, '<pre class="code-block"><code>$2</code></pre>');
    s = s.replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>');
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(?:^|\n)[-*]\s+([^\n]+)/g, '<li class="list-item">$1</li>');
    s = s.replace(/(<li class="list-item">[\s\S]+?<\/li>)/g, '<ul class="bullet-list">$1</ul>');
    s = s.replace(/\n\n+/g, '</p><p class="msg-para">').replace(/\n/g, "<br/>");
    return `<p class="msg-para">${s}</p>`;
  }

  async function init() {
    let config = {
      widgetTitle: "Tool Agent",
      widgetColor: "#6366f1",
      welcomeMessage: "Hi! I can search knowledge bases, call APIs, and run tools for you — ask away.",
    };

    try {
      const res = await fetch(`${apiBase}/api/chat/tool/${serviceId}/config`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        config = { ...config, ...data };
      }
    } catch {
      // Fallback to default config
    }

    const accent = config.widgetColor || "#6366f1";
    const accentDark = darkenHex(accent, 18);
    const accentGlow = hexToRgba(accent, 0.36);
    const accentSubtle = hexToRgba(accent, 0.09);

    const host = document.createElement("div");
    host.id = "uveriq-tool-widget-root";
    host.style.setProperty("--accent", accent);
    host.style.setProperty("--accent-dark", accentDark);
    host.style.setProperty("--accent-glow", accentGlow);
    host.style.setProperty("--accent-subtle", accentSubtle);
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = `
      *, *::before, *::after {
        box-sizing: border-box;
        margin: 0;
        padding: 0;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        -webkit-font-smoothing: antialiased;
      }
      .bubble {
        position: fixed;
        bottom: 24px;
        right: 24px;
        width: 60px;
        height: 60px;
        border-radius: 50%;
        border: none;
        background: linear-gradient(135deg, var(--accent) 0%, var(--accent-dark) 100%);
        color: #fff;
        cursor: pointer;
        box-shadow: 0 12px 30px -4px var(--accent-glow), 0 6px 14px -2px rgba(15, 23, 42, 0.16);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 999999;
        transition: transform 0.28s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.28s ease;
      }
      .bubble:hover { transform: scale(1.08) translateY(-2px); }
      .bubble:active { transform: scale(0.94); }
      .bubble svg {
        position: absolute;
        width: 25px;
        height: 25px;
        transition: transform 0.25s ease, opacity 0.2s ease;
      }
      .bubble .icon-close { opacity: 0; transform: rotate(-90deg) scale(0.6); }
      .bubble.is-open .icon-main { opacity: 0; transform: rotate(90deg) scale(0.6); }
      .bubble.is-open .icon-close { opacity: 1; transform: rotate(0deg) scale(1); }
      .online-dot {
        position: absolute;
        top: 2px;
        right: 2px;
        width: 13px;
        height: 13px;
        background: #10b981;
        border: 2.5px solid #fff;
        border-radius: 50%;
        transition: transform 0.2s ease, opacity 0.2s ease;
      }
      .bubble.is-open .online-dot { opacity: 0; transform: scale(0); }

      .panel {
        position: fixed;
        bottom: 96px;
        right: 24px;
        width: 410px;
        max-width: calc(100vw - 32px);
        height: 600px;
        max-height: calc(100vh - 120px);
        background: #fff;
        border-radius: 22px;
        box-shadow: 0 28px 72px -12px rgba(15, 23, 42, 0.26), 0 0 0 1px rgba(226, 232, 240, 0.9);
        display: flex;
        flex-direction: column;
        overflow: hidden;
        z-index: 999999;
        opacity: 0;
        visibility: hidden;
        pointer-events: none;
        transform: translateY(18px) scale(0.95);
        transform-origin: bottom right;
        transition: opacity 0.26s cubic-bezier(0.16, 1, 0.3, 1), transform 0.26s cubic-bezier(0.16, 1, 0.3, 1), visibility 0.26s;
      }
      .panel.open {
        opacity: 1;
        visibility: visible;
        pointer-events: auto;
        transform: translateY(0) scale(1);
      }

      .header {
        background: linear-gradient(135deg, var(--accent) 0%, var(--accent-dark) 100%);
        color: #fff;
        padding: 15px 18px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-shrink: 0;
      }
      .header-left { display: flex; align-items: center; gap: 11px; min-width: 0; }
      .avatar {
        position: relative;
        width: 36px;
        height: 36px;
        border-radius: 12px;
        background: rgba(255, 255, 255, 0.2);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .avatar-dot {
        position: absolute;
        bottom: -2px;
        right: -2px;
        width: 10px;
        height: 10px;
        border-radius: 50%;
        background: #10b981;
        border: 2px solid #fff;
      }
      .header-title { font-size: 14.5px; font-weight: 700; display: block; line-height: 1.2; }
      .header-sub { font-size: 11px; opacity: 0.85; display: block; margin-top: 2px; }
      .close-btn {
        background: rgba(255, 255, 255, 0.16);
        border: none;
        color: #fff;
        width: 30px;
        height: 30px;
        border-radius: 50%;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: background 0.18s ease;
      }
      .close-btn:hover { background: rgba(255, 255, 255, 0.28); }

      .messages {
        flex: 1;
        overflow-y: auto;
        padding: 18px 15px;
        display: flex;
        flex-direction: column;
        gap: 12px;
        background: linear-gradient(180deg, #f8fafc 0%, #f1f5f9 100%);
        scroll-behavior: smooth;
      }
      .msg-group {
        display: flex;
        flex-direction: column;
        gap: 6px;
        max-width: 86%;
        animation: msgIn 0.24s cubic-bezier(0.16, 1, 0.3, 1) both;
      }
      .msg-group.user { align-self: flex-end; align-items: flex-end; }
      .msg-group.assistant { align-self: flex-start; align-items: flex-start; }

      @keyframes msgIn {
        from { opacity: 0; transform: translateY(6px); }
        to { opacity: 1; transform: translateY(0); }
      }

      .msg {
        padding: 10px 14px;
        font-size: 13.5px;
        line-height: 1.52;
        word-break: break-word;
      }
      .msg.user {
        background: linear-gradient(135deg, var(--accent) 0%, var(--accent-dark) 100%);
        color: #fff;
        border-radius: 18px 18px 5px 18px;
        box-shadow: 0 4px 12px -2px var(--accent-glow);
      }
      .msg.assistant {
        background: #fff;
        color: #1e293b;
        border: 1px solid #e2e8f0;
        border-radius: 18px 18px 18px 5px;
        box-shadow: 0 1px 4px rgba(15, 23, 42, 0.04);
      }
      .msg-para { margin: 0 0 6px 0; }
      .msg-para:last-child { margin-bottom: 0; }
      .code-block {
        background: #0f172a;
        color: #e2e8f0;
        padding: 9px 11px;
        border-radius: 8px;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 12px;
        overflow-x: auto;
        margin: 6px 0;
      }
      .inline-code {
        background: rgba(15, 23, 42, 0.07);
        padding: 1px 5px;
        border-radius: 4px;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 12px;
      }
      .bullet-list { margin: 4px 0 4px 16px; }
      .list-item { margin-bottom: 3px; }

      /* Live Claude-style thinking pill */
      .thinking-pill {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 9px 14px;
        border-radius: 999px;
        background: #fff;
        border: 1px solid #e2e8f0;
        box-shadow: 0 2px 8px rgba(15, 23, 42, 0.05);
      }
      @keyframes uveriqShimmer {
        0% { background-position: -200% 0; }
        100% { background-position: 200% 0; }
      }
      @keyframes uveriqSpin {
        to { transform: rotate(360deg); }
      }
      @keyframes uveriqSparkle {
        0%, 100% { transform: scale(1) rotate(0deg); opacity: 0.85; }
        50% { transform: scale(1.18) rotate(12deg); opacity: 1; }
      }
      .thinking-sparkle {
        width: 14px;
        height: 14px;
        color: var(--accent);
        animation: uveriqSparkle 1.8s ease-in-out infinite;
        flex-shrink: 0;
      }
      .thinking-spinner {
        width: 13px;
        height: 13px;
        border: 2px solid var(--accent-subtle);
        border-top-color: var(--accent);
        border-radius: 50%;
        animation: uveriqSpin 0.75s linear infinite;
        flex-shrink: 0;
      }
      .thinking-label {
        font-size: 12.5px;
        font-weight: 500;
        background: linear-gradient(90deg, #64748b 0%, #0f172a 45%, var(--accent) 55%, #64748b 100%);
        background-size: 200% 100%;
        -webkit-background-clip: text;
        background-clip: text;
        color: transparent;
        animation: uveriqShimmer 2.1s linear infinite;
      }
      .thinking-timer {
        font-size: 11px;
        color: #94a3b8;
        font-variant-numeric: tabular-nums;
      }

      /* Tool execution trace chips */
      .tool-trace {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
      }
      .tool-chip {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 10.5px;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        padding: 3px 8px;
        border-radius: 999px;
        border: 1px solid #cbd5e1;
        background: #fff;
        color: #475569;
      }
      .tool-chip.running { border-color: var(--accent); background: var(--accent-subtle); color: var(--accent); }
      .tool-chip.done { border-color: #a7f3d0; background: #ecfdf5; color: #059669; }
      .tool-chip.error { border-color: #fecaca; background: #fef2f2; color: #dc2626; }

      .input-section {
        background: #fff;
        border-top: 1px solid #e2e8f0;
        padding: 10px 14px 8px;
        display: flex;
        flex-direction: column;
        gap: 6px;
        flex-shrink: 0;
      }
      .input-wrapper {
        display: flex;
        align-items: center;
        gap: 8px;
        background: #f8fafc;
        border: 1px solid #e2e8f0;
        border-radius: 16px;
        padding: 6px 8px 6px 14px;
        transition: border-color 0.2s ease, box-shadow 0.2s ease;
      }
      .input-wrapper:focus-within {
        border-color: var(--accent);
        background: #fff;
        box-shadow: 0 0 0 3px var(--accent-subtle);
      }
      .input-wrapper textarea {
        flex: 1;
        border: none;
        background: transparent;
        font-size: 13.5px;
        color: #1e293b;
        outline: none;
        resize: none;
        max-height: 96px;
        line-height: 1.45;
        font-family: inherit;
      }
      .send-btn {
        background: var(--accent);
        color: #fff;
        border: none;
        border-radius: 50%;
        width: 34px;
        height: 34px;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        flex-shrink: 0;
        transition: transform 0.16s ease, opacity 0.16s ease;
      }
      .send-btn:hover:not(:disabled) { transform: scale(1.06); }
      .send-btn:disabled { opacity: 0.38; cursor: default; }
      .brand {
        text-align: center;
        font-size: 10.5px;
        color: #94a3b8;
      }

      @media (max-width: 480px) {
        .panel {
          width: 100vw;
          height: 88vh;
          max-width: 100vw;
          max-height: 88vh;
          bottom: 0 !important;
          right: 0 !important;
          left: 0 !important;
          border-radius: 22px 22px 0 0;
        }
      }
    `;
    shadow.appendChild(style);

    const bubble = document.createElement("button");
    bubble.className = "bubble";
    bubble.setAttribute("aria-label", "Toggle tool agent");
    bubble.innerHTML = `
      <svg class="icon-main" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
      <svg class="icon-close" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      <span class="online-dot"></span>
    `;
    shadow.appendChild(bubble);

    const panel = document.createElement("div");
    panel.className = "panel";
    panel.innerHTML = `
      <div class="header">
        <div class="header-left">
          <div class="avatar">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
            <span class="avatar-dot"></span>
          </div>
          <div>
            <span class="header-title"></span>
            <span class="header-sub">AI Agent &middot; Live tools enabled</span>
          </div>
        </div>
        <button class="close-btn" aria-label="Close">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
      <div class="messages"></div>
      <div class="input-section">
        <div class="input-wrapper">
          <textarea rows="1" placeholder="Ask something or run a tool…"></textarea>
          <button class="send-btn" type="button" aria-label="Send message">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" style="transform:translate(-1px,1px)"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
          </button>
        </div>
        <div class="brand">Powered by <strong>Uveriq</strong></div>
      </div>
    `;
    panel.querySelector(".header-title").textContent = config.widgetTitle;
    shadow.appendChild(panel);

    const messagesEl = panel.querySelector(".messages");
    const textareaEl = panel.querySelector("textarea");
    const sendBtn = panel.querySelector(".send-btn");
    const closeBtn = panel.querySelector(".close-btn");

    function adjustHeight() {
      textareaEl.style.height = "auto";
      textareaEl.style.height = `${Math.min(textareaEl.scrollHeight, 96)}px`;
    }
    textareaEl.addEventListener("input", adjustHeight);

    function addMessageGroup(role, content) {
      const group = document.createElement("div");
      group.className = `msg-group ${role}`;
      const bubbleEl = document.createElement("div");
      bubbleEl.className = `msg ${role}`;
      if (role === "assistant") bubbleEl.innerHTML = formatMarkdown(content);
      else bubbleEl.textContent = content;
      group.appendChild(bubbleEl);
      messagesEl.appendChild(group);
      messagesEl.scrollTop = messagesEl.scrollHeight;
      return { group, bubbleEl };
    }

    function createThinkingGroup() {
      const group = document.createElement("div");
      group.className = "msg-group assistant";
      const traceEl = document.createElement("div");
      traceEl.className = "tool-trace";
      const pill = document.createElement("div");
      pill.className = "thinking-pill";
      pill.innerHTML = `
        <svg class="thinking-sparkle" viewBox="0 0 24 24" fill="currentColor">
          <path d="M12 2l2.09 6.26L20 10l-5.91 1.74L12 18l-2.09-6.26L4 10l5.91-1.74L12 2z"/>
        </svg>
        <span class="thinking-label">${THINKING_VERBS[0]}</span>
        <span class="thinking-timer"></span>
      `;
      group.appendChild(pill);
      group.appendChild(traceEl);
      messagesEl.appendChild(group);
      messagesEl.scrollTop = messagesEl.scrollHeight;

      const labelEl = pill.querySelector(".thinking-label");
      const timerEl = pill.querySelector(".thinking-timer");
      let activeToolLabel = null;
      let i = 0;
      let sec = 0;
      const steps = [];

      const verbInterval = setInterval(() => {
        if (activeToolLabel) return;
        i = (i + 1) % THINKING_VERBS.length;
        labelEl.textContent = THINKING_VERBS[i];
      }, 2100);
      const secInterval = setInterval(() => {
        sec++;
        if (sec >= 2) timerEl.textContent = `${sec}s`;
      }, 1000);

      function renderTrace() {
        traceEl.innerHTML = steps
          .map((s) => {
            const sym = s.status === "running" ? "⟳" : s.status === "error" ? "!" : "✓";
            return `<span class="tool-chip ${s.status}">${sym} ${escapeHtml(s.tool)}</span>`;
          })
          .join("");
        messagesEl.scrollTop = messagesEl.scrollHeight;
      }

      return {
        group,
        traceEl,
        pill,
        steps,
        setToolRunning(tool, label) {
          activeToolLabel = label || `Calling ${tool}…`;
          labelEl.textContent = activeToolLabel;
          const oldIcon = pill.querySelector(".thinking-sparkle");
          if (oldIcon) {
            const spin = document.createElement("span");
            spin.className = "thinking-spinner";
            oldIcon.replaceWith(spin);
          }
          steps.push({ tool, status: "running" });
          renderTrace();
        },
        setToolDone(tool, ok) {
          activeToolLabel = null;
          const found = steps.find((s) => s.tool === tool && s.status === "running");
          if (found) found.status = ok ? "done" : "error";
          labelEl.textContent = "Analyzing results…";
          renderTrace();
        },
        cleanup() {
          clearInterval(verbInterval);
          clearInterval(secInterval);
        },
      };
    }

    async function sendMessage() {
      const text = textareaEl.value.trim();
      if (!text) return;
      textareaEl.value = "";
      adjustHeight();
      sendBtn.disabled = true;
      addMessageGroup("user", text);

      const thinking = createThinkingGroup();
      let answerEl = null;
      let fullText = "";

      const ensureAnswerEl = () => {
        if (answerEl) return answerEl;
        thinking.cleanup();
        thinking.pill.remove();
        answerEl = document.createElement("div");
        answerEl.className = "msg assistant";
        thinking.group.appendChild(answerEl);
        return answerEl;
      };

      try {
        const res = await fetch(`${apiBase}/api/chat/tool/${serviceId}`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
            "X-Stream-Events": "1",
          },
          body: JSON.stringify({ message: text, sessionId }),
        });

        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          ensureAnswerEl().textContent = data.error || "Something went wrong.";
          return;
        }

        sessionId = res.headers.get("X-Session-Id") || sessionId;
        const isNdjson = res.headers.get("X-Stream-Format") === "ndjson";
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        const handleLine = (line) => {
          if (!line.trim()) return;
          try {
            const ev = JSON.parse(line);
            if (ev.type === "status") {
              if (ev.phase === "tool_start" || ev.type === "tool_start") {
                thinking.setToolRunning(ev.tool, ev.label);
              } else if (ev.phase === "tool_done" || ev.type === "tool_done") {
                thinking.setToolDone(ev.tool, ev.ok);
              }
            } else if (ev.type === "delta" && typeof ev.text === "string") {
              fullText += ev.text;
              ensureAnswerEl().innerHTML = formatMarkdown(fullText);
              messagesEl.scrollTop = messagesEl.scrollHeight;
            } else if (ev.type === "error") {
              ensureAnswerEl().textContent = ev.message || "Something went wrong.";
            }
          } catch {
            fullText += line;
            ensureAnswerEl().innerHTML = formatMarkdown(fullText);
            messagesEl.scrollTop = messagesEl.scrollHeight;
          }
        };

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          const chunk = decoder.decode(value, { stream: true });
          if (!isNdjson) {
            fullText += chunk;
            ensureAnswerEl().innerHTML = formatMarkdown(fullText);
            messagesEl.scrollTop = messagesEl.scrollHeight;
            continue;
          }
          buffer += chunk;
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) handleLine(line);
        }

        if (isNdjson && buffer.trim()) handleLine(buffer);
        if (!answerEl) ensureAnswerEl().textContent = fullText || "I'm not sure how to respond.";
      } catch {
        ensureAnswerEl().textContent = "Connection error. Please try again.";
      } finally {
        thinking.cleanup();
        sendBtn.disabled = false;
        textareaEl.focus();
      }
    }

    sendBtn.addEventListener("click", sendMessage);
    textareaEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
      }
    });

    let open = false;
    function setOpen(next) {
      open = next;
      panel.classList.toggle("open", open);
      bubble.classList.toggle("is-open", open);
      if (open) setTimeout(() => textareaEl.focus(), 180);
    }
    bubble.addEventListener("click", () => setOpen(!open));
    closeBtn.addEventListener("click", () => setOpen(false));

    addMessageGroup("assistant", config.welcomeMessage);
  }

  init();
})(document.currentScript);
