function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char] ?? char);
}
function safeHref(value: string): string | null {
  const href = value.trim().replace(/&amp;/g, "&");
  if (!href || /^(javascript|data|vbscript|file):/i.test(href) || href.startsWith("//")) return null;
  if (/^(https?:|mailto:|vault:)/i.test(href)) return href;
  if (/^[./#?]/.test(href) || !/^[a-z][a-z0-9+.-]*:/i.test(href)) return href;
  return null;
}
function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  const cells: string[] = []; let current = ""; let escaped = false;
  for (const char of trimmed) {
    if (char === "|" && !escaped) { cells.push(current.trim()); current = ""; }
    else current += char;
    if (char === "\\" && !escaped) escaped = true; else escaped = false;
  }
  cells.push(current.trim()); return cells;
}
function inlineMarkdown(source: string): string {
  const tokens: string[] = [];
  const hold = (html: string) => { const index = tokens.push(html) - 1; return "\u0000" + index + "\u0000"; };
  let text = escapeHtml(source);
  text = text.replace(/(\x60+)(.+?)\1/g, (_m, _ticks: string, code: string) => hold("<code>" + code + "</code>"));
  text = text.replace(/\[\[([^\]]+)\]\]/g, (_m, raw: string) => {
    const [targetRaw, aliasRaw] = raw.split("|", 2);
    const target = targetRaw.trim().replace(/\.md$/i, "");
    const allowed = target && !target.startsWith("/") && !target.split("/").some(part => part === "..");
    const label = aliasRaw?.trim() || target;
    return hold(allowed ? '<a href="vault:' + escapeHtml(target) + '">' + inlineMarkdown(label) + "</a>" : escapeHtml(label));
  });
  text = text.replace(/!\[([^\]]*)\]\((<[^>]+>|[^)\s]+)(?:\s+["']([^"']*)["'])?\)/g,
    (_m, alt: string, rawHref: string, title: string | undefined) => {
      const href = safeHref(rawHref.replace(/^<|>$/g, "")); if (!href) return escapeHtml(alt);
      const titleAttr = title ? ' title="' + escapeHtml(title) + '"' : "";
      return hold('<img src="' + escapeHtml(href) + '" alt="' + escapeHtml(alt) + '"' + titleAttr + ' loading="lazy">');
    });
  text = text.replace(/\[([^\]]+)\]\((<[^>]+>|[^)\s]+)(?:\s+["']([^"']*)["'])?\)/g,
    (_m, label: string, rawHref: string, title: string | undefined) => {
      const href = safeHref(rawHref.replace(/^<|>$/g, "")); if (!href) return label;
      const titleAttr = title ? ' title="' + escapeHtml(title) + '"' : "";
      const external = /^(https?:|mailto:)/i.test(href);
      return hold('<a href="' + escapeHtml(href) + '"' + titleAttr +
        (external ? ' target="_blank" rel="noopener noreferrer"' : "") + ">" + inlineMarkdown(label) + "</a>");
    });
  text = text.replace(/(\*\*|__)(?=\S)(.+?\S)\1/g, "<strong>$2</strong>");
  text = text.replace(/~~(?=\S)(.+?\S)~~/g, "<del>$1</del>");
  text = text.replace(/(^|[^\w])(\*|_)(?=\S)(.+?\S)\2(?=$|[^\w])/g, "$1<em>$3</em>");
  text = text.replace(/(^|[^\w])(\*|_)([^*_ \n]+)\2(?=$|[^\w])/g, "$1<em>$3</em>");
  text = text.replace(/(^|\s)(https?:\/\/[^\s<]+[^\s<.,;:!?])/g, (_m, prefix: string, url: string) => {
    const href = safeHref(url);
    return prefix + (href ? hold('<a href="' + escapeHtml(href) + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(url) + "</a>") : escapeHtml(url));
  });
  return text.replace(/\u0000(\d+)\u0000/g, (_m, index: string) => tokens[Number(index)] ?? "");
}
function listMarker(line: string): { indent: number; marker: string; ordered: boolean; value: string } | null {
  const match = /^(\s*)([-+*]|\d+[.)])\s+(.*)$/.exec(line);
  return match ? { indent: match[1].length, marker: match[2], ordered: /^\d/.test(match[2]), value: match[3] } : null;
}
function isBlockStart(lines: string[], index: number): boolean {
  const line = lines[index] ?? "";
  if (!line.trim()) return true;
  if (/^ {0,3}(#{1,6})\s+/.test(line) || /^ {0,3}(\x60{3,}|~{3,})/.test(line)) return true;
  if (/^ {0,3}>/.test(line) || /^ {0,3}([-*_]\s*){3,}$/.test(line) || listMarker(line)) return true;
  if (index + 1 < lines.length && /^ {0,3}(=+|-+)\s*$/.test(lines[index + 1])) return true;
  return index + 1 < lines.length && lines[index].includes("|") &&
    /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(lines[index + 1]);
}
function parseBlocks(lines: string[]): string {
  const output: string[] = []; let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) { index++; continue; }
    const fence = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      const code: string[] = [], marker = fence[1][0], length = fence[1].length; index++;
      while (index < lines.length && !new RegExp("^ {0,3}" + marker + "{" + length + ",}\\s*$").test(lines[index])) code.push(lines[index++]);
      if (index < lines.length) index++;
      const language = fence[2].trim().split(/\s+/)[0]?.replace(/[^a-zA-Z0-9_-]/g, "") ?? "";
      output.push('<pre><code' + (language ? ' class="language-' + language + '"' : "") + ">" + escapeHtml(code.join("\n")) + "</code></pre>");
      continue;
    }
    const heading = /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) { const level=heading[1].length; output.push("<h"+level+">"+inlineMarkdown(heading[2])+"</h"+level+">"); index++; continue; }
    if (index+1<lines.length && /^ {0,3}(=+|-+)\s*$/.test(lines[index+1])) {
      const level=lines[index+1].trim().startsWith("=")?1:2; output.push("<h"+level+">"+inlineMarkdown(line.trim())+"</h"+level+">"); index+=2; continue;
    }
    if (/^ {0,3}([-*_]\s*){3,}$/.test(line)) { output.push("<hr>"); index++; continue; }
    if (/^ {0,3}>/.test(line)) {
      const quote:string[]=[];
      while(index<lines.length){const q=/^ {0,3}>\s?(.*)$/.exec(lines[index]);if(!q)break;quote.push(q[1]);index++;}
      output.push("<blockquote>"+parseBlocks(quote)+"</blockquote>");continue;
    }
    const first=listMarker(line);
    if(first){
      const tag=first.ordered?"ol":"ul",items:string[]=[],base=first.indent;
      while(index<lines.length){
        const mark=listMarker(lines[index]);if(!mark||mark.indent!==base||mark.ordered!==first.ordered)break;
        const contentIndent=mark.indent+mark.marker.length+1,itemLines=[mark.value];index++;
        while(index<lines.length){
          const current=lines[index],nextMark=listMarker(current);
          if(nextMark&&nextMark.indent===base)break;
          if(!current.trim()){
            const nextNonEmpty=lines.slice(index+1).find(entry=>entry.trim()),sibling=nextNonEmpty?listMarker(nextNonEmpty):null;
            const nextIndent=nextNonEmpty?.match(/^\s*/)?.[0].length??0;
            if(sibling&&sibling.indent===base){itemLines.push("");index++;break;}
            if(nextNonEmpty&&nextIndent>base){itemLines.push("");index++;continue;}
            break;
          }
          const indent=current.match(/^\s*/)?.[0].length??0;
          if(indent>base){itemLines.push(current.slice(Math.min(contentIndent,indent)));index++;continue;}
          break;
        }
        let task="";
        if(/^\[( |x|X)\]\s+/.test(itemLines[0])){const checked=/^\[([xX])\]/.test(itemLines[0]);itemLines[0]=itemLines[0].replace(/^\[( |x|X)\]\s+/,"");task='<input type="checkbox" disabled'+(checked?" checked":"")+"> ";}
        let itemHtml=parseBlocks(itemLines);
        if(!itemLines.some(entry=>!entry.trim()))itemHtml=itemHtml.replace(/^<p>([\\s\\S]*?)<\\/p>/,"$1");
        items.push("<li>"+task+itemHtml+"</li>");
      }
      const startAttr=first.ordered&&!/^1[.)]$/.test(first.marker)?' start="'+Number.parseInt(first.marker,10)+'"':"";
      output.push("<"+tag+startAttr+">"+items.join("")+"</"+tag+">");continue;
    }
    if(index+1<lines.length&&line.includes("|")&&/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(lines[index+1])){
      const headers=splitTableRow(line),align=splitTableRow(lines[index+1]).map(cell=>cell.startsWith(":")&&cell.endsWith(":")?"center":cell.endsWith(":")?"right":cell.startsWith(":")?"left":"");
      index+=2;const rows:string[][]=[];
      while(index<lines.length&&lines[index].includes("|")&&lines[index].trim())rows.push(splitTableRow(lines[index++]));
      const head="<thead><tr>"+headers.map((cell,i)=>'<th'+(align[i]?' style="text-align:'+align[i]+'"':"")+">"+inlineMarkdown(cell)+"</th>").join("")+"</tr></thead>";
      const body=rows.length?"<tbody>"+rows.map(row=>"<tr>"+headers.map((_,i)=>"<td>"+inlineMarkdown(row[i]??"")+"</td>").join("")+"</tr>").join("")+"</tbody>":"";
      output.push("<table>"+head+body+"</table>");continue;
    }
    if(/^ {4}\S/.test(line)){
      const code:string[]=[];while(index<lines.length&&(/^ {4}/.test(lines[index])||!lines[index].trim()))code.push(lines[index++].replace(/^ {4}/,""));
      output.push("<pre><code>"+escapeHtml(code.join("\n").replace(/\n+$/,""))+"</code></pre>");continue;
    }
    const paragraph=[line.trim()];index++;
    while(index<lines.length&&lines[index].trim()&&!isBlockStart(lines,index)){paragraph.push(lines[index].trim());index++;}
    output.push("<p>"+paragraph.map(inlineMarkdown).join("<br>\n")+"</p>");
  }
  return output.join("\n");
}
export function renderMarkdown(markdown: string): string {
  return parseBlocks(markdown.replace(/\r\n?/g,"\n").split("\n"));
}
