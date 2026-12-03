# Workveil 0.3.0-beta — Reliability Review

**Review baseline:** public `main` at commit `55a42dfec3f2d66476bee7446c5abbf4536c6dc0` (2026-12-02).  
**Scope:** static source review of the repository, README, PLAN, manifest, extraction, light-mode, storage, Studio and test files. This is not a local execution or interactive Chrome acceptance test.

## Summary

The current architecture is worth preserving. The project already has a reversible light mode, deep-reading extraction, semantic snapshot blocks, local snapshots, a multi-source Studio, multiple reading views and office-format exports. The next step should be reliability work, not a rewrite.

## Confirmed repository facts

- Manifest V3 targets Chrome (minimum version 106) and declares `activeTab`, `scripting`, `storage`, optional HTTP/HTTPS host permissions and two commands.
- Light mode retains original image elements and adds attachment controls; the source includes keyboard-operable buttons and grayscale preview.
- Deep extraction uses a cloned document and Mozilla Readability alongside custom handling for tables, forum replies, attachments and native text-track subtitles.
- Snapshot blocks currently include heading, text, list, quote, code, table, attachment, reply and subtitle.
- Collections reference snapshot/block IDs and support document, knowledge, workbook and notebook views, plus chapters, compare and free layouts.
- The README reports 29 Chromium regression checks for 0.3.0 beta and a live Factorio Wiki check. These counts are repository-reported; this review did not independently rerun them.
- The repository had no GitHub Actions workflow at the review baseline (the Actions runs endpoint returned zero workflow runs).

## Findings and recommended actions

### R0 — Establish repeatable CI (addressed in this branch)

Add a GitHub Actions workflow that runs on pull requests and pushes to main/maintenance branches, installs Node 22 and Playwright Chromium, then executes `npm test`. Live website tests remain separate because they depend on external site availability, region and page structure.

**Validation still required:** the first GitHub Actions run must pass. This review environment cannot execute the extension's browser suite.

### R1 — Audit meaningful non-HTML content (open)

The extractor's exclusion list contains `svg`, `canvas`, `iframe`, `video` and `audio`. Some exclusions are appropriate for safe text extraction, but the product requirement says meaningful visual/media content must remain discoverable.

Recommended behavior:
- SVG: classify decorative vs meaningful; retain meaningful SVG as a source-linked attachment or fallback.
- Canvas: do not claim to extract pixels or semantics generically; retain a labeled placeholder and original-page/source access.
- iframe: retain title and source URL when safe; explain that cross-origin contents are not extracted.
- Video/audio: retain media metadata and source/player link; include only captions exposed through browser-readable text tracks.
- Any unsupported content: show an explicit omission notice rather than silently dropping it.

Add fixtures and tests before changing extraction behavior.

### R2 — Review light-mode suppression heuristics (open)

The selector `backgrounds` includes broad structural candidates such as `header`, but current processing removes background images rather than hiding the entire element. The main risk is not this selector alone; it is heuristic suppression of nested content and future changes to selectors. Add fixtures with article title/author headers, site navigation, status controls and interactive banners. Verify original restoration and mutation handling.

### R3 — Persisted data migrations (open)

Snapshot uses `version: 1`; IndexedDB has its own database version. Before changing persisted block or collection shapes, introduce explicit schema validation/migration functions and tests. A migration must preserve old snapshots and collections; failed migrations must not overwrite the only copy.

### R4 — Real-site coverage (open)

Existing fixtures and live checks are a useful start, but do not establish compatibility across all sites in a category. Maintain a matrix of exact URLs, dates, browser versions, expected blocks, observed extraction and known gaps. Add adapters only in response to repeatable failures from representative pages.

### R5 — Multi-tab capture semantics (needs verification)

The documented workflow supports collecting pages one by one into a common Studio collection. A separate batch flow that lets users select several already-open tabs and choose blocks from each should be treated as a distinct feature until directly verified.

## Recommended implementation order

1. Merge/verify the CI workflow.
2. Add content-preservation fixtures for SVG, canvas, iframe and media fallback.
3. Add light-mode false-positive fixtures and dynamic-page regressions.
4. Add schema migration infrastructure before changing persisted data.
5. Expand live-site coverage by category.
6. Only then prioritize batch tab capture, OCR, speech transcription and more export formats.

## Non-goals for this review

- No changes to `main`.
- No automatic AI summaries or OCR.
- No claim that every site in a category is supported.
- No redesign or rewrite of the current architecture.
- No destructive migration or source-page content modification.
