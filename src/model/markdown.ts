import type { Inline, Snapshot, TableCell } from './snapshot';
import { formatTime } from './subtitles';

export function safeLink(value: string, base: string): string | undefined {
  if (!value.trim()) return undefined;
  try {
    const url = new URL(value, base || undefined);
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href;
  } catch {
    return undefined;
  }
}

export function safeImage(value: string, base: string): string | undefined {
  if (/^data:image\/[a-z0-9.+-]+(?:;[^,]*)?,/i.test(value.trim())) return value.trim();
  return safeLink(value, base);
}

function escapeMarkdown(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replace(/[\\`*_{}\[\]()#+.!|~]/g, '\\$&');
}

function destination(url: string): string {
  return '<' + url.replace(/[<>\s|]/g, (character) => encodeURIComponent(character)) + '>';
}

function inlineCode(text: string): string {
  const runs = (text.match(/`+/g) ?? []).map((run) => run.length);
  const delimiter = '`'.repeat(Math.max(0, ...runs) + 1);
  const padded = /^\s|`$|^`|\s$/.test(text) ? ' ' + text + ' ' : text;
  return delimiter + padded + delimiter;
}

function inlineText(parts: Inline[] | undefined, fallback: string, base: string): string {
  if (!parts?.length) return escapeMarkdown(fallback);
  return parts.map(({ text, href, format }) => {
    const leading = text.match(/^\s+/)?.[0] ?? '';
    const trailing = text.trim() ? text.match(/\s+$/)?.[0] ?? '' : '';
    const content = text.trim();
    if (!content) return leading;
    let value = escapeMarkdown(content);
    if (format === 'code') value = inlineCode(content);
    else if (format === 'strong') value = '**' + value + '**';
    else if (format === 'em') value = '*' + value + '*';
    const url = href && safeLink(href, base);
    return leading + (url ? '[' + value + '](' + destination(url) + ')' : value) + trailing;
  }).join('');
}

export function tableText(rows: TableCell[][], format: 'tsv' | 'markdown', base = ''): string {
  if (!rows.length) return '';
  const grid: (string | undefined)[][] = rows.map(() => []);
  let width = 0;
  rows.forEach((row, y) => {
    let x = 0;
    for (const cell of row) {
      const colspan = Math.max(1, cell.colspan);
      const rowspan = Math.min(rows.length - y, Math.max(1, cell.rowspan));
      while (Array.from({ length: colspan }, (_, offset) => grid[y][x + offset]).some((slot) => slot !== undefined)) x++;
      for (let dy = 0; dy < rowspan; dy++) {
        for (let dx = 0; dx < colspan; dx++) grid[y + dy][x + dx] = '';
      }
      grid[y][x] = format === 'markdown'
        ? inlineText(cell.inline, cell.text, base).replace(/[\t\r\n]+/g, ' ')
        : cell.text.replace(/[\t\r\n]+/g, ' ');
      x += colspan;
      width = Math.max(width, x);
    }
  });
  if (!width) return '';
  const rectangular = grid.map((row) => Array.from({ length: width }, (_, x) => row[x] ?? ''));
  if (format === 'tsv') return rectangular.map((row) => row.join('\t')).join('\n');
  const rowText = (row: string[]) => '| ' + row.join(' | ') + ' |';
  const header = rows[0].some((cell) => cell.header) ? rectangular.shift()! : Array<string>(width).fill('');
  return [rowText(header), '| ' + Array<string>(width).fill('---').join(' | ') + ' |', ...rectangular.map(rowText)].join('\n');
}

export function snapshotMarkdown(snapshot: Snapshot): string {
  const source = safeLink(snapshot.url, snapshot.url);
  const lines = [
    '# ' + escapeMarkdown(snapshot.title),
    source ? '来源：[' + escapeMarkdown(snapshot.url) + '](' + destination(source) + ')' : '',
    '采集时间：' + escapeMarkdown(snapshot.capturedAt),
    snapshot.mediaNotice ?? '',
  ];
  for (const block of snapshot.blocks) {
    const value = inlineText(block.inline, block.text, snapshot.url);
    switch (block.kind) {
      case 'subtitle':
        lines.push(formatTime(block.startSeconds ?? 0) + ' – ' + formatTime(block.endSeconds ?? 0) + '  ' + value);
        break;
      case 'heading':
        lines.push('#'.repeat(Math.min(6, Math.max(2, (block.level ?? 1) + 1))) + ' ' + value);
        break;
      case 'list':
        lines.push((block.items ?? []).map((parts, index) => (block.ordered ? (index + 1) + '. ' : '- ') + inlineText(parts, '', snapshot.url)).join('\n'));
        break;
      case 'quote':
        lines.push(value.split('\n').map((line) => '> ' + line).join('\n'));
        break;
      case 'code': {
        const runs = (block.text.match(/`+/g) ?? []).map((run) => run.length);
        const fence = '`'.repeat(Math.max(2, ...runs) + 1);
        lines.push(fence + '\n' + block.text + '\n' + fence);
        break;
      }
      case 'table':
        lines.push(escapeMarkdown(block.text), tableText(block.rows ?? [], 'markdown', snapshot.url));
        break;
      case 'attachment': {
        // Markdown viewers may implement data-URL handling differently. Only
        // embed HTTP(S) URLs here; the reader can display a data URL as img.src.
        const image = block.imageUrl && safeLink(block.imageUrl, snapshot.url);
        const href = block.inline?.[0]?.href && safeLink(block.inline[0].href, snapshot.url);
        if (!image) {
          lines.push(value);
        } else {
          const markup = '![' + escapeMarkdown(block.text) + '](' + destination(image) + ')';
          lines.push(href ? '[' + markup + '](' + destination(href) + ')' : markup);
        }
        break;
      }
      case 'reply': {
        const metadata = [block.floor, block.author, block.time, block.replyTo && '回复 ' + block.replyTo]
          .filter(Boolean).map((item) => escapeMarkdown(item!)).join(' · ');
        lines.push(metadata ? '**' + metadata + '**' : '', value);
        break;
      }
      case 'text':
        lines.push(value);
        break;
    }
  }
  return lines.filter(Boolean).join('\n\n') + '\n';
}
