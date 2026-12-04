export const readerStyle = `
:host {
  display: block;
  height: 100dvh;
  min-height: 0;
  color-scheme: light;
  color: #213b30;
}
* { box-sizing: border-box; }
[hidden] { display: none !important; }
.reader {
  --paper: #fbfaf5;
  --background: #f5f2e9;
  --ink: #213b30;
  --muted: #526259;
  --green: #315c49;
  --line: #d9dfd5;
  --wash: #eaf0e8;
  height: 100%;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  overflow: hidden;
  background: var(--background);
  color: var(--ink);
  font: 15px/1.55 system-ui, "PingFang SC", "Microsoft YaHei", sans-serif;
  text-align: start;
}
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 12px clamp(12px, 4vw, 40px);
  border-bottom: 1px solid var(--line);
  background: var(--paper);
}
.toolbar > :last-child { margin-inline-start: auto; }
button {
  min-height: 34px;
  border: 1px solid var(--line);
  border-radius: 7px;
  padding: 4px 10px;
  background: var(--wash);
  color: var(--ink);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  text-align: start;
}
button:hover:not(:disabled) { background: #dce8dd; }
button:disabled { cursor: default; opacity: .68; }
button.primary { background: var(--green); color: #fffdf5; border-color: var(--green); }
button.primary:hover:not(:disabled) { background: #244a39; }
:focus-visible { outline: 2px solid #a8621f; outline-offset: 3px; }
a { color: #275741; text-underline-offset: .16em; }
.update { background: #f7ecd9; border-color: #e4d0aa; }
.workspace {
  display: grid;
  grid-template-columns: minmax(165px, 245px) minmax(0, 1fr);
  min-height: 0;
}
.sidebar {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 16px;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 20px 14px;
  border-inline-end: 1px solid var(--line);
}
.search { display: grid; gap: 6px; }
.search label, .toc h2 { font-size: 13px; font-weight: 650; margin: 0; }
.search input {
  min-width: 0;
  border: 1px solid #a3b7a8;
  border-radius: 7px;
  background: var(--paper);
  color: var(--ink);
  font: inherit;
  font-size: 14px;
  padding: 6px 8px;
}
.search-results, .toc ol { list-style: none; margin: 0; padding: 0; }
.search-results button, .toc button {
  background: transparent;
  border: 0;
  width: 100%;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.search-results button[aria-current="true"], .toc button[aria-current="location"] { background: var(--wash); }
.toc ol button { padding-inline-start: calc(10px + var(--indent) * 12px); }
.search-count, .status { color: var(--muted); font-size: 13px; overflow-wrap: anywhere; }
.scroll {
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
  background: var(--paper);
}
.document {
  max-width: 900px;
  margin: 0 auto;
  padding: clamp(20px, 4.5vw, 62px);
  overflow-wrap: anywhere;
  font-size: clamp(16px, 1.6vw, 19px);
  line-height: 1.72;
}
.document h1, .document h2, .document h3, .document h4, .document h5, .document h6 {
  font-family: Georgia, "Songti SC", serif;
  line-height: 1.28;
  margin: 0;
}
.document h1 { font-size: clamp(30px, 4vw, 52px); }
.document h2 { font-size: clamp(22px, 3.5vw, 34px); }
.document h3 { font-size: clamp(20px, 2.5vw, 27px); }
.work-note { margin-block-end: 30px; }
.work-note-frame { width: 100%; height: 220px; max-height: max(240px, 70dvh); border: 0; display: block; }
.source { color: var(--muted); font-size: 13px; margin: 12px 0 24px; }
.content-summary {
  margin: -14px 0 20px;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
}
.media-notice {
  margin: 0 0 22px;
  padding: 11px 14px;
  border: 1px solid #e5d7b9;
  border-inline-start: 3px solid #b78a45;
  border-radius: 7px;
  background: #faf3e4;
  color: #695638;
  font-size: 13px;
  line-height: 1.55;
}
.block { margin: 20px 0 0; }
.block[data-block-kind="heading"] { margin-top: 34px; }
.block[data-found] { background: #fff1d2; }
.block :is(p, ol, ul, figure, pre, blockquote) { margin-block: 0; }
.block :is(ol, ul) { padding-inline-start: 1.5em; }
.block blockquote {
  border-inline-start: 3px solid #b4c4b5;
  padding-inline-start: 14px;
  color: #42564a;
}
.block pre {
  padding: 12px 14px;
  overflow: auto;
  background: var(--wash);
  border-radius: 7px;
}
.block code { font: 0.91em ui-monospace, monospace; }
.reply {
  padding: 16px 20px;
  background: #f5f3eb;
  border: 1px solid #e2e1d8;
  border-radius: 8px;
}
.reply header { margin-bottom: 6px; color: var(--muted); font-size: 13px; }
.reply header strong { color: var(--ink); }
.reply-body { white-space: pre-line; }
.table-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
.table-wrap { overflow: auto; margin-bottom: 6px; }
table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; font-size: .91em; }
caption { text-align: start; margin-bottom: 6px; font-weight: 650; }
th, td { padding: 7px 10px; border: 1px solid var(--line); vertical-align: top; text-align: start; }
th { background: var(--wash); }
.attachment-controls { display: flex; align-items: flex-start; gap: 6px; }
.attachment-preview { margin-top: 8px; }
.attachment-preview img { display: block; max-width: 100%; height: auto; border-radius: 4px; }
.attachment-preview img[data-grayscale] { filter: grayscale(1); }
.attachment-preview figcaption { color: var(--muted); font-size: 13px; }
.block .locate { margin-top: 6px; }
@media (max-width: 620px) {
  .workspace { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
  .sidebar { max-height: 26dvh; border-inline-end: 0; border-bottom: 1px solid var(--line); padding: 10px 14px; gap: 8px; }
  .toolbar { padding-block: 8px; }
}
`;
