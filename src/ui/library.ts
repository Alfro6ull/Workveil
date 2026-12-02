import { getSnapshot, listSnapshotSummaries } from "../model/storage";
import type { Block, Snapshot } from "../model/snapshot";
import type { SnapshotSummary } from "../model/storage";
import { mountReader } from "./reader";

const status = document.querySelector<HTMLElement>("#library-status")!;
const list = document.querySelector<HTMLElement>("#snapshot-list")!;
const host = document.querySelector<HTMLElement>("#reader-host")!;
const emptyReader = document.querySelector<HTMLElement>("#empty-reader")!;
const refreshButton = document.querySelector<HTMLButtonElement>("#refresh")!;

let selectedId: string | undefined;

function showStatus(message: string, kind: "normal" | "error" = "normal"): void {
  status.textContent = message;
  status.dataset.kind = kind;
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "时间未知"
    : new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function renderList(snapshots: SnapshotSummary[]): void {
  list.replaceChildren();
  if (!snapshots.length) {
    showStatus("还没有保存的快照。", "normal");
    return;
  }

  showStatus(`已保存 ${snapshots.length} 份快照。`);
  for (const snapshot of snapshots) {
    const card = document.createElement("article");
    card.className = "snapshot-card";
    card.dataset.id = snapshot.id;
    card.setAttribute("aria-current", String(snapshot.id === selectedId));

    const button = document.createElement("button");
    button.type = "button";
    button.className = "snapshot-main";
    button.setAttribute("aria-current", String(snapshot.id === selectedId));

    const title = document.createElement("span");
    title.className = "snapshot-title";
    title.textContent = snapshot.title || "未命名快照";
    const meta = document.createElement("span");
    meta.className = "snapshot-meta";
    meta.textContent = `${snapshot.kind === "discussion" ? "讨论记录" : snapshot.kind === "transcript" ? "字幕文稿" : "手册"} · ${formatDate(snapshot.capturedAt)}`;
    button.append(title, meta);
    button.addEventListener("click", () => void openSnapshot(snapshot.id));
    const toStudio = document.createElement("button");
    toStudio.type = "button";
    toStudio.className = "snapshot-studio";
    toStudio.textContent = "在资料集工作台中打开";
    toStudio.addEventListener("click", () => {
      const target = new URL(chrome.runtime.getURL("studio.html"));
      target.searchParams.set("source", snapshot.id);
      void chrome.tabs.create({ url: target.href });
    });
    card.append(button, toStudio);
    list.append(card);
  }
}

async function refresh(): Promise<void> {
  refreshButton.disabled = true;
  showStatus("正在读取已保存的快照…");
  try {
    renderList(await listSnapshotSummaries());
  } catch (error) {
    const message = error instanceof Error ? error.message : "读取资料库失败。";
    showStatus(message, "error");
    list.replaceChildren();
  } finally {
    refreshButton.disabled = false;
  }
}

function locate(snapshot: Snapshot, block: Block): void {
  try {
    const source = new URL(snapshot.url);
    if (source.protocol !== "https:" && source.protocol !== "http:") {
      showStatus("此快照的来源网址不安全，无法打开。", "error");
      return;
    }
    if (block.anchor.fragment) source.hash = block.anchor.fragment.replace(/^#/, "");
    void chrome.tabs.create({ url: source.href });
  } catch {
    showStatus("此快照的来源网址无效，无法打开。", "error");
  }
}

async function openSnapshot(id: string): Promise<void> {
  showStatus("正在打开快照…");
  try {
    const snapshot = await getSnapshot(id);
    if (!snapshot) {
      selectedId = undefined;
      host.replaceChildren(emptyReader);
      emptyReader.hidden = false;
      await refresh();
      showStatus("这份快照已不存在，请刷新列表。", "error");
      return;
    }

    selectedId = snapshot.id;
    renderList(await listSnapshotSummaries());
    emptyReader.hidden = true;
    const readerMount = document.createElement("div");
    readerMount.className = "reader-mount";
    host.replaceChildren(readerMount);
    mountReader(readerMount, snapshot, {
      close: () => {
        selectedId = undefined;
        host.replaceChildren(emptyReader);
        emptyReader.hidden = false;
        void refresh();
      },
      locate: (block: Block) => locate(snapshot, block),
    });
    showStatus(`正在阅读「${snapshot.title || "未命名快照"}」。`);
  } catch (error) {
    const message = error instanceof Error ? error.message : "打开快照失败。";
    showStatus(message, "error");
    host.replaceChildren(emptyReader);
    emptyReader.hidden = false;
  }
}

refreshButton.addEventListener("click", () => void refresh());
void refresh();
