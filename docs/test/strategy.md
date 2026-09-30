# 测试策略

## 现状：两个测试文件，都与被测代码同处

| 测试 | 测什么 | 怎么跑 |
|---|---|---|
| `packages/core/src/testEngine.ts` | 格律引擎 `checkPoem()` —— 平仄、押韵、粘对、拗救 | `npm run test`（经 tsx） |
| `code/miniprogram-api/scripts/testCorpusParse.ts` | 语料 `## 标题 · 作者（朝代）` 标题行的解析契约 —— `buildKbFiles.ts` 写、`corpusParse.ts` 读，错位了不会报错只会写出错索引（小程序 RAG 的生命线） | `npm run test`（经 tsx） |

## 为什么测试不集中放在顶层 test/ 目录

**同处是有功能作用的，不只是风格偏好。** `.claude/settings.json` 里的 PostToolUse hook
监听 `rhythmEngine.ts` / `poemParser.ts` / `pingshui.ts` 的改动并自动跑 `npm run test` ——
把测试搬走会削弱引擎与其测试之间的这条链路。`.githooks/pre-push` 同样依赖 `npm run test`。

`npm run test` 依次跑上面两个文件（都是 console 断言，失败即 `throw`），
所以 pre-push 与 PostToolUse hook 同时覆盖引擎与语料解析。

等测试文件多到两位数、需要分层组织时再重议。现在只有 2 个。

## 优先测什么

格律引擎是**唯一确定性的、纯函数的核心**，也是两个部署共用的部分，所以测试火力
集中在这里；`testEngine.ts` 是普通的 console 断言，失败即 `throw`。

LLM 生成侧**刻意不做单元测试** —— 输出不确定。它的正确性由引擎在 agentic loop 里
把关（generate → `checkPoem` → 带着错误回炉，最多 3 轮），引擎的错误计数就是客观指标。

RAG 检索的**打分**侧也不做单元测试（依赖远端 embedding，结果不确定），只测**解析契约**
（`testCorpusParse.ts`），因为那部分漂移时不会报错、只会静默写出字段错位的索引。

打分本身改用 `npm run build:index` 末尾的**自检**：建完索引立刻按四位诗人各召回一次，
空召回会打 `⚠ 全零！`。判据是四位诗人都不能空召回。这一点很重要，因为检索层是 fail-open 的
—— 召回为空不会报错，只会静默退化为无参照生成，没人主动看就没人会发现。

## 加测试时

- 引擎相关的用例加进 `packages/core/src/testEngine.ts`（`CLAUDE.md` 已如此要求）；
  语料标题行格式相关的加进 `testCorpusParse.ts`。
- `npm run check` = lint + typecheck + 两个测试文件，是「完工」的判据，CI 与 git hook 跑的都是它。
