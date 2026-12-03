# Workveil Roadmap

> Status baseline: repository default branch `main`, release `v0.3.0-beta`.
> This file separates implemented capabilities from verified compatibility. A feature is not considered broadly supported merely because a generic parser or fixture exists.

## Status definitions

- **Implemented**: code exists and has a corresponding automated or documented manual test.
- **Partially implemented**: a usable path exists, but important cases or site coverage remain incomplete.
- **Needs verification**: code exists, but real-site/browser evidence is insufficient.
- **Planned**: not implemented yet.
- **Deferred**: intentionally outside the current reliability milestone.

## Current baseline

| Area | Status | Evidence / remaining work |
|---|---|---|
| MV3 Chrome extension, popup, service worker, commands | Implemented | `manifest.json`, `src/background`, `src/content` |
| Reversible light mode and temporary cover | Implemented | Chromium regression suite; manual browser verification still required for restricted pages |
| Image attachment folding, keyboard activation, grayscale | Implemented | `src/content/light-images.ts`, `tests/phase0.mjs`; offline binary preservation is not implemented |
| Generic article extraction | Partially implemented | Mozilla Readability plus custom semantic extraction; complex layouts need explicit evaluation |
| Handbook and discussion rendering | Implemented for current model | `src/model/extract.ts`, `src/ui/reader.ts`; broad forum compatibility is not established |
| Steam product extraction | Partially implemented | Dedicated adapter and fixture/live test; other stores and locale/region variations are unverified |
| Native text-track subtitles | Partially implemented | Reads browser-exposed cues; platform-specific caption access is not guaranteed |
| Local snapshots and library | Implemented | IndexedDB-backed snapshot storage |
| Multi-source Studio | Implemented for current block model | Four views, chapters/compare/free layouts, notes, source links |
| DOCX/XLSX/Markdown/print-PDF output | Implemented for current supported blocks | Output correctness must continue to be checked with representative office applications |
| OCR and speech-to-text | Deferred | Not part of the current release |
| Firefox | Deferred | Current manifest/build targets Chrome MV3 |

## Reliability milestone (next)

### R0 — Reproducible verification

- [ ] Add GitHub Actions Chromium regression workflow.
- [ ] Require `npm ci`, build and `npm test` to pass on Node.js 22.
- [ ] Keep live-site tests separate from deterministic CI; report live-site failures as environmental or compatibility failures, not silently skip them.
- [ ] Record browser version, OS, fixture, test count and artifact paths in release notes.

### R1 — Content preservation audit

- [ ] Audit excluded elements in `src/model/extract.ts`: SVG, canvas, iframe, video and audio must not disappear without a visible, truthful fallback or source link when they carry content.
- [ ] Distinguish decorative SVG from meaningful diagrams/icons; preserve a source attachment or explicit omission notice.
- [ ] Define a safe fallback for canvas and cross-origin iframe content; do not promise extraction where browser security prevents it.
- [ ] Preserve image source, alt/caption and link destination without inventing descriptions.
- [ ] Add regression fixtures for meaningful SVG, canvas placeholder, iframe fallback and media with/without native text tracks.

### R2 — Light-mode false-positive audit

- [ ] Review broad selectors and heuristics in `src/content/light.ts` and `src/content/light-images.ts`.
- [ ] Verify article headers, author/time metadata, site navigation, filters, forms, status symbols and icon-only controls remain usable.
- [ ] Verify dynamically inserted content and SPA navigation do not leave stale markers or duplicate controls.
- [ ] Test both restore-to-original and repeated mode switching without reload.

### R3 — Data lifecycle and provenance

- [ ] Document Snapshot and Collection schema versions and migration policy.
- [ ] Add migration tests before changing persisted schemas.
- [ ] Preserve source URL, title, capture timestamp and block-level locator in every collected excerpt.
- [ ] Ensure a saved collection remains readable after the source tab closes or source permission is revoked.
- [ ] Define how missing snapshots/blocks are surfaced; never silently substitute unrelated content.

### R4 — Compatibility matrix

Start with a small, repeatable set of representative pages rather than a long list of claimed supported sites.

| Category | Initial target | Required checks |
|---|---|---|
| MediaWiki / game Wiki | Factorio Wiki plus one other Wiki | TOC, infobox, nested/merged tables, icons, figures, internal links, lazy images |
| Guide / long article | One stable guide page | Heading hierarchy, steps, code, images, pagination |
| Forum | One phpBB page plus one structurally different forum | author, timestamp, floor, quote target, reply nesting, lazy replies |
| Product page | Steam product page | base price, DLC price, currency, system requirements, region variants |
| Video | One page exposing native text tracks | cue text, start/end timestamps, seek target, no-caption fallback |
| Long-form text | One multi-chapter page | chapter links, reading anchor, paragraph integrity |

For each live test, store: URL, capture date, browser version, login/region state if relevant, expected content, observed result and known limitations. Do not publish a site's name as "supported" based only on a synthetic fixture.

## Later milestones

### P1 — Capture and authoring

- [ ] Batch selection of already-authorized open tabs.
- [ ] Explicit capture of selected heading, table, forum reply, or subtitle time range.
- [ ] Collection source refresh as a new snapshot version, never destructive in-place replacement.
- [ ] Side-by-side comparison that visibly preserves differing units, versions and conditions.

### P2 — Export and media

- [ ] PDF pagination quality for wide tables and long attachments.
- [ ] DOCX/XLSX interoperability checks in LibreOffice and Microsoft Office where available.
- [ ] Optional local OCR with user confirmation and source-image link.
- [ ] Optional transcription only when user explicitly starts it and has access to the media.
- [ ] Optional local attachment caching with storage quota and clear deletion controls.

### P3 — Platform and customization

- [ ] Firefox compatibility assessment and dedicated build/test matrix.
- [ ] User-defined templates and per-site rules UI.
- [ ] Internationalization.
- [ ] Additional product, forum and video adapters driven by real failing samples.

## Release gate

A release must state separately:

1. What code shipped.
2. What automated tests passed (with command and environment).
3. Which live sites/pages were manually or automatically verified.
4. Which page types are only best-effort.
5. Known limitations and data-loss risks.
6. How to roll back to the previous extension package.

No release should claim general website compatibility from fixture tests alone.
