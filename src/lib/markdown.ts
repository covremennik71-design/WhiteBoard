function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char] ?? char);
}

function safeHref(value: string): string | null {
  const href = value.trim();
  if (!href || /^(javascript|data|vbscript):/i.test(href) || href.startsWith("//")) return null;
  if (/^(https?:|mailto:)/i.test(href)) return href;
  if (/^[./#?]/.test(href) || !/^[a-z][a-z0-9+.-]*:/i.test(href)) return href;
  return null;
}

function inlineMarkdown(source: string): string {
  let text = escapeHtml(source);
  text = text.replace(/`([^`]+)`/g, "<code>$1</code>");
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g, (match, label: string, href: string) => {
    const safe = safeHref(href.replace(/&amp;/g, "&"));
    return safe ? '<a href="' + escapeHtml(safe) + '" target="_blank" rel="noopener noreferrer">' + label + "</a>" : label;
  });
  text = text.replace(/\\[\\[([^\\]]+)\\]\\]/g, (match, raw: string) => {
    const [target, alias] = raw.split("|", 2);
    const cleanTarget = target.trim().replace(/\\.md$/i, "");
    if (!cleanTarget || cleanTarget.startsWith("/") || cleanTarget.split("/").some(part => part === "..")) return alias?.trim() || cleanTarget;
    return '<a href="vault:' + escapeHtml(cleanTarget) + '">' + escapeHtml(alias?.trim() || cleanTarget) + "</a>";
  });
  text = text.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  text = text.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  text = text.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  return text;
}

export function renderMarkdown(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const output: string[] = [];
  let paragraph: string[] = [];
  let list: "ul" | "ol" | null = null;
  let code: string[] | null = null;

  const flushParagraph = () => {
    if (paragraph.length) {
      output.push("<p>" + paragraph.map(inlineMarkdown).join("<br>") + "</p>");
      paragraph = [];
    }
  };
  const flushList = () => {
    if (list) { output.push("</" + list + ">"); list = null; }
  };

  for (const line of lines) {
    if (line.trimStart().startsWith("```")) {
      flushParagraph(); flushList();
      if (code) {
        output.push("<pre><code>" + escapeHtml(code.join("\n")) + "</code></pre>");
        code = null;
      } else code = [];
      continue;
    }
    if (code) { code.push(line); continue; }

    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    const unordered = /^\s*[-*+]\s+(.+)$/.exec(line);
    const ordered = /^\s*\d+[.)]\s+(.+)$/.exec(line);
    if (!line.trim()) { flushParagraph(); flushList(); continue; }
    if (heading) {
      flushParagraph(); flushList();
      const level = heading[1].length;
      output.push("<h" + level + ">" + inlineMarkdown(heading[2]) + "</h" + level + ">");
    } else if (/^\s*(---+|\*\*\*+|___+)\s*$/.test(line)) {
      flushParagraph(); flushList(); output.push("<hr>");
    } else if (unordered || ordered) {
      flushParagraph();
      const nextList = unordered ? "ul" : "ol";
      if (list !== nextList) { flushList(); output.push("<" + nextList + ">"); list = nextList; }
      output.push("<li>" + inlineMarkdown((unordered ?? ordered)![1]) + "</li>");
    } else if (line.startsWith(">")) {
      flushParagraph(); flushList();
      output.push("<blockquote>" + inlineMarkdown(line.replace(/^>\s?/, "")) + "</blockquote>");
    } else {
      flushList(); paragraph.push(line);
    }
  }
  if (code) output.push("<pre><code>" + escapeHtml(code.join("\n")) + "</code></pre>");
  flushParagraph(); flushList();
  return output.join("\n");
}
