/**
 * 从 kb/*.md 生成 battle-retrieve 的本地向量索引。
 *
 * 背景：本 flavor 原先用 CloudBase AI 知识库做检索，但知识库有两个结构性问题 ——
 *   1. 检索 API 不支持按元数据过滤，作者只存在于 chunk 正文的 `## 标题` 里，
 *      所以只能「全局召回 100 条再按作者过滤」，limit=100 还是接口硬上限。
 *      作者作品在语料里占比不足时（实测白居易 0.57%）会**静默返回空**，
 *      生成退化为无参照 —— 且两层都是 fail-open，不会有任何报错。
 *   2. KB_API_KEY 是**环境级**的，换环境必须重新在控制台签发，且语料只能人工上传。
 *
 * 改为自建：语料随云函数打包，查询向量在函数内实时算，余弦相似度在函数内做。
 * 这样作者可以**先过滤再打分**（保证每位诗人都有候选），也彻底去掉了控制台环节。
 * 实测同一查询下，本方案的作者内召回质量 ≥ 原知识库。
 *
 * 用法：npm run build:index
 * 产物：functions/battle-retrieve/corpus/{corpus.json,vectors.bin}（**gitignored，部署前必须重新生成**）
 */

import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import { type Poem, parseCorpusMarkdown, normalize, cosine } from './corpusParse.js';

const API_KEY = process.env.TOKENHUB_API_KEY;
const BASE_URL = process.env.TOKENHUB_BASE_URL || 'https://tokenhub.tencentmaas.com/v1';

/**
 * 0.6b 是 TokenHub 上最小的文本向量模型（1024 维）。选它是因为索引要**随函数打包**：
 * 4b 的 2560 维会让产物大 2.5 倍，而实测同一查询下两者的作者内 top-3 没有可见差距。
 * 注意这是 TokenHub 托管的服务 ID（同 hy3 一样是账号级服务名），不是模型公开名。
 */
const EMBED_MODEL = 'kinfra-text-embedding-0.6b';
const BATCH = 32;

/** 出场诗人，与 poets.ts 的 MODELS 对应 —— 自检按这里逐个召回。 */
const POETS = ['李白', '白居易', '苏轼', '李清照'];

const KB_DIR = new URL('../kb/', import.meta.url);
const OUT_DIR = new URL('../functions/battle-retrieve/corpus/', import.meta.url);

async function loadCorpus(): Promise<Poem[]> {
  const files = (await readdir(KB_DIR)).filter((f) => f.endsWith('.md')).sort();
  const all: Poem[] = [];
  for (const f of files) {
    const poems = parseCorpusMarkdown(await readFile(new URL(f, KB_DIR), 'utf8'), f);
    console.log(`  ${f}: ${poems.length} 首`);
    all.push(...poems);
  }
  return all;
}

async function post(body: unknown, tries = 3): Promise<Record<string, unknown>> {
  let delay = 1000;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(`${BASE_URL}/embeddings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_KEY}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(60000),
      });
      if ((res.status === 429 || res.status >= 500) && i < tries - 1) {
        console.warn(`  HTTP ${res.status}，${delay}ms 后重试…`);
        await new Promise((r) => setTimeout(r, delay));
        delay *= 2;
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status} - ${(await res.text()).slice(0, 300)}`);
      return (await res.json()) as Record<string, unknown>;
    } catch (err) {
      if (i === tries - 1) throw err;
      await new Promise((r) => setTimeout(r, delay));
      delay *= 2;
    }
  }
  throw new Error('embedding 重试次数耗尽');
}

async function embed(texts: string[]): Promise<number[][]> {
  const data = (await post({ model: EMBED_MODEL, input: texts })) as {
    data?: Array<{ embedding: number[] }>;
  };
  const rows = (data.data ?? []).map((r) => r.embedding);
  if (rows.length !== texts.length) {
    throw new Error(`向量条数不符：请求 ${texts.length}，返回 ${rows.length}`);
  }
  return rows;
}

async function main(): Promise<void> {
  if (!API_KEY) throw new Error('缺少 TOKENHUB_API_KEY（见 .env）');

  console.log('解析语料：');
  const poems = await loadCorpus();
  if (!poems.length) throw new Error('语料为空，检查 kb/ 目录');

  const missing = poems.filter((p) => !p.t || !p.a || !p.d);
  if (missing.length) {
    throw new Error(`${missing.length} 首的标题/作者/朝代解析为空，格式契约可能已漂移`);
  }
  console.log(`合计 ${poems.length} 首`);

  console.log(`\n调用 ${EMBED_MODEL} 生成向量（批 ${BATCH}）：`);
  const vectors: number[][] = [];
  let dim = 0;
  for (let i = 0; i < poems.length; i += BATCH) {
    const batch = poems.slice(i, i + BATCH);
    const rows = await embed(batch.map((p) => `${p.t}\n${p.x}`));
    if (!dim) dim = rows[0].length;
    if (rows.some((r) => r.length !== dim)) throw new Error('向量维度不一致');
    vectors.push(...rows.map(normalize));
    process.stdout.write(`\r  ${Math.min(i + BATCH, poems.length)}/${poems.length}`);
  }
  console.log();

  await mkdir(OUT_DIR, { recursive: true });
  await writeFile(
    new URL('corpus.json', OUT_DIR),
    JSON.stringify({ model: EMBED_MODEL, dim, poems })
  );
  // Float32 原始字节，行主序。比 base64 的 JSON 小 ~25%，且解析只是建视图。
  const flat = new Float32Array(poems.length * dim);
  vectors.forEach((v, i) => flat.set(v, i * dim));
  await writeFile(new URL('vectors.bin', OUT_DIR), Buffer.from(flat.buffer));

  const bytes = flat.byteLength;
  console.log(
    `\n产物：corpus.json + vectors.bin（${poems.length} × ${dim}，${(bytes / 1048576).toFixed(2)} MiB）`
  );

  // 自检：生成完立刻按作者各召回一次。若这里空召回，线上也会空召回。
  const probe = process.argv[2] || '秋夜思乡';
  const qv = normalize((await embed([probe]))[0]);
  const scores = vectors.map((v) => cosine(qv, v));
  console.log(`\n自检（查询「${probe}」）：`);
  for (const author of POETS) {
    const hits = poems.filter((p) => p.a === author).length;
    const rows = poems
      .map((p, i) => ({ p, s: scores[i] }))
      .filter((r) => r.p.a === author)
      .sort((x, y) => y.s - x.s)
      .slice(0, 3);
    const empty = rows.every((r) => r.s <= 0);
    console.log(`  ${author}（语料 ${hits} 首）${empty ? ' ⚠ 全零！' : ''}`);
    for (const r of rows) console.log(`      ${r.s.toFixed(4)}  ${r.p.t} · ${r.p.d}`);
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
