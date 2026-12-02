import { strToU8, zipSync } from 'fflate';
import type { Collection } from './collection';
import { safeLink } from './markdown';
import type { Block, Snapshot, TableCell } from './snapshot';
import { formatTime } from './subtitles';

const main = 'http://schemas.openxmlformats.org/';
const relationship = main + 'officeDocument/2006/relationships';
const documentNS = main + 'wordprocessingml/2006/main';
const spreadsheetNS = main + 'spreadsheetml/2006/main';
const xmlHeader = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const wordFonts = '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Songti SC" w:hint="eastAsia"/>';

function xmlText(value: string) {
  return value.replace(/[^\u0009\u000a\u000d\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '');
}

function xml(value: string) {
  return xmlText(value)
    .replace(/[&<>"'\r]/g, character => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;', '\r': '&#13;',
    })[character] ?? character);
}

function contentTypes(parts: [string, string][]) {
  return `<Types xmlns="${main}package/2006/content-types">`
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + parts.map(([name, type]) => `<Override PartName="/${name}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`).join('')
    + '</Types>';
}

function relationships(entries: string[]) {
  return `<Relationships xmlns="${main}package/2006/relationships">${entries.join('')}</Relationships>`;
}

function relation(id: string, type: string, target: string, external = false) {
  return `<Relationship Id="${id}" Type="${relationship}/${type}" Target="${xml(target)}"${external ? ' TargetMode="External"' : ''}/>`;
}

interface ExportEntry {
  kind: string;
  text: string;
  note?: boolean;
  heading?: boolean;
  block?: Block;
  snapshot?: Snapshot;
  source?: string;
  attachment?: string;
}

function exportEntries(collection: Collection, snapshots: Map<string, Snapshot>): ExportEntry[] {
  return collection.entries.map(entry => {
    if (entry.kind === 'note') {
      const heading = entry.text.startsWith('# ');
      return { kind: heading ? '个人标题' : '批注', text: heading ? entry.text.slice(2) : entry.text, heading, note: !heading };
    }
    const snapshot = snapshots.get(entry.snapshotId);
    const block = snapshot?.blocks.find(block => block.id === entry.blockId);
    if (!snapshot || !block) return { kind: '摘录', text: '此摘录的来源已不可用。' };
    const href = safeLink(snapshot.url, snapshot.url);
    const source = href ? new URL(href) : undefined;
    if (source && block.anchor.fragment) {
      source.hash = block.anchor.fragment.replace(/^#/, '');
    } else if (source && block.anchor.quote.trim()) {
      const quote = Array.from(xmlText(block.anchor.quote.trim())).slice(0, 120).join('');
      if (quote) source.hash = ':~:text=' + encodeURIComponent(quote).replace(/-/g, '%2D');
    }
    const labels: Record<Block['kind'], string> = {
      heading: '标题', subtitle: '字幕', text: '正文', list: '列表', quote: '引用', code: '代码', table: '表格', attachment: '附件', reply: '发言',
    };
    const list = block.items?.map((parts, index) =>
      (block.ordered ? `${index + 1}. ` : '• ') + parts.map(part => part.text).join('')).join('\n');
    const reply = [block.floor, block.author, block.time, block.replyTo && '回复 ' + block.replyTo].filter(Boolean).join(' / ');
    const timing = block.kind === 'subtitle' ? formatTime(block.startSeconds ?? 0) + ' – ' + formatTime(block.endSeconds ?? 0) : '';
    const text = block.kind === 'list' ? list || block.text : [reply, timing, block.text].filter(Boolean).join('\n');
    const attachmentHref = block.inline?.find(part => part.href)?.href || block.imageUrl;
    const attachment = block.kind === 'attachment' && attachmentHref ? safeLink(attachmentHref, snapshot.url) : undefined;
    return { kind: labels[block.kind], text, heading: block.kind === 'heading', block, snapshot, source: source?.href, attachment };
  });
}

interface Placement {
  row: number;
  column: number;
  rowspan: number;
  colspan: number;
  cell: TableCell;
}

function place(rows: TableCell[][]) {
  const byRow: Placement[][] = rows.map(() => []);
  const placed: Placement[] = [];
  let width = 0;
  rows.forEach((row, y) => {
    let column = 0;
    for (const cell of row) {
      const colspan = Math.max(1, cell.colspan);
      const rowspan = Math.min(rows.length - y, Math.max(1, cell.rowspan));
      for (const previous of byRow[y].sort((a, b) => a.column - b.column)) {
        if (column < previous.column + previous.colspan && column + colspan > previous.column) {
          column = previous.column + previous.colspan;
        }
      }
      const position = { row: y, column, rowspan, colspan, cell };
      placed.push(position);
      for (let level = y; level < y + rowspan; level++) byRow[level].push(position);
      width = Math.max(width, column + colspan);
      column += colspan;
    }
  });
  return { byRow, placed, width };
}

function wRun(text: string) {
  return '<w:r>' + text.split(/(\r\n|\r|\n|\t)/).map(part => {
    if (part === '\t') return '<w:tab/>';
    if (/^[\r\n]+$/.test(part)) return '<w:br/>';
    return `<w:t xml:space="preserve">${xml(part)}</w:t>`;
  }).join('') + '</w:r>';
}

function wParagraph(content: string, style?: string) {
  return '<w:p>' + (style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : '')
    + content + '</w:p>';
}

function wTable(rows: TableCell[][]) {
  const { width, byRow } = place(rows);
  if (!width) return '';
  const cellWidth = Math.max(1, Math.floor(9360 / width));
  const cell = (text: string, span = 1, vertical = '', header = false) =>
    `<w:tc><w:tcPr><w:tcW w:w="${cellWidth * span}" w:type="dxa"/>`
    + (span > 1 ? `<w:gridSpan w:val="${span}"/>` : '') + vertical
    + (header ? '<w:shd w:fill="EAF0E8"/>' : '') + '</w:tcPr>' + wParagraph(wRun(text)) + '</w:tc>';

  let inHeader = true;
  const body = byRow.map((placements, y) => {
    inHeader = inHeader && placements.length > 0 && placements.every(position => position.cell.header);
    const header = inHeader ? '<w:trPr><w:tblHeader/></w:trPr>' : '';
    let row = '<w:tr>' + header;
    let index = 0;
    for (const position of placements.sort((a, b) => a.column - b.column)) {
      if (position.column > index) row += cell('', position.column - index);
      const start = position.row === y;
      row += cell(start ? position.cell.text : '', position.colspan, position.rowspan > 1
        ? (start ? '<w:vMerge w:val="restart"/>' : '<w:vMerge/>') : '', position.cell.header);
      index = position.column + position.colspan;
    }
    if (index < width) row += cell('', width - index);
    return row + '</w:tr>';
  }).join('');
  const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
    .map(side => `<w:${side} w:val="single" w:sz="4" w:color="D9D9D9"/>`).join('');
  return '<w:tbl><w:tblPr><w:tblW w:w="9360" w:type="dxa"/>'
    + `<w:tblBorders>${borders}</w:tblBorders></w:tblPr><w:tblGrid>`
    + `<w:gridCol w:w="${cellWidth}"/>`.repeat(width) + '</w:tblGrid>' + body + '</w:tbl>';
}

function wordStyle(id: string, name: string, size: number, heading = false) {
  return `<w:style w:type="paragraph" w:styleId="${id}"${id === 'Normal' ? ' w:default="1"' : ''}>`
    + `<w:name w:val="${name}"/>` + (id === 'Normal' ? '' : '<w:basedOn w:val="Normal"/>')
    + (heading ? '<w:pPr><w:keepNext/><w:outlineLvl w:val="0"/></w:pPr>' : '')
    + '<w:rPr>' + wordFonts + (heading ? '<w:b/>' : '')
    + `<w:sz w:val="${size}"/><w:szCs w:val="${size}"/><w:lang w:eastAsia="zh-CN"/></w:rPr></w:style>`;
}

function word(collection: Collection, entries: ExportEntry[]) {
  const links = new Map<string, string>();
  function wLink(label: string, url: string | undefined) {
    if (!url) return wRun(label);
    const id = links.get(url) ?? `rIdLink${links.size + 1}`;
    links.set(url, id);
    return `<w:hyperlink r:id="${id}"><w:r><w:rPr><w:color w:val="315C49"/><w:u w:val="single"/></w:rPr>`
      + `<w:t xml:space="preserve">${xml(label)}</w:t></w:r></w:hyperlink>`;
  }

  const body = entries.map(entry => {
    const { block, snapshot } = entry;
    let result = '';
    if (entry.heading) result = wParagraph(wRun(entry.text), 'Heading1');
    else if (entry.note) result = wParagraph(wRun('批注'), 'Heading1') + wParagraph(wRun(entry.text));
    else if (block?.rows?.length) result = wParagraph(wRun(entry.text || entry.kind), 'Caption') + wTable(block.rows);
    else if (block?.kind === 'attachment') result = wParagraph(wRun('附件：') + wLink(entry.text || '暂无文字说明', entry.attachment));
    else result = wParagraph(wRun(entry.text));
    if (snapshot) result += wParagraph(wRun('来源：') + wLink(snapshot.title, entry.source)
      + wRun(`\n采集时间：${snapshot.capturedAt}`), 'Metadata');
    return result;
  }).join('');

  return {
    '[Content_Types].xml': contentTypes([
      ['word/document.xml', 'wordprocessingml.document.main'], ['word/styles.xml', 'wordprocessingml.styles'],
    ]),
    '_rels/.rels': relationships([relation('rId1', 'officeDocument', 'word/document.xml')]),
    'word/_rels/document.xml.rels': relationships([
      relation('rIdStyles', 'styles', 'styles.xml'),
      ...Array.from(links, ([url, id]) => relation(id, 'hyperlink', url, true)),
    ]),
    'word/styles.xml': `<w:styles xmlns:w="${documentNS}"><w:docDefaults><w:rPrDefault><w:rPr>`
      + wordFonts + '<w:lang w:eastAsia="zh-CN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr>'
      + '<w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
      + wordStyle('Normal', 'Normal', 24) + wordStyle('Title', 'Title', 36, true)
      + wordStyle('Heading1', 'heading 1', 30, true) + wordStyle('Caption', 'caption', 22, true)
      + wordStyle('Metadata', 'Source', 20) + '</w:styles>',
    'word/document.xml': `<w:document xmlns:w="${documentNS}" xmlns:r="${relationship}"><w:body>`
      + wParagraph(wRun(collection.title), 'Title') + body
      + '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/>'
      + '<w:pgMar w:top="1440" w:left="1440" w:bottom="1440" w:right="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>'
      + '</w:body></w:document>',
  };
}

function columnName(index: number) {
  let column = '';
  for (let number = index + 1; number; number = Math.floor((number - 1) / 26)) {
    column = String.fromCharCode(65 + (number - 1) % 26) + column;
  }
  return column;
}

function sheetName(title: string, used: Set<string>) {
  const clean = xmlText(title).replace(/[\\/?:*\[\]\u0000-\u001f]/g, ' ').trim().replace(/^'+|'+$/g, '') || '参数表';
  const shorten = (length: number) => clean.slice(0, length).replace(/[\uD800-\uDBFF]$/, '').replace(/'+$/, '');
  let name = shorten(31);
  let suffix = 1;
  while (used.has(name.toLowerCase()) || name.toLowerCase() === 'history') {
    const ending = ` (${++suffix})`;
    name = shorten(31 - ending.length) + ending;
  }
  used.add(name.toLowerCase());
  return name;
}

interface SheetCell {
  text: string;
  header?: boolean;
  href?: string;
  location?: string;
}

function stringCell(text: string) {
  // Excel interprets strings resembling this pattern as escaped Unicode.
  return xml(text.replace(/_x[0-9a-f]{4}_/gi, match => '_x005F_' + match.slice(1)));
}

function worksheet(rows: Map<number, Map<number, SheetCell>>, merges: string[], widths: number[]) {
  const links: string[] = [];
  const linkRefs: string[] = [];
  const body = Array.from(rows, ([row, cells]) => `<row r="${row}">` + Array.from(cells, ([column, cell]) => {
    const ref = columnName(column) + row;
    if (cell.href) {
      const id = `rId${links.length + 1}`;
      links.push(relation(id, 'hyperlink', cell.href, true));
      linkRefs.push(`<hyperlink ref="${ref}" r:id="${id}"/>`);
    } else if (cell.location) {
      linkRefs.push(`<hyperlink ref="${ref}" location="${xml(cell.location)}"/>`);
    }
    const style = cell.header ? 1 : cell.href || cell.location ? 2 : 0;
    return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${stringCell(cell.text)}</t></is></c>`;
  }).join('') + '</row>').join('');
  const columns = widths.map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join('');
  return {
    xml: `<worksheet xmlns="${spreadsheetNS}" xmlns:r="${relationship}">`
      + `<cols>${columns}</cols><sheetData>${body}</sheetData>`
      + (merges.length ? `<mergeCells count="${merges.length}">${merges.map(ref => `<mergeCell ref="${ref}"/>`).join('')}</mergeCells>` : '')
      + (linkRefs.length ? `<hyperlinks>${linkRefs.join('')}</hyperlinks>` : '') + '</worksheet>',
    links,
  };
}

function setCell(rows: Map<number, Map<number, SheetCell>>, row: number, column: number, cell: SheetCell) {
  const cells = rows.get(row) ?? new Map<number, SheetCell>();
  cells.set(column, cell);
  rows.set(row, cells);
}

function textCell(text: string, header?: boolean): SheetCell {
  return { text, header };
}

function addRow(rows: Map<number, Map<number, SheetCell>>, number: number, cells: SheetCell[]) {
  cells.forEach((cell, column) => setCell(rows, number, column, cell));
}

function splitForExcel(text: string) {
  const parts: string[] = [];
  while (text.length > 32000) {
    const end = /[\uD800-\uDBFF]/.test(text[31999]) ? 31999 : 32000;
    parts.push(text.slice(0, end));
    text = text.slice(end);
  }
  return [...parts, text];
}

function spreadsheet(collection: Collection, entries: ExportEntry[]) {
  const names = ['概览'];
  const used = new Set(names);
  const overview = new Map<number, Map<number, SheetCell>>();
  const sheets = [];
  addRow(overview, 1, [textCell(collection.title, true)]);
  addRow(overview, 2, [textCell('顺序', true), textCell('类型', true), textCell('内容', true), textCell('来源', true),
    textCell('采集时间', true), textCell('参数表', true), textCell('附件链接', true)]);
  entries.forEach((entry, index) => {
    let name: string | undefined;
    if (entry.block?.rows?.length) {
      name = sheetName(entry.text || `参数表 ${index + 1}`, used);
      names.push(name);
      const table = new Map<number, Map<number, SheetCell>>();
      const merges: string[] = [];
      addRow(table, 1, [textCell(entry.text || name, true)]);
      addRow(table, 2, [textCell('来源', true), { text: entry.snapshot?.title ?? '', href: entry.source }]);
      addRow(table, 3, [textCell('采集时间', true), textCell(entry.snapshot?.capturedAt ?? '')]);
      const { placed, width } = place(entry.block.rows);
      const overflow: SheetCell[][] = [];
      for (const position of placed) {
        const { row, column, rowspan, colspan, cell } = position;
        const start = row + 5;
        const reference = columnName(column) + start;
        const [first, ...rest] = splitForExcel(cell.text);
        setCell(table, start, column, textCell(first, cell.header));
        for (const [part, text] of rest.entries()) {
          overflow.push([textCell(`${reference}（续 ${part + 1}）`), textCell(text)]);
        }
        if (rowspan > 1 || colspan > 1) {
          const to = columnName(column + colspan - 1) + (start + rowspan - 1);
          merges.push(reference + ':' + to);
        }
      }
      if (overflow.length) {
        const header = entry.block.rows.length + 6;
        addRow(table, header, [textCell('单元格', true), textCell('内容续', true)]);
        overflow.forEach((cells, index) => addRow(table, header + index + 1, cells));
      }
      sheets.push(worksheet(table, merges, Array.from({ length: Math.max(2, width) }, (_, column) => column === 0 ? 24 : 28)));
    }
    const [text, ...continuation] = splitForExcel(entry.text);
    addRow(overview, index + 3, [textCell(String(index + 1)), textCell(entry.kind), textCell(text),
      { text: entry.snapshot?.title ?? '', href: entry.source }, textCell(entry.snapshot?.capturedAt ?? ''),
      { text: name ?? '', location: name ? `'${name.replaceAll("'", "''")}'!A1` : undefined },
      { text: entry.attachment ?? '', href: entry.attachment },
      ...continuation.map(value => textCell(value))]);
  });
  const width = Math.max(7, ...Array.from(overview.values(), row => row.size));
  for (let column = 7; column < width; column++) setCell(overview, 2, column, textCell('内容续', true));
  sheets.unshift(worksheet(overview, [], [10, 15, 65, 33, 28, 25, 36, ...Array(Math.max(0, width - 7)).fill(65)]));

  const parts: Record<string, string> = {
    '[Content_Types].xml': contentTypes([
      ['xl/workbook.xml', 'spreadsheetml.sheet.main'], ['xl/styles.xml', 'spreadsheetml.styles'],
      ...names.map((_, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, 'spreadsheetml.worksheet']),
    ]),
    '_rels/.rels': relationships([relation('rId1', 'officeDocument', 'xl/workbook.xml')]),
    'xl/_rels/workbook.xml.rels': relationships([
      ...names.map((_, i) => relation(`rId${i + 1}`, 'worksheet', `worksheets/sheet${i + 1}.xml`)),
      relation('rIdStyles', 'styles', 'styles.xml'),
    ]),
    'xl/workbook.xml': `<workbook xmlns="${spreadsheetNS}" xmlns:r="${relationship}"><sheets>`
      + names.map((name, i) => `<sheet name="${xml(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')
      + '</sheets></workbook>',
    'xl/styles.xml': `<styleSheet xmlns="${spreadsheetNS}">`
      + '<fonts count="3"><font><sz val="10"/><name val="Helvetica Neue"/></font>'
      + '<font><b/><sz val="10"/><name val="Helvetica Neue"/></font>'
      + '<font><u/><sz val="10"/><color rgb="FF315C49"/><name val="Helvetica Neue"/></font></fonts>'
      + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
      + '<fill><patternFill patternType="solid"><fgColor rgb="FFEAF0E8"/><bgColor indexed="64"/></patternFill></fill></fills>'
      + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
      + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
      + '<cellXfs count="3">' + [[0, 0], [1, 2], [2, 0]].map(([font, fill]) =>
        `<xf numFmtId="0" fontId="${font}" fillId="${fill}" borderId="0" xfId="0" applyAlignment="1">`
        + '<alignment vertical="top" wrapText="1"/></xf>').join('')
      + '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
  };
  sheets.forEach((sheet, i) => {
    parts[`xl/worksheets/sheet${i + 1}.xml`] = sheet.xml;
    if (sheet.links.length) parts[`xl/worksheets/_rels/sheet${i + 1}.xml.rels`] = relationships(sheet.links);
  });
  return parts;
}

export function officeFile(format: 'docx' | 'xlsx', collection: Collection, snapshots: Map<string, Snapshot>): Uint8Array {
  const entries = exportEntries(collection, snapshots);
  const parts = format === 'docx' ? word(collection, entries) : spreadsheet(collection, entries);
  return zipSync(Object.fromEntries(Object.entries(parts).map(([name, body]) => [name, strToU8(xmlHeader + body)])));
}
