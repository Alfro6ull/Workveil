import { getSnapshot, listSnapshotSummaries, saveSnapshot } from "../model/storage";
import type { SnapshotSummary } from "../model/storage";
import type { Snapshot } from "../model/snapshot";

type CaptureResponse = { ok: true; snapshot: Snapshot } | { ok: false; error: string };
type ReadableTab = { id: number; title: string; url: string };

function node<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function safePageURL(value: string | undefined): URL | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url : undefined;
  } catch {
    return undefined;
  }
}

export function mountSources(
  host: HTMLElement,
  onAdd: (snapshot: Snapshot, blockIds: string[]) => Promise<void>,
): { refresh(): Promise<void> } {
  const root = node("section", "studio-sources");
  const heading = node("h2", "studio-sources-title", "添加来源");
  const status = node("p", "studio-sources-status", "正在读取来源…");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const refreshButton = node("button", "studio-sources-refresh", "刷新来源");
  refreshButton.type = "button";
  const snapshotsHeading = node("h3", "studio-sources-subtitle", "已保存快照");
  const snapshots = node("div", "studio-sources-list");
  const tabsHeading = node("h3", "studio-sources-subtitle", "当前窗口可读取的网页");
  const tabsList = node("div", "studio-tabs-list");
  const addTabsButton = node("button", "studio-add-tabs", "加入所选网页");
  const requestedSource = new URLSearchParams(location.search).get("source");
  addTabsButton.type = "button";
  addTabsButton.disabled = true;
  root.append(heading, refreshButton, status, snapshotsHeading, snapshots, tabsHeading, tabsList, addTabsButton);
  host.replaceChildren(root);

  function report(message: string, error = false): void {
    status.textContent = message;
    status.dataset.kind = error ? "error" : "normal";
  }

  function addSavedSource(summary: SnapshotSummary): HTMLElement {
    const details = node("details", "studio-source-card");
    const preselected = summary.id === requestedSource;
    details.open = preselected;
    const summaryLine = node("summary", "studio-source-summary");
    const title = node("span", "studio-source-name", summary.title || "未命名快照");
    const meta = node("span", "studio-source-meta", `${summary.kind === "discussion" ? "讨论记录" : summary.kind === "transcript" ? "字幕文稿" : "手册"} · ${new Date(summary.capturedAt).toLocaleString()}`);
    summaryLine.append(title, meta);

    const selectAllLabel = node("label", "studio-select-all");
    const selectAll = node("input");
    selectAll.type = "checkbox";
    selectAll.checked = preselected && summary.blocks.length > 0;
    selectAll.setAttribute("aria-label", `全选 ${summary.title || "未命名快照"} 中的区块`);
    selectAllLabel.append(selectAll, node("span", "", "全选区块"));

    const blocks = node("div", "studio-source-blocks");
    for (const block of summary.blocks) {
      const label = node("label", `studio-source-block${block.kind === "heading" ? " is-heading" : ""}`);
      const checkbox = node("input");
      checkbox.type = "checkbox";
      checkbox.checked = preselected;
      checkbox.dataset.blockId = block.id;
      const kind = block.kind === "heading" ? `第 ${block.level ?? 1} 级标题` : block.kind === "table" ? "表格" : block.kind === "attachment" ? "附件" : block.kind === "reply" ? "回复" : "区块";
      const text = block.text.trim().replace(/\s+/g, " ") || (block.kind === "attachment" ? "暂无文字说明" : "无文本内容");
      label.append(checkbox, node("span", "studio-source-block-text", `${kind} · ${text}`));
      blocks.append(label);
    }

    const addButton = node("button", "studio-add-snapshot", "加入资料集");
    addButton.type = "button";
    addButton.disabled = !preselected || summary.blocks.length === 0;
    addButton.addEventListener("click", async () => {
      const blockIds = Array.from(blocks.querySelectorAll<HTMLInputElement>("input[data-block-id]:checked"))
        .map((input) => input.dataset.blockId!)
        .filter(Boolean);
      if (!blockIds.length) {
        report("请至少选择一个章节或区块。", true);
        return;
      }
      addButton.disabled = true;
      report(`正在加入「${summary.title || "未命名快照"}」…`);
      try {
        const snapshot = await getSnapshot(summary.id);
        if (!snapshot) throw new Error("这份快照已不存在，请刷新来源列表后重试。");
        await onAdd(snapshot, blockIds);
        report(`已将 ${blockIds.length} 个区块加入资料集。`);
      } catch (error) {
        report(error instanceof Error ? error.message : "加入快照失败，请重试。", true);
      } finally {
        addButton.disabled = false;
      }
    });
    selectAll.addEventListener("change", () => {
      blocks.querySelectorAll<HTMLInputElement>("input[data-block-id]").forEach((input) => { input.checked = selectAll.checked; });
      addButton.disabled = !selectAll.checked;
    });
    blocks.addEventListener("change", (event) => {
      if (event.target instanceof HTMLInputElement && event.target.dataset.blockId !== undefined) {
        const all = Array.from(blocks.querySelectorAll<HTMLInputElement>("input[data-block-id]"));
        selectAll.checked = all.length > 0 && all.every((input) => input.checked);
        selectAll.indeterminate = all.some((input) => input.checked) && !selectAll.checked;
        addButton.disabled = !all.some((input) => input.checked);
      }
    });
    details.append(summaryLine, selectAllLabel, blocks, addButton);
    return details;
  }

  async function loadReadableTabs(): Promise<{ tabs: ReadableTab[]; skipped: number }> {
    const openTabs = await chrome.tabs.query({ currentWindow: true });
    const candidates = openTabs.filter((tab): tab is chrome.tabs.Tab & { id: number; url: string } =>
      tab.id !== undefined && safePageURL(tab.url) !== undefined,
    );
    let skipped = openTabs.length - candidates.length;
    const checks = await Promise.all(candidates.map(async (tab): Promise<ReadableTab | undefined> => {
      const url = safePageURL(tab.url)!;
      try {
        const [frame] = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: () => ({ title: document.title, ready: document.readyState !== "loading" }),
        });
        if (!frame?.result?.ready) {
          skipped++;
          return undefined;
        }
        return { id: tab.id, title: frame.result.title || tab.title || url.hostname, url: url.href };
      } catch {
        skipped++;
        return undefined;
      }
    }));
    return { tabs: checks.filter((tab): tab is ReadableTab => tab !== undefined), skipped };
  }

  async function refresh(): Promise<void> {
    refreshButton.disabled = true;
    addTabsButton.disabled = true;
    report("正在读取快照与当前窗口网页…");
    try {
      const [saved, readable] = await Promise.all([listSnapshotSummaries(), loadReadableTabs()]);
      snapshots.replaceChildren();
      if (saved.length) saved.forEach((snapshot) => snapshots.append(addSavedSource(snapshot)));
      else snapshots.append(node("p", "studio-sources-empty", "还没有已保存的快照。"));

      tabsList.replaceChildren();
      for (const tab of readable.tabs) {
        const label = node("label", "studio-tab-option");
        const checkbox = node("input");
        checkbox.type = "checkbox";
        checkbox.value = String(tab.id);
        checkbox.dataset.tabTitle = tab.title;
        checkbox.dataset.tabUrl = tab.url;
        label.append(checkbox, node("span", "studio-tab-title", tab.title), node("span", "studio-tab-url", new URL(tab.url).hostname));
        tabsList.append(label);
      }
      if (!readable.tabs.length) tabsList.append(node("p", "studio-sources-empty", "当前窗口没有已授权且可读取的网页。"));
      addTabsButton.disabled = readable.tabs.length === 0;
      const preselected = saved.find((snapshot) => snapshot.id === requestedSource);
      report(`${preselected ? `已预选「${preselected.title || "未命名快照"}」。` : `已保存 ${saved.length} 份快照。`}找到 ${readable.tabs.length} 个可读取网页${readable.skipped ? `，跳过 ${readable.skipped} 个受限或非网页标签` : ""}。`);
    } catch (error) {
      report(error instanceof Error ? error.message : "读取来源失败，请重试。", true);
      snapshots.replaceChildren();
      tabsList.replaceChildren();
    } finally {
      refreshButton.disabled = false;
    }
  }

  addTabsButton.addEventListener("click", async () => {
    const selected = Array.from(tabsList.querySelectorAll<HTMLInputElement>("input[type=checkbox]:checked"));
    if (!selected.length) {
      report("请先选择至少一个网页。", true);
      return;
    }
    addTabsButton.disabled = true;
    const failures: string[] = [];
    let added = 0;
    for (const checkbox of selected) {
      const id = Number(checkbox.value);
      const tabName = checkbox.dataset.tabTitle || checkbox.dataset.tabUrl || `标签 ${id}`;
      checkbox.disabled = true;
      report(`正在采集「${tabName}」…`);
      try {
        const response = await chrome.runtime.sendMessage({
          type: "workveil:studio-capture",
          tabId: id,
        }) as CaptureResponse | undefined;
        if (!response?.ok) throw new Error(response?.error || "页面采集失败。");
        await saveSnapshot(response.snapshot);
        await onAdd(response.snapshot, response.snapshot.blocks.map((block) => block.id));
        checkbox.checked = false;
        added++;
      } catch (error) {
        failures.push(`${tabName}：${error instanceof Error ? error.message : "采集失败"}`);
      } finally {
        checkbox.disabled = false;
      }
    }
    addTabsButton.disabled = false;
    if (failures.length) {
      report(`${added ? `已加入 ${added} 个网页。` : '没有网页加入。'}失败 ${failures.length} 个，仍保持选中，可再次点击重试。${failures.join("；")}`, true);
    } else {
      report(`已成功采集并加入 ${added} 个网页。`);
    }
  });

  refreshButton.addEventListener("click", () => void refresh());
  void refresh();
  return { refresh };
}
