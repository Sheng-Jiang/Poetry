# 声律华章 · Classical Chinese Poetry Rhythm & Metrics Inspector

A web app that validates classical Chinese poetry (近体诗) against the 《平水韵》
rhyme/tone rules, and uses an LLM to turn modern prose or a mood into a 格律-compliant
poem. The deterministic rhythm engine runs entirely in the browser; AI generation closes
the loop against it (generate → verify → fix, up to 3 rounds), grounded by RAG over
唐诗三百首 + 宋词三百首.

**Two deployments:**

| Deployment | AI | RAG | Where |
|---|---|---|---|
| **Web (Google Cloud / Firebase)** | Gemini via a thin backend proxy (key server-side) | Firestore vector search | `poetry-500709.web.app` |
| **小程序** | 诗人大比拼 — 4 poets via TokenHub (hy3/qwen3.5-plus/deepseek-v4-pro-202606/glm-5.2) | CloudBase 知识库 via `battle-retrieve` relay | `code/miniprogram/` (Taro), see `docs/deployment/SETUP.md` |

> **Retired 2026-08-10:** a third flavor — the same SPA built for CloudBase with 混元
> `hy3-preview` — existed to compare 混元 against Gemini on 格律 quality. It is no longer
> deployed. Its code is still in the tree (`hunyuanService.ts`, the `aiProvider` dispatcher,
> `build:cloudbase`) and its two cloud functions (`rag-retrieve`, `hitl-log`) are still
> declared, but nothing calls them.
>
> **CloudBase itself is not retired** — it still hosts the mini program's backend
> (the five `battle-*` functions) and the 知识库 corpus that `battle-retrieve` reads.

The two RAG stores share an upstream corpus but are **separate, non-interchangeable
pipelines** in two disconnected clouds — the mini-program cannot reach Firestore, and the
知识库 is its only retrieval source. Every persisted data asset (corpora, HITL logs, quota
counters, credentials), who reads it, and what is safe to delete: **`DATA-INVENTORY.md`**.

## The intelligent input flow

There is a single smart input box. It reads what you type and steers you:

- **Free-form prose / a mood** (anything within the length limit) → offers to generate
  a poem in one of four forms (五绝 / 七绝 / 五律 / 七律) via the AI generate→verify→fix loop.
- **An exact 20 / 28 / 40 / 56 Chinese-character input** → recognized as a 五绝 / 七绝 /
  五律 / 七律 respectively, and instantly 格律-checked character by character.

A generated poem can be pushed back into the box for live re-checking, and a poem can be
re-written by the AI on request. Detection lives in `packages/core/src/intentDetector.ts`;
the engine and all shared pure logic live in the `@poetry/core` package (`packages/core/`).

## 文档

完整索引见 [`docs/README.md`](./docs/README.md)。常用的几份：

- [数据清单](./docs/DATA-INVENTORY.md) —— 所有数据资产：在哪、谁在读、能不能删
- [部署 · Firebase](./docs/deployment/DEPLOY.md) / [部署 · CloudBase](./docs/deployment/DEPLOY-CLOUDBASE.md)
- [小程序环境搭建](./docs/deployment/SETUP.md) / [小程序发布清单](./docs/release/PUBLISH.md)

## Development

```bash
npm install        # also wires git hooks via the `prepare` script
npm run dev        # Vite dev server with HMR (Gemini flavor)
npm run build      # typecheck (tsc -b) + production build → dist/
npm run lint       # oxlint
npm run typecheck  # tsc -b
npm run test       # rhythm-engine test suite (packages/core/src/testEngine.ts)
npm run check      # lint + typecheck + test (what CI runs)

npm run dev:cloudbase    # dev server for the CloudBase/混元 flavor
npm run build:cloudbase  # build the CloudBase/混元 flavor
npm run build:kb         # regenerate the CloudBase 知识库 corpus files
```

## Automation

- **Git hooks** (`.githooks/`, wired automatically by `npm install`): `pre-commit` runs
  lint + typecheck; `pre-push` runs the engine tests. Bypass once with `--no-verify`.
- **CI / auto-deploy** (`.github/workflows/deploy.yml`): `npm run check` + builds run on
  PRs and `main`; pushes to `main` additionally deploy Hosting + Functions + Firestore
  to the Firebase project (`poetry-500709`). Needs the `FIREBASE_SERVICE_ACCOUNT` repo
  secret — see `DEPLOY.md`.
- **CloudBase deploys are manual** (`tcb` CLI) — guide in `DEPLOY-CLOUDBASE.md`.

## Configuration

- **Firebase flavor:** the Gemini key lives server-side in the `GEMINI_KEY` Secret Manager
  secret; the browser calls the same-origin `/api/*` proxy, which also enforces a daily
  call budget and logs every generation for the HITL data flywheel. A personal key
  (`localStorage('gemini_api_key')` or `VITE_GEMINI_API_KEY` in a gitignored `.env`) is an
  optional power-user override that calls Gemini directly — useful for `npm run dev`,
  which has no proxy.
- **CloudBase flavor:** no real secret in the client — a publishable key plus a fixed
  registered app user; spend is capped by the prepaid token package. The 知识库 admin API
  key stays in a gitignored `.env`, injected into the `rag-retrieve` cloud function at
  deploy time.
