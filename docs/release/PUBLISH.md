# 为你赋诗一首 — Publish Guide (发布上线步骤)

Step-by-step checklist to take the mini program from the current repo state to a public
release on WeChat. Follow in order — the ordering matters (e.g. the privacy declaration
must exist *before* the share-poster save can work on a real device).

**Registered identity:** 「为你赋诗一首」, AppID `wx07f6812199ba3045`
(already set in `project.config.json`).

**Already done (repo side, 2026-07-16):**
- ✅ Package size fixed: `dist/` is **1.71MB**, under WeChat's 2MB main-package cap
  (Pingshui dict compressed from 2MB to 75KB in `packages/core/src/pingshui.ts`).
- ✅ Cloud functions (`battle-generate|complete|retrieve|log|history`) deployed on CloudBase env
  `poetry-d1gtn4dqt7cf6c57b` (ap-shanghai) — see `SETUP.md`.

> ⚠️ **2026-09-29: the server side has moved to the company account's env
> `ruisitongda-d6geyeqwh9c6b45a1`, and the client now points at it.**
> Functions, collections, app user and publishable key are all in place, and
> `battleService.ts` has been repointed and rebuilt (`npm run build:weapp` verified: new env in
> the bundle, no trace of the old one, 1.67 MiB). **Everything below that names
> `poetry-d1gtn4dqt7cf6c57b` now describes the previously-published v1.02, not the build you
> are about to upload.**
>
> Step 3 (请求合法域名) is **done** — the new env id was whitelisted 2026-09-29
> (see `docs/deployment/CLOUDBASE-MIGRATION.md` §2.8). **The two old `poetry-d1gtn4dqt7cf6c57b`
> hosts must stay in that list for now.** v1.02 still resolves against them, so removing them
> breaks every user who has not yet updated — the same broken-login failure mode as omitting
> the new ones. Drop them in a *later* edit, once the new version is released and the v1.02
> tail has drained. Skipping Step 3 entirely is what presents as a broken login rather than a
> config gap.
- ✅ `project.config.json` points at the real AppID; `dist/` rebuilt.

Console for all account-side steps: [mp.weixin.qq.com](https://mp.weixin.qq.com), logged in
as the account that registered 为你赋诗一首.

---

## Step 1 — 小程序信息 (basic info)

Console → 设置 → 基本设置:

- [ ] **头像 (icon)**: upload one (a plain 声律/诗 motif works; required before release).
- [ ] **简介 (description)**: e.g. 「四位古代诗人各用一首格律诗回应你的题目，本地声律引擎
  逐字校验平仄押韵」.
- [ ] **服务类目 (service category)**: pick something available to your account type that
  honestly fits, e.g. 工具 类 (信息查询/效率 style subcategory). This same category is
  chosen again at review time — they must match.

> **AIGC caution:** WeChat has extra rules for apps whose content is AI-generated
> (深度合成/生成式AI regulations). Individual-subject accounts are sometimes asked for
> additional declarations or refused AI-specific categories. Strategy: pick a normal 工具
> category, describe the app honestly in the review notes, and see Step 7's contingency
> box if the reviewer raises an AIGC objection. Don't pre-emptively over-declare.

## Step 2 — 成员管理 (who can upload)

- [ ] Console → 成员管理: the WeChat account you'll log into DevTools with must be the
  管理员 or added as a 项目成员 with 开发者 permission. Otherwise Step 5's 上传 button
  fails with a permission error.

## Step 3 — 服务器域名 (domain whitelist)

Console → 开发管理 → 开发设置 → 服务器域名. The client only talks to CloudBase (LLM
calls happen server-side in the cloud functions — TokenHub's domain does **not** go here):

- [ ] **request合法域名** — BOTH are required, the SDK uses two different hosts.
  **The env id in these two changes with the migration** — the next release uses
  `ruisitongda-d6geyeqwh9c6b45a1`. The old `poetry-d1gtn4dqt7cf6c57b` hosts (**both** of them)
  stay listed alongside the new ones until the new version is out and v1.02 has drained —
  v1.02 still resolves against them, so removing them early breaks it:
  - `https://<envId>.api.tcloudbasegateway.com` — **鉴权 (`/auth/v1/signin`)**.
    Missing this is what made `signInWithPassword` fail with the useless
    `[CloudBase Auth] 操作失败 / category=UNKNOWN`; the real error was only visible by patching
    `wx.request`: `{"errMsg":"request:fail url not in domain list"}`.
  - `https://<envId>.<region>.tcb-api.tencentcloudapi.com` — the other APIs.
- [ ] **socket合法域名**: `wss://tcb-ws.tencentcloudapi.com`

Notes: changes take effect immediately (no re-review needed, even after release), but the
number of modifications per month is limited — batch your edits. After editing, hit
「刷新域名信息」 in DevTools.

> **Do NOT verify these hosts by grepping the built bundle.** Both `tcloudbasegateway.com` and
> `tcb-api.tencentcloudapi.com` are string constants inside `@cloudbase/js-sdk`, so a grep
> "confirms" whichever you happen to search for — that is exactly how the wrong host got
> recorded here and cost days of debugging. The only trustworthy check is the runtime URL:
> patch `wx.request` and log what it's actually called with.

## Step 4 — 用户隐私保护指引 (privacy declaration)

Console → 设置 → 服务内容声明 → 用户隐私保护指引 → 更新:

- [ ] Declare **「相册（仅写入）权限」** — used by the share-poster feature
  (`Taro.saveImageToPhotosAlbum`, "保存到相册" button). Purpose text: 「用于将生成的
  诗歌分享海报保存到用户相册」.
- [ ] Walk the rest of the form's checklist honestly; nothing else privacy-gated is used
  (no location, camera, user profile, clipboard *reading*, etc.).

> Without this declaration, new mini programs **hard-fail the album-save call** on real
> devices (the privacy framework blocks undeclared APIs) — do this before Step 5's device
> test, or the share feature will look broken.

## Step 5 — Local + real-device verification

- [ ] `cd miniprogram && npm run build:weapp` (already done if `dist/` is fresh).
- [ ] Open the project in WeChat DevTools (import `code/miniprogram/`, it points at `./dist`).
  DevTools now shows AppID `wx07f6812199ba3045`; log in with the Step-2 account.
- [ ] **Re-enable domain checking**: 详情 → 本地设置 → *uncheck*
  「不校验合法域名…」. The simulator now enforces Step 3's whitelist — this is the test
  that the whitelist entries are exactly right. Run a full battle generation.
- [ ] Click **预览 (Preview)**, scan the QR with WeChat, and test on the real device:
  generation end-to-end, plus 分享海报 → 保存到相册 (expect the album permission prompt).

Troubleshooting: if cloud calls fail only with domain checking on, the whitelist entry
has a typo (it must include the full `poetry-…` env prefix). If only the album save
fails, Step 4 wasn't completed or hasn't propagated yet.

## Step 6 — 上传 (upload a version)

- [ ] DevTools → 上传 button (top right). Version: `1.0.0`. 项目备注: e.g.
  「首个发布版本：诗人大比拼 + 分享海报」.
- [ ] Confirm it appears in Console → 版本管理 → 开发版本.

## Step 7 — 提交审核 (submit for review)

Console → 版本管理 → 开发版本 → 提交审核:

- [ ] 功能页面: `pages/index/index`, with a short function description per field.
- [ ] 服务类目: same as Step 1.
- [ ] 审核备注 (reviewer notes) — be concrete so the reviewer can pass it in one session:
  describe that the user enters a poem topic, four "poet" characters each return a
  classical poem, and the app checks 平仄/押韵 locally; give 2-3 example inputs
  (e.g. 「秋夜思乡」) and expected behavior (~10-30s generation time).
- [ ] Submit. Reviews typically take from a few hours up to 7 days.

> **If rejected for AIGC/content-safety reasons**, in order of preference:
> 1. Complete whatever specific declaration/类目 the rejection names, and resubmit.
> 2. Add server-side content moderation to the cloud functions (e.g. Tencent Cloud 文本
>    内容安全 / WeChat `msgSecCheck` on the user's topic input and on generated poems)
>    and describe that measure in the resubmission notes.
> 3. Worst case: release a checker-only version (the local rhythm engine needs no AI) and
>    add generation back in a later version once compliance is sorted.
> Paste the exact rejection text into a Claude session — rejections name the specific
> rule, and the fix is usually narrow.

## Step 8 — 发布 (release)

- [ ] After 审核通过, Console → 版本管理 → 审核版本 → **发布** (choose 全量发布).
- [ ] Search 「为你赋诗一首」 in WeChat's 搜一搜 to confirm it's live (indexing can lag a
  few hours).

## Step 9 — Post-release watch items

- **Spend/quota**: TokenHub usage at
  [console.cloud.tencent.com/tokenhub](https://console.cloud.tencent.com/tokenhub); the
  per-client daily budget lives in `battle_rate_limits` (see `SETUP.md` §2).
- **Errors**: `tcb fn log battle-generate -e poetry-d1gtn4dqt7cf6c57b` for server-side
  failures; Console → 运维中心 for client-side JS errors from real users.
- **Model drift**: if all 4 poets suddenly fail with `不支持的模型`/401, the TokenHub
  service IDs changed — see the supplier table in `SETUP.md` §1.
- Later code releases repeat Steps 5-8 only (bump the version number each upload).
