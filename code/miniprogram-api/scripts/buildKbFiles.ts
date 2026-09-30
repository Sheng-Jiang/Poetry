import { mkdir, writeFile } from 'node:fs/promises';
import * as OpenCC from 'opencc-js';

// 生成检索语料：与 functions/src/ingest.ts 同源同转换（chinese-poetry + 繁→简），
// 每首诗一个 "## 标题 · 作者（朝代）" 小节 —— 该标题行是解析契约，
// 读取方是 scripts/corpusParse.ts（`npm run build:index` 用它建向量索引），
// 改动格式必须同步改它并跑 scripts/testCorpusParse.ts。
//
// 【为什么要按诗人配平语料】四位「诗人大比拼」出场诗人必须都召回得到。历史上这里踩过两次：
// 其一，知识库检索 API 不支持按元数据过滤，battle-retrieve 只能全局召回 100 条再按作者筛，
// 所以某位诗人能召回多少基本取决于他在语料里的占比 —— 2026-08-10 实测（6 组查询）：
// 李白 51 首≈5% → 零空召回；白居易 6 首≈0.6% → 6 组里有 2 组完全召不回，生成静默退化为无参照。
// 现在改为自建向量检索（可按作者先过滤再打分），配平不再是召回正确性的前提，
// 但仍然必要：占比决定这位诗人的候选池有多大，池子太小就永远是那几首。
// 故对四位出场诗人配平到 POET_TARGET。
const SOURCES = [
  {
    name: '唐诗三百首',
    dynasty: '唐',
    url: 'https://raw.githubusercontent.com/chinese-poetry/chinese-poetry/master/%E5%85%A8%E5%94%90%E8%AF%97/%E5%94%90%E8%AF%97%E4%B8%89%E7%99%BE%E9%A6%96.json',
  },
  {
    name: '宋词三百首',
    dynasty: '宋',
    url: 'https://raw.githubusercontent.com/chinese-poetry/chinese-poetry/master/%E5%AE%8B%E8%AF%8D/%E5%AE%8B%E8%AF%8D%E4%B8%89%E7%99%BE%E9%A6%96.json',
  },
];

// 每位出场诗人在整个语料里的目标篇数（含三百首里已有的）。约占语料 12%，
// 远高于实测的 ~5% 可靠线。李清照存世作品不足此数，全收即可。
const POET_TARGET = 120;

// 补充语料：分片 JSON，只挑出对应诗人。dynasty 用于标题行。
const EXTRA_SOURCES = [
  {
    name: '全宋词',
    dynasty: '宋',
    base: 'https://raw.githubusercontent.com/chinese-poetry/chinese-poetry/master/%E5%AE%8B%E8%AF%8D/ci.song.',
    max: 21000,
    authors: ['苏轼', '李清照'],
  },
  {
    name: '全唐诗',
    dynasty: '唐',
    base: 'https://raw.githubusercontent.com/chinese-poetry/chinese-poetry/master/%E5%85%A8%E5%94%90%E8%AF%97/poet.tang.',
    max: 57000,
    authors: ['李白', '白居易'],
  },
];
const SHARD_STEP = 1000;

// 应用只支持这四种近体诗字数（见 packages/core/src/intentDetector.ts 的 FORM_BY_COUNT）。
// 补录时优先选这些形制的作品，给模型的参照才和它要写的东西同构。
const SUPPORTED_FORM_CHARS = new Set([20, 28, 40, 56]);

interface PoemEntry {
  author?: string;
  title?: string;
  rhythmic?: string;
  paragraphs?: string[];
}

interface Section {
  body: string;
  md: string;
}

const OUT_DIR = new URL('../kb/', import.meta.url);

/** 分片顺序拉取，GitHub raw 偶发 ETIMEDOUT/限流，失败重试几次再放弃。 */
async function getJson(url: string, label: string, tries = 4): Promise<PoemEntry[]> {
  for (let t = 1; t <= tries; t++) {
    try {
      const res = await fetch(url);
      if (res.ok) return (await res.json()) as PoemEntry[];
      if (t === tries) throw new Error(`HTTP ${res.status}`);
    } catch (err) {
      if (t === tries) throw new Error(`下载失败 ${label}: ${String(err)}`);
    }
    await new Promise((r) => setTimeout(r, 1500 * t));
  }
  throw new Error(`下载失败 ${label}`);
}

/** 去重键：抹掉全部空白后的正文 —— 同一首诗在不同集子里换行方式可能不同。 */
const bodyKey = (body: string): string => body.replace(/\s+/g, '');

/** 只数汉字，判断是否为应用支持的近体诗形制。 */
const isSupportedForm = (body: string): boolean =>
  SUPPORTED_FORM_CHARS.has(body.replace(/[^一-鿿]/g, '').length);

/** 等距抽样取 k 条：直接截断会集中在作品集开头，等距能覆盖全集且结果可复现。 */
function pick<T>(items: T[], k: number): T[] {
  if (items.length <= k) return items;
  const out: T[] = [];
  for (let i = 0; i < k; i++) out.push(items[Math.floor((i * items.length) / k)]);
  return out;
}

function toBody(poem: PoemEntry, toSimplified: (s: string) => string): string {
  return (poem.paragraphs ?? [])
    .map((p) => toSimplified(p).trim())
    .filter((p) => p.length >= 4)
    .join('\n');
}

async function main(): Promise<void> {
  const toSimplified = OpenCC.Converter({ from: 't', to: 'cn' });
  await mkdir(OUT_DIR, { recursive: true });

  // 全语料去重集：三百首优先占位，补充语料里重复的直接丢弃。重复 chunk 会白白挤占
  // 那 100 条召回名额 —— 在这个架构里召回名额就是最稀缺的资源。
  const seen = new Set<string>();
  const already = new Map<string, number>(); // 各出场诗人在三百首里已有多少首

  for (const src of SOURCES) {
    const poems = await getJson(src.url, src.name);
    const sections: string[] = [];
    let duplicates = 0;
    for (const poem of poems) {
      const title = toSimplified(poem.title || poem.rhythmic || '无题').trim();
      const author = toSimplified(poem.author || '佚名').trim();
      const body = toBody(poem, toSimplified);
      if (!body) continue;
      const key = bodyKey(body);
      // 三百首**自身**就有重复：同一首诗以乐府异名重出（「杂曲歌辞 清平调 一」vs「清平调 一」），
      // 也有同诗异归属（「登楼 · 朱斌」vs「登鹳雀楼 · 王之涣」）。上游数据问题，这里只做
      // 去重、不做校订：**保留先出现的那条**，因此个别作品可能留下的是存疑归属。
      if (seen.has(key)) {
        duplicates++;
        continue;
      }
      seen.add(key);
      already.set(author, (already.get(author) ?? 0) + 1);
      sections.push(`## ${title} · ${author}（${src.dynasty}）\n\n${body}\n`);
    }
    await writeFile(new URL(`${src.name}.md`, OUT_DIR), `# ${src.name}\n\n${sections.join('\n')}`);
    console.log(
      `${src.name}: ${sections.length} 首 → cloudbase/kb/${src.name}.md（源内重复剔除 ${duplicates} 首）`
    );
  }

  for (const src of EXTRA_SOURCES) {
    // 先收齐该源里这些诗人的全部作品，再按目标篇数挑选 —— 等距抽样必须先知道总数。
    const pool = new Map<string, Section[]>(src.authors.map((a) => [a, []]));
    let duplicates = 0;
    for (let idx = 0; idx <= src.max; idx += SHARD_STEP) {
      const poems = await getJson(`${src.base}${idx}.json`, `${src.name} ${idx}`);
      for (const poem of poems) {
        const author = toSimplified(poem.author || '').trim();
        const bucket = pool.get(author);
        if (!bucket) continue;
        const body = toBody(poem, toSimplified);
        if (!body) continue;
        const key = bodyKey(body);
        if (seen.has(key)) {
          duplicates++;
          continue;
        }
        seen.add(key); // 同源内部也可能重出，先占位
        const title = toSimplified(poem.title || poem.rhythmic || '无题').trim();
        bucket.push({ body, md: `## ${title} · ${author}（${src.dynasty}）\n\n${body}\n` });
      }
      process.stderr.write('.');
    }
    process.stderr.write('\n');

    const sections: string[] = [];
    const report: string[] = [];
    for (const author of src.authors) {
      const all = pool.get(author) ?? [];
      const have = already.get(author) ?? 0;
      const need = Math.max(0, POET_TARGET - have);
      // 按正文排序，使结果与抓取顺序无关，重跑可复现。
      all.sort((a, b) => (a.body < b.body ? -1 : a.body > b.body ? 1 : 0));
      // 先从近体诗形制里挑，不够再用其余作品补足（苏轼/李清照是词，基本走后者）。
      const preferred = all.filter((s) => isSupportedForm(s.body));
      const rest = all.filter((s) => !isSupportedForm(s.body));
      const chosen = pick(preferred, need);
      if (chosen.length < need) chosen.push(...pick(rest, need - chosen.length));
      sections.push(...chosen.map((s) => s.md));
      report.push(
        `${author} 选 ${chosen.length}（候选 ${all.length}，合形制 ${preferred.length}；三百首已有 ${have}，合计 ${chosen.length + have}）`
      );
    }
    await writeFile(new URL(`${src.name}.md`, OUT_DIR), `# ${src.name}\n\n${sections.join('\n')}`);
    console.log(
      `${src.name}: ${sections.length} 首 → cloudbase/kb/${src.name}.md\n  ${report.join('\n  ')}\n  与已有语料重复剔除 ${duplicates} 首`
    );
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
