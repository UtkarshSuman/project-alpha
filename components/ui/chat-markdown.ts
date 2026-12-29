// ============================================================================
// Minimal, XSS-safe markdown formatter for dashboard chat playgrounds.
// Escapes HTML first, then formats fenced code blocks, inline code, bold,
// bullet lists, and paragraphs.
// ============================================================================

export function formatChatMarkdown(text: string): string {
  if (!text) return "";
  let s = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

  // Fenced code blocks
  s = s.replace(
    /```([a-z0-9_-]*)\n?([\s\S]*?)```/gi,
    '<pre class="my-2 overflow-x-auto rounded-xl border border-line bg-ink/90 p-3 font-mono text-xs text-text leading-relaxed"><code>$2</code></pre>'
  );
  // Inline code
  s = s.replace(
    /`([^`]+)`/g,
    '<code class="rounded bg-ink/70 border border-line/60 px-1.5 py-0.5 font-mono text-[12px] text-accent-2">$1</code>'
  );
  // Bold
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong class="font-semibold text-text">$1</strong>');
  // Bullet lines
  s = s.replace(/(?:^|\n)[-*]\s+([^\n]+)/g, '<li class="ml-4 list-disc marker:text-accent/70">$1</li>');
  s = s.replace(/(<li class="[^"]+">[\s\S]*?<\/li>)/g, '<ul class="my-1.5 space-y-1">$1</ul>');
  // Paragraphs & line breaks
  s = s.replace(/\n\n+/g, '</p><p class="mt-2">').replace(/\n/g, "<br/>");

  return `<p>${s}</p>`;
}
