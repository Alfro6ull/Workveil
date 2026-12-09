import type { Action, ActionResponse, Mode, SiteMode } from "../model/protocol";

const title = document.querySelector<HTMLElement>("#title")!;
const toggleButton = document.querySelector<HTMLButtonElement>("#toggle-mode")!;
const coverButton = document.querySelector<HTMLButtonElement>("#toggle-cover")!;
const collapseButton = document.querySelector<HTMLButtonElement>("#collapse-attachments")!;
const soundButton = document.querySelector<HTMLButtonElement>("#resume-sound")!;
const deepButton = document.querySelector<HTMLButtonElement>("#toggle-deep")!;
const layoutButton = document.querySelector<HTMLButtonElement>("#alternate-layout")!;
const selectButton = document.querySelector<HTMLButtonElement>("#select-region")!;
const libraryButton = document.querySelector<HTMLButtonElement>("#open-library")!;
const studioButton = document.querySelector<HTMLButtonElement>("#open-studio")!;
const captureButton = document.querySelector<HTMLButtonElement>("#capture-current")!;
const modeName = document.querySelector<HTMLElement>("#mode-name")!;
const modeDescription = document.querySelector<HTMLElement>("#mode-description")!;
const status = document.querySelector<HTMLElement>("#status")!;
const shortcutValue = document.querySelector<HTMLElement>("#shortcut-value")!;
const shortcutsLink = document.querySelector<HTMLAnchorElement>("#shortcuts-link")!;
const ruleScope = document.querySelector<HTMLSelectElement>("#rule-scope")!;
const keepButton = document.querySelector<HTMLButtonElement>("#keep-block")!;
const hideButton = document.querySelector<HTMLButtonElement>("#hide-block")!;
const undoRuleButton = document.querySelector<HTMLButtonElement>("#undo-rule")!;
const siteModeSelect = document.querySelector<HTMLSelectElement>("#site-auto-mode")!;
const applySiteModeButton = document.querySelector<HTMLButtonElement>("#apply-site-mode")!;

let targetTabId: number | undefined;
let targetTabUrl: string | undefined;
let currentMode: Mode | undefined;
let covered = false;
let mutedByWorkveil = false;
let busy = false;
let unavailable = false;
let siteSettingLoaded = false;

const modeLabels = { original: "原版页面", light: "轻度净化", compact: "标准紧凑", deep: "深度阅读" };
const modeDescriptions = {
  original: "点「标准紧凑」进入资料工作台，按目录查看正文。长文可选「深度阅读」。",
  compact: "用目录定位章节，点附件可看原图。「站点工具」可打开原站菜单。",
  light: "图片已折叠，沿用网页原有的文字间距。点附件可查看原图。",
  deep: "正文已整理为文档，可从目录跳转，也可返回原网页。",
};

function showStatus(message: string, kind: "normal" | "error" = "normal"): void {
  status.textContent = message;
  status.dataset.kind = kind;
}

function renderControls(): void {
  const ready = targetTabId !== undefined && !busy && !unavailable;
  if (unavailable) {
    modeName.textContent = "此页不可用";
    modeDescription.textContent = "浏览器限制了此页面的扩展访问，请切换到普通网页后再试。";
  } else if (currentMode) {
    modeName.textContent = modeLabels[currentMode];
    modeDescription.textContent = modeDescriptions[currentMode];
    toggleButton.textContent = currentMode === "original" ? modeLabels.compact : "返回原网页";
  }
  coverButton.textContent = covered ? "继续阅读" : "临时遮挡";
  const canRetryStatus = currentMode === undefined && toggleButton.textContent === "重试连接";
  toggleButton.disabled = !ready || (currentMode === undefined && !canRetryStatus) || covered;
  coverButton.disabled = !ready || currentMode === undefined;
  collapseButton.disabled = !ready || !currentMode || currentMode === "original" || covered;
  soundButton.hidden = !(mutedByWorkveil && !covered);
  soundButton.disabled = !ready;
  deepButton.disabled = !ready || currentMode === undefined || covered;
  deepButton.textContent = currentMode === "deep" ? modeLabels.light : modeLabels.deep;
  layoutButton.disabled = deepButton.disabled;
  layoutButton.textContent = currentMode === "light" || currentMode === "deep" ? modeLabels.compact : modeLabels.light;
  selectButton.disabled = !ready || currentMode === undefined || covered;
  captureButton.disabled = !ready || currentMode === undefined || covered;
  keepButton.disabled = !ready || currentMode === undefined || covered;
  hideButton.disabled = !ready || currentMode === undefined || covered;
  undoRuleButton.disabled = !ready || currentMode === undefined || covered;
  siteModeSelect.disabled = !ready || !siteSettingLoaded;
  applySiteModeButton.disabled = !ready || !siteSettingLoaded;
}

async function requestAction(action: Action): Promise<void> {
  if (targetTabId === undefined || busy || unavailable) return;
  if (action === "toggle" && covered) return;

  busy = true;
  renderControls();
  const pendingText: Partial<Record<Action, string>> = {
    toggle: "正在切换页面…",
    cover: covered ? "正在继续阅读…" : "正在临时遮挡…",
    collapse: "正在收起附件…",
    unmute: "正在恢复声音…",
    deep: "正在提取正文并整理快照…",
    select: "正在开启正文选择…",
    "keep-page": "正在选择要保留的内容…",
    "hide-page": "正在选择要隐藏的内容…",
    "keep-site": "正在选择要保留的内容…",
    "hide-site": "正在选择要隐藏的内容…",
    "undo-rule": "正在撤销上一条规则…",
    capture: "正在采集当前页或选区…",
  };
  if (pendingText[action]) showStatus(pendingText[action]!);

  try {
    const response = await chrome.runtime.sendMessage({
      type: "workveil:action",
      action,
      tabId: targetTabId,
    }) as ActionResponse | undefined;

    if (!response?.ok) {
      showStatus(response?.error || (response?.unavailable ? "此页不可用" : "后台没有返回结果，请重试。"), "error");
      if (response?.unavailable) {
        unavailable = true;
        modeName.textContent = "此页不可用";
      }
      else if (currentMode === undefined) toggleButton.textContent = "重试连接";
      renderControls();
      return;
    }

    currentMode = response.mode;
    covered = response.covered;
    mutedByWorkveil = response.mutedByWorkveil ?? false;
    renderControls();

    switch (action) {
      case "status":
        title.textContent = "工作模式";
        showStatus(covered ? "当前页面已临时遮挡。" : "已连接当前页面。");
        break;
      case "light":
      case "compact":
      case "toggle":
        title.textContent = response.mode === "original" ? "已恢复原版页面" : "已开启工作模式";
        showStatus(response.notice || `当前页面已切换为${modeLabels[response.mode]}。`);
        break;
      case "cover":
        title.textContent = covered ? "页面已临时遮挡" : "已继续阅读";
        showStatus(covered ? "页面内容已收起，媒体已静音。" : "页面已恢复到遮挡前的阅读状态。");
        break;
      case "collapse":
        title.textContent = "附件已收起";
        showStatus("当前页面的展开附件已收起。");
        break;
      case "unmute":
        title.textContent = "声音已恢复";
        showStatus("已恢复 Workveil 静音的标签页声音。");
        break;
      case "deep":
        title.textContent = modeLabels[response.mode];
        showStatus(response.notice || (response.mode === "deep" ? "正文已整理。点击阅读器中的保存按钮，可留作本地快照。" : "正文图片已收起，可在原处展开。"));
        break;
      case "select":
        title.textContent = "请选择正文区域";
        showStatus(response.notice || "请在页面中框选正文区域。");
        window.setTimeout(closeIfActualPopup, 350);
        break;
      case "keep-page":
      case "hide-page":
      case "keep-site":
      case "hide-site":
        title.textContent = action.startsWith("keep") ? "选择要保留的内容" : "选择要隐藏的内容";
        showStatus(response.notice || "请在页面中选择一个内容块。");
        window.setTimeout(closeIfActualPopup, 350);
        break;
      case "undo-rule":
        title.textContent = "规则已撤销";
        showStatus(response.notice || "已撤销上一条页面规则。");
        break;
      case "capture":
        title.textContent = "已保存快照";
        showStatus(response.notice || `已保存「${response.snapshot?.title || "当前页面"}」，正在打开资料集工作台。`);
        break;
    }
  } catch (error) {
    const message = error instanceof Error && error.message ? error.message : "连接后台失败，请重试。";
    showStatus(message, "error");
    if (currentMode === undefined) toggleButton.textContent = "重试连接";
  } finally {
    busy = false;
    renderControls();
  }
}

async function initialize(): Promise<void> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id === undefined) {
      unavailable = true;
      showStatus("没有找到当前标签页。", "error");
      renderControls();
      return;
    }
    targetTabId = tab.id;
    targetTabUrl = tab.url;
    await requestAction("status");
    if (!unavailable && currentMode) await loadSiteSetting();
  } catch {
    unavailable = true;
    showStatus("无法读取当前标签页。", "error");
    renderControls();
  }
}

function closeIfActualPopup(): void {
  const isPopup = chrome.extension.getViews({ type: "popup" }).some((view) => view === window);
  if (isPopup) window.close();
}

async function loadSiteSetting(): Promise<void> {
  if (targetTabId === undefined) return;
  try {
    const response = await chrome.runtime.sendMessage({
      type: "workveil:site",
      tabId: targetTabId,
      mode: "get",
    }) as { ok: true; mode: SiteMode } | { ok: false; error: string } | undefined;
    if (response?.ok) {
      siteModeSelect.value = response.mode;
      siteSettingLoaded = true;
    } else {
      showStatus(response?.error || "读取本站设置失败。", "error");
    }
  } catch (error) {
    showStatus(error instanceof Error ? error.message : "读取本站设置失败。", "error");
  } finally {
    renderControls();
  }
}

function siteModeLabel(mode: SiteMode): string {
  return mode === "off" ? "关闭" : modeLabels[mode];
}

async function applySiteSetting(): Promise<void> {
  if (targetTabId === undefined || busy || unavailable || !siteSettingLoaded) return;
  const mode = siteModeSelect.value as SiteMode;
  let originPattern: string | undefined;
  if (mode !== "off") {
    try {
      const pageUrl = new URL(targetTabUrl ?? "");
      if ((pageUrl.protocol !== "http:" && pageUrl.protocol !== "https:") || !pageUrl.hostname) {
        showStatus("本站自动启用只支持 HTTP(S) 网页，本页仍可手动使用。", "error");
        return;
      }
      originPattern = `${pageUrl.protocol}//${pageUrl.hostname}/*`;
    } catch {
      showStatus("无法读取当前网页地址，本页仍可手动使用。", "error");
      return;
    }
  }

  busy = true;
  renderControls();
  try {
    if (originPattern) {
      const granted = await chrome.permissions.request({ origins: [originPattern] });
      if (!granted) {
        showStatus("本站自动启用授权未获允许；当前页仍可手动使用。", "error");
        return;
      }
    }

    const response = await chrome.runtime.sendMessage({
      type: "workveil:site",
      tabId: targetTabId,
      mode,
    }) as { ok: true; mode: SiteMode } | { ok: false; error: string } | undefined;
    if (!response?.ok) {
      showStatus(response?.error || "保存本站设置失败。", "error");
      return;
    }
    siteModeSelect.value = response.mode;
    showStatus(`本站自动启用已设为${siteModeLabel(response.mode)}。`);
  } catch (error) {
    showStatus(error instanceof Error ? error.message : "保存本站设置失败。", "error");
  } finally {
    busy = false;
    renderControls();
  }
}

async function loadShortcut(): Promise<void> {
  try {
    const commands = await chrome.commands.getAll();
    const command = commands.find(({ name }) => name === "toggle-cover");
    shortcutValue.textContent = command?.shortcut || "未绑定";
    shortcutsLink.title = command?.shortcut
      ? `当前遮挡快捷键：${command.shortcut}。点击可重新绑定。`
      : "遮挡快捷键尚未绑定。点击可重新绑定。";
  } catch {
    shortcutValue.textContent = "未绑定";
    shortcutsLink.title = "打开 Chrome 快捷键设置";
  }
}

toggleButton.addEventListener("click", () => {
  if (!currentMode) void requestAction("status");
  else void requestAction(currentMode === "original" ? "compact" : "toggle");
});
coverButton.addEventListener("click", () => void requestAction("cover"));
collapseButton.addEventListener("click", () => void requestAction("collapse"));
soundButton.addEventListener("click", () => void requestAction("unmute"));
shortcutsLink.addEventListener("click", (event) => {
  event.preventDefault();
  void chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
});
deepButton.addEventListener("click", () => void requestAction(currentMode === "deep" ? "light" : "deep"));
layoutButton.addEventListener("click", () => void requestAction(currentMode === "light" || currentMode === "deep" ? "compact" : "light"));
selectButton.addEventListener("click", () => void requestAction("select"));
libraryButton.addEventListener("click", () => {
  void chrome.tabs.create({ url: chrome.runtime.getURL("library.html") });
});
studioButton.addEventListener("click", () => {
  void chrome.tabs.create({ url: chrome.runtime.getURL("studio.html") });
});
captureButton.addEventListener("click", () => void requestAction("capture"));
keepButton.addEventListener("click", () => void requestAction(ruleScope.value === "site" ? "keep-site" : "keep-page"));
hideButton.addEventListener("click", () => void requestAction(ruleScope.value === "site" ? "hide-site" : "hide-page"));
undoRuleButton.addEventListener("click", () => void requestAction("undo-rule"));
applySiteModeButton.addEventListener("click", () => void applySiteSetting());

void initialize();
void loadShortcut();
