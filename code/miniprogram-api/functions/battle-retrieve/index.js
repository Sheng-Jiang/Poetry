/**
 * battle-retrieve — 自建向量检索，为每位诗人取回语料中最相近的几首作为写作参照。
 *
 * 取代原先的 CloudBase AI 知识库方案。原因见 scripts/buildVectorIndex.ts 顶部：
 * 知识库检索 API 不支持按元数据过滤，作者只存在于 chunk 正文里，只能「全局召回 100 条
 * 再后过滤」—— 而 limit=100 已是接口硬上限。语料占比低的诗人（实测白居易 0.57%）
 * 会**静默返回空**，生成退化成无参照，且两层都 fail-open、不报任何错。
 * 自建之后作者可以**先过滤再打分**，每位诗人保证有候选。
 *
 * 索引随函数打包：corpus/corpus.json + corpus/vectors.bin。
 * 由 `npm run build:index` 生成，**gitignored —— 部署本函数前必须重新生成**，
 * 否则线上会因缺文件而静默空召回。
 *
 * 查询向量由 TokenHub 的 kinfra-text-embedding-0.6b 实时计算，**必须与建索引时同一个模型**，
 * 换模型要两边同时换，否则相似度无意义。
 *
 * 任何失败都 fail-open 返回空数组：检索只是参照，不该让整场对局失败。
 */

const fs = require('fs');
const path = require('path');

const CORPUS_DIR = path.join(__dirname, 'corpus');

const TOKENHUB_BASE_URL = process.env.TOKENHUB_BASE_URL || 'https://tokenhub.tencentmaas.com/v1';
const EMBED_MODEL = 'kinfra-text-embedding-0.6b';
const EMBED_TIMEOUT_MS = 8000;

// CloudBase 会复用容器，索引只在冷启动时读一次。
let cached = null;

/**
 * 载入索引。vectors.bin 是 Float32 原始字节（行主序），所以还要除以维度做边界检查。
 */
function loadIndex() {
  if (cached) return cached;

  const meta = JSON.parse(fs.readFileSync(path.join(CORPUS_DIR, 'corpus.json'), 'utf8'));
  const buf = fs.readFileSync(path.join(CORPUS_DIR, 'vectors.bin'));
  const { poems, dim, model } = meta;

  const expected = poems.length * dim;
  const flat = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  if (flat.length !== expected) {
    throw new Error(`向量文件与语料不符：${flat.length} != ${poems.length} × ${dim}`);
  }

  // 作者 → 行号。作者在生成期已保证非空（buildVectorIndex 有断言）。
  const byAuthor = new Map();
  poems.forEach((p, i) => {
    if (!byAuthor.has(p.a)) byAuthor.set(p.a, []);
    byAuthor.get(p.a).push(i);
  });

  console.log(`索引载入：${poems.length} 首 / ${dim} 维 / ${model}，作者 ${byAuthor.size} 位`);
  cached = { poems, dim, model, flat, byAuthor };
  return cached;
}

/** L2 归一化 —— 归一化后余弦相似度就是点积。 */
function normalize(v) {
  let sum = 0;
  for (const x of v) sum += x * x;
  const n = Math.sqrt(sum) || 1;
  const out = new Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = v[i] / n;
  return out;
}

/** 调用 TokenHub 取查询向量。失败抛出，由 main 兜成空结果。 */
async function embedQuery(text) {
  const apiKey = process.env.TOKENHUB_API_KEY;
  if (!apiKey) throw new Error('TOKENHUB_API_KEY 未配置');

  const res = await fetch(`${TOKENHUB_BASE_URL}/embeddings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    // 截断是防御性的：用户输入已由前端的字数上限约束，这里只防异常长的载荷。
    body: JSON.stringify({ model: EMBED_MODEL, input: [text.slice(0, 500)] }),
    signal: AbortSignal.timeout(EMBED_TIMEOUT_MS),
  });

  if (!res.ok) throw new Error(`embedding HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);

  const body = await res.json();
  const vec = body?.data?.[0]?.embedding;
  if (!Array.isArray(vec) || !vec.length) throw new Error('embedding 返回为空');
  return vec;
}

exports.main = async (event = {}) => {
  const text = typeof event.text === 'string' ? event.text.trim() : '';
  const author = typeof event.author === 'string' ? event.author.trim() : '';
  const topK = Math.min(Math.max(Number(event.topK) || 5, 1), 10);

  if (!text) return { results: [] };

  try {
    const { poems, dim, flat, byAuthor } = loadIndex();

    // 作者不在索引里时退回全量检索，而不是返回空 —— 客户端新增诗人不该直接失明。
    const scope = (author && byAuthor.get(author)) || poems.map((_, i) => i);

    const qv = normalize(await embedQuery(text));
    if (qv.length !== dim) {
      throw new Error(`查询向量维度 ${qv.length} 与索引 ${dim} 不符，模型可能已变更`);
    }

    const scored = [];
    for (const i of scope) {
      let dot = 0;
      const base = i * dim;
      for (let d = 0; d < dim; d++) dot += qv[d] * flat[base + d];
      scored.push({ i, score: dot });
    }
    scored.sort((a, b) => b.score - a.score);

    const results = scored.slice(0, topK).map(({ i, score }) => {
      const p = poems[i];
      return {
        text: p.x,
        title: p.t,
        author: p.a,
        dynasty: p.d,
        source: p.s,
        distance: 1 - score,
      };
    });

    return { results };
  } catch (err) {
    console.error('[battle-retrieve] 检索失败，返回空参照:', err);
    return { results: [] };
  }
};
