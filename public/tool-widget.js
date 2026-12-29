// ============================================================================
// FEATURE: Uveriq Embeddable Tool Agent Chat Widget
// Drop-in script:
//   <script src="https://uveriq.vercel.app/tool-widget.js"
//     data-service-id="..." data-api-key="..." data-api-base="https://uveriq.vercel.app" async></script>
//
// Connects to:
//   - GET  /api/chat/tool/:serviceId/config
//   - POST /api/chat/tool/:serviceId (streaming plain text + X-Session-Id)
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

  function formatMarkdown(text) {
    if (!text) return "";
    let s = text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
    s = s.replace(/```([a-z0-9]*)\n?([\s\S]*?)```/gi, '<pre class="code-block"><code>$2</code></pre>');
    s = s.replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>');
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/\n\n+/g, '</p><p class="msg-para">').replace(/\n/g, "<br/>");
    return `<p class="msg-para">${s}</p>`;
  }

  async function init() {
    let config = {
      widgetTitle: "Tool Agent",
      widgetColor: "#6366f1",
      welcomeMessage: "Hi! I can look things up and run tools for you — ask away.",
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
      // Fallback to default config styling
    }

    const accent = config.widgetColor || "#6366f1";
    const host = document.createElement("div");
    host.id = "uveriq-tool-widget-root";
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = `
      *, *::before, *::after {
        box-sizing: border-box;
        margin: 0;
        padding: 0;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      }
      .bubble {
        position: fixed;
        bottom: 24px;
        right: 24px;
        width: 58px;
        height: 58px;
        border-radius: 50%;
        border: none;
        background: ${accent};
        color: #fff;
        cursor: pointer;
        box-shadow: 0 12px 28px rgba(15, 23, 42, 0.25);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 999999;
        transition: transform 0.2s ease;
      }
      .bubble:hover { transform: scale(1.06); }
      .panel {
        position: fixed;
        bottom: 94px;
        right: 24px;
        width: 390px;
        max-width: calc(100vw - 32px);
        height: 560px;
        max-height: calc(100vh - 120px);
        background: #ffffff;
        border-radius: 18px;
        box-shadow: 0 24px 60px rgba(15, 23, 42, 0.24), 0 0 0 1px rgba(226, 232, 240, 0.9);
        display: flex;
        flex-direction: column;
        overflow: hidden;
        z-index: 999999;
        opacity: 0;
        visibility: hidden;
        pointer-events: none;
        transform: translateY(14px) scale(0.96);
        transition: opacity 0.22s ease, transform 0.22s ease, visibility 0.22s;
      }
      .panel.open {
        opacity: 1;
        visibility: visible;
        pointer-events: auto;
        transform: translateY(0) scale(1);
      }
      .header {
        background: ${accent};
        color: #fff;
        padding: 15px 18px;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .header-title { font-size: 15px; font-weight: 700; }
      .close-btn {
        background: rgba(255,255,255,0.2);
        border: none;
        color: #fff;
        width: 28px;
        height: 28px;
        border-radius: 50%;
        cursor: pointer;
        font-size: 16px;
        line-height: 1;
      }
      .messages {
        flex: 1;
        overflow-y: auto;
        padding: 16px;
        display: flex;
        flex-direction: column;
        gap: 10px;
        background: #f8fafc;
      }
      .msg {
        max-width: 85%;
        padding: 10px 13px;
        font-size: 13.5px;
        line-height: 1.5;
        word-break: break-word;
      }
      .msg.user {
        align-self: flex-end;
        background: ${accent};
        color: #fff;
        border-radius: 16px 16px 4px 16px;
      }
      .msg.assistant {
        align-self: flex-start;
        background: #fff;
        color: #1e293b;
        border: 1px solid #e2e8f0;
        border-radius: 16px 16px 16px 4px;
      }
      .msg-para { margin: 0 0 6px 0; }
      .msg-para:last-child { margin-bottom: 0; }
      .code-block {
        background: #0f172a;
        color: #e2e8f0;
        padding: 8px;
        border-radius: 6px;
        font-size: 12px;
        overflow-x: auto;
        margin: 6px 0;
      }
      .inline-code {
        background: rgba(15, 23, 42, 0.08);
        padding: 1px 5px;
        border-radius: 4px;
        font-size: 12px;
      }
      .input-row {
        display: flex;
        gap: 8px;
        padding: 12px;
        border-top: 1px solid #e2e8f0;
        background: #fff;
      }
      .input-row textarea {
        flex: 1;
        resize: none;
        border: 1px solid #cbd5e1;
        border-radius: 10px;
        padding: 9px 11px;
        font-size: 13.5px;
        outline: none;
        max-height: 90px;
        font-family: inherit;
      }
      .send-btn {
        background: ${accent};
        color: #fff;
        border: none;
        border-radius: 10px;
        padding: 0 15px;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
      }
      .send-btn:disabled { opacity: 0.5; cursor: default; }
      .brand {
        text-align: center;
        font-size: 10.5px;
        color: #94a3b8;
        padding: 0 0 8px;
        background: #fff;
      }
    `;
    shadow.appendChild(style);

    const bubble = document.createElement("button");
    bubble.className = "bubble";
    bubble.setAttribute("aria-label", "Toggle tool agent");
    bubble.innerHTML = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`;
    shadow.appendChild(bubble);

    const panel = document.createElement("div");
    panel.className = "panel";
    panel.innerHTML = `
      <div class="header">
        <span class="header-title"></span>
        <button class="close-btn" aria-label="Close">&times;</button>
      </div>
      <div class="messages"></div>
      <div class="input-row">
        <textarea rows="1" placeholder="Ask something..."></textarea>
        <button class="send-btn" type="button">Send</button>
      </div>
      <div class="brand">Powered by <strong>Uveriq</strong></div>
    `;
    panel.querySelector(".header-title").textContent = config.widgetTitle;
    shadow.appendChild(panel);

    const messagesEl = panel.querySelector(".messages");
    const textareaEl = panel.querySelector("textarea");
    const sendBtn = panel.querySelector(".send-btn");
    const closeBtn = panel.querySelector(".close-btn");

    function addMessage(role, content) {
      const el = document.createElement("div");
      el.className = `msg ${role}`;
      if (role === "assistant") el.innerHTML = formatMarkdown(content);
      else el.textContent = content;
      messagesEl.appendChild(el);
      messagesEl.scrollTop = messagesEl.scrollHeight;
      return el;
    }

    async function sendMessage() {
      const text = textareaEl.value.trim();
      if (!text) return;
      textareaEl.value = "";
      sendBtn.disabled = true;
      addMessage("user", text);

      const typingEl = addMessage("assistant", "Thinking...");
      try {
        const res = await fetch(`${apiBase}/api/chat/tool/${serviceId}`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({ message: text, sessionId }),
        });

        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          typingEl.textContent = data.error || "Something went wrong.";
          return;
        }

        sessionId = res.headers.get("X-Session-Id") || sessionId;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let fullText = "";

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          fullText += decoder.decode(value, { stream: true });
          typingEl.innerHTML = formatMarkdown(fullText);
          messagesEl.scrollTop = messagesEl.scrollHeight;
        }
      } catch {
        typingEl.textContent = "Connection error. Please try again.";
      } finally {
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
    bubble.addEventListener("click", () => {
      open = !open;
      panel.classList.toggle("open", open);
      if (open) setTimeout(() => textareaEl.focus(), 150);
    });
    closeBtn.addEventListener("click", () => {
      open = false;
      panel.classList.remove("open");
    });

    addMessage("assistant", config.welcomeMessage);
  }

  init();
})(document.currentScript);
