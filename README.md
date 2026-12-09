# Workveil

Workveil 是一个本地 Chrome 扩展。可以收起网页里的图片，把当前页切成工作文稿，也可以从几页资料里各取一部分，编成一份带出处的笔记或工作簿。当前源码版本为 **0.3.1 beta**。

## 在 Chrome 中试用

1. 在通过测试的 main 构建中下载 `workveil-chrome-…` 产物，解开外层归档，再把其中的 **workveil-0.3.1-chrome.zip** 解压到准备长期保留的文件夹。文件夹里应直接看到 `manifest.json`。[GitHub 构建记录](https://github.com/Alfro6ull/Workveil/actions/workflows/ci.yml?query=branch%3Amain)
2. 在桌面 Chrome 打开 `chrome://extensions`，开启「开发者模式」，点「加载已解压的扩展程序」，选择上一步的文件夹。从源码构建时选择 **dist**。[Chrome 官方安装说明](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)
3. 从工具栏的拼图菜单固定 Workveil。打开 Wiki、论坛或攻略，点 Workveil →「标准紧凑」，图片会在原处折成附件，卡片、文字和色块会一起收紧。点附件展开，按 Esc 收回，点「返回原网页」恢复。想沿用原网页间距可选「轻度净化」，需要独立文档、目录或表格复制时可选「深度阅读」。

以后更新时，将新版解压到首次加载的同一目录，点扩展卡片上的「重新加载」，再刷新要阅读的网页。

| 操作 | 用法 |
| --- | --- |
| 切换原版与工作版 | 默认 Alt + Shift + W，macOS 使用 ⌥⇧W。再次启用会回到上次使用的工作模式。 |
| 临时遮挡 | 默认 Alt + Shift + U，macOS 使用 ⌥⇧U。封面会收起附件并让标签页静音。恢复阅读后由你决定何时恢复声音和播放。 |
| 查看附件 | 点击图注，或用 Tab 选中后按 Enter。可在原色和灰度间切换，Esc 收起预览。 |
| 插入工作内容 | 在「深度阅读」点「插入工作内容」，粘贴文字后点「插入正文」。工作记录出现在网页正文上方，可以编辑、收起或移除。切换模式时保留草稿，刷新网页后清空。快照、Markdown 和工作台采集仅包含网页原文。 |
| 修正净化结果 | 在弹窗的「页面规则」中选本页或本站，再点「保留此块」或「隐藏此块」，回原页点选目标。可撤销最近一条适用规则。 |
| 保存单页 | 在深度阅读器点「保存快照」。关闭源标签后，可从「资料库」打开已保存的文字、表格和来源。外链图片保留图注与原图地址。 |

快捷键以 Chrome 实际显示的绑定为准，可从弹窗的「重绑快捷键」打开管理页。站点自动启用需要单独授予该站访问权。用户规则和资料均保存在当前 Chrome 配置中。

## 组一份自己的资料

在 Wiki 中选中一段机制说明，打开弹窗点「采集当前页/选区」。没有文字选区时会采集整页。工作台会预选刚刚采集的来源，在区块列表中可以只勾选一张表。用同样的方法从攻略取一张地图、从论坛选一条回复，再添加自己的批注。

工作台支持分章、两栏对照和自由排序。拖动条目或使用上移、下移按钮调整顺序。文稿、知识库、工作簿和研究笔记本共用同一组条目。进入阅读模式可收起编辑控件，点来源可回到原页。下载支持 Markdown、Word 和 Excel，也可选择「打印 / PDF」保存分页文稿。Excel 概览保留编排顺序，每张参数表各占一张工作表。

在浏览器已经提供可读字幕的页面，深度阅读会保留真实时间段。点「定位到字幕」可回到匹配的原播放器。当前界面为中文，图片 OCR 和无字幕音频转写属于后续迭代。

## 从源码构建

使用 Node.js 22 或更新版本和 npm，在项目根目录运行以下命令。

```sh
npm ci
npm run build
```

构建产物包含本地脚本、界面、图标和第三方许可，可直接加载 `dist`。运行 `npm run package` 可在 `release/` 生成同版本的 Chrome 扩展 ZIP。开发阶段与验收场景见 [开发计划](PLAN.md)。

## 验证

```sh
npx playwright install chromium
npm test
```

离线回归使用回环 HTTP 测试页及专用临时浏览器配置，覆盖工具栏授权、后台休眠、遮挡静音、目录和附件、Wiki 与论坛提取、资料库、规则优先级、工作台重启恢复和真实文件导出。通过 `WORKVEIL_ARTIFACT_DIR` 可指定截图、导出文件和耗时数据的保存目录。

`npm run test:live` 另行访问 Factorio Wiki、攻略、论坛与 Steam 商品页，核对公开页面当前的结构和地区显示内容。Steam 的确定性规格样本可用 `WORKVEIL_LIVE_SAMPLE=商店 WORKVEIL_LIVE_STEAM_FIXTURE=1 npm run test:live` 单独运行。

0.3.0 beta 通过了 29 项浏览器回归。在 Factorio 中文「基础传送带」词条中，已用解压后的发布包验证工作记录的插入位置和收起效果。单独复测可运行 `WORKVEIL_LIVE_SAMPLE=深度净化 npm run test:live`。[查看实测词条](https://wiki.factorio.com/Transport_belt/zh)

2026-12-02 的 0.2.1 beta 通过了 26 项浏览器回归。在 Factorio 中文「基础传送带」词条中，原本显示的 119 张正文配图全部收起。点击图集只展开所选机械臂动图，Esc 收起并把焦点还给按钮。属性表、图注和来源链接仍可用。单独复测可运行 `WORKVEIL_LIVE_SAMPLE=轻净化 npm run test:live`。[查看实测词条](https://wiki.factorio.com/Transport_belt/zh)

2026-12-02 的 0.2.0 beta 通过了 22 项浏览器回归。公开样本中，Wiki 的表内链接、攻略的 22 个标题以及论坛的 20 条发言和 8 条引用均已核对。Steam 实页揭示了附加内容报价使用独立容器，已据此修正并加入本地回归。修正后的 Steam 在线复测遇到连接超时。Word 和 Excel 的实际下载文件已经独立读取，并用 macOS 快速查看核对了中文呈现。
