/** Markdown as `describeResult` and the cases write it, to HTML: headings, nested lists, code, bold, links. No more. */

export const escapeHtml = (text: string): string => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function inline(text: string): string {
  return escapeHtml(text)
    .replace(/`([^`]+)`/g, (_, code: string) => (/^DE\.[A-Z0-9_.]+$/.test(code) ? `<a class="rule" href="../rules/${code}.html">${code}</a>` : `<code>${code}</code>`))
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2">$1</a>')
    .replace(/^_(.+)_$/, '<em>$1</em>');
}

export function toHtml(markdown: string): string {
  const html: string[] = [];
  let depth = 0;
  /** Closes or opens lists down to a depth; an item stays open, because a deeper list belongs into it. */
  const lists = (wanted: number) => {
    if (depth >= wanted && depth > 0) html.push('</li>');
    for (; depth > wanted; depth--) html.push(depth > 1 ? '</ul></li>' : '</ul>');
    for (; depth < wanted; depth++) html.push('<ul>');
  };
  for (const line of markdown.split('\n')) {
    const item = /^( *)- (.+)$/.exec(line);
    const heading = /^(#+) (.+)$/.exec(line);
    if (item) {
      lists(item[1]!.length / 2 + 1);
      html.push(`<li>${inline(item[2]!)}`);
    } else if (line.trim() !== '') {
      lists(0);
      html.push(heading ? `<h${heading[1]!.length}>${inline(heading[2]!)}</h${heading[1]!.length}>` : `<p>${inline(line)}</p>`);
    }
  }
  lists(0);
  return html.join('\n');
}
