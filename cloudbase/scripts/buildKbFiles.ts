import { mkdir, writeFile } from 'node:fs/promises';
import * as OpenCC from 'opencc-js';

// 生成知识库上传文件：与 functions/src/ingest.ts 同源同转换（chinese-poetry + 繁→简），
// 每首诗一个 "## 标题 · 作者（朝代）" 小节 —— 该标题行是 rag-retrieve 解析回
// PoemReference 的契约，改动格式必须同步改 cloudbase/functions/rag-retrieve/index.js。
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

interface PoemEntry {
  author?: string;
  title?: string;
  rhythmic?: string;
  paragraphs?: string[];
}

// 全宋词分片（ci.song.0 … ci.song.21000），只筛小程序「诗人大比拼」用到的两位宋代词人。
// 与 functions/src/ingest.ts 的筛选口径一致：宋词三百首里两人的作品寥寥，不补这一份语料，
// 知识库侧检索几乎召不回他们的诗作（详见 DATA-INVENTORY.md §2.1）。
const CI_SONG_BASE =
  'https://raw.githubusercontent.com/chinese-poetry/chinese-poetry/master/%E5%AE%8B%E8%AF%8D/';
const CI_SONG_MAX = 21000;
const CI_SONG_STEP = 1000;
const CI_SONG_AUTHORS = new Set(['苏轼', '李清照']);

const OUT_DIR = new URL('../kb/', import.meta.url);

/** 22 个分片顺序拉取，GitHub raw 偶发 ETIMEDOUT/限流，失败重试几次再放弃。 */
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

/** 去重键：抹掉全部空白后的正文 —— 同一首词在 宋词三百首 与 全宋词 里换行方式可能不同。 */
const bodyKey = (body: string): string => body.replace(/\s+/g, '');

async function main(): Promise<void> {
  const toSimplified = OpenCC.Converter({ from: 't', to: 'cn' });
  await mkdir(OUT_DIR, { recursive: true });

  // 记下三百首系列已收的正文，供后面 全宋词 去重：知识库检索无法按作者过滤，只能全局召回
  // 后再筛，而 limit 硬上限是 100 —— 重复的 chunk 会白白挤占召回名额。
  const seen = new Set<string>();

  for (const src of SOURCES) {
    const poems = await getJson(src.url, src.name);
    const sections: string[] = [];
    for (const poem of poems) {
      const title = toSimplified(poem.title || poem.rhythmic || '无题').trim();
      const author = toSimplified(poem.author || '佚名').trim();
      const body = (poem.paragraphs ?? [])
        .map((p) => toSimplified(p).trim())
        .filter((p) => p.length >= 4)
        .join('\n');
      if (!body) continue;
      seen.add(bodyKey(body));
      sections.push(`## ${title} · ${author}（${src.dynasty}）\n\n${body}\n`);
    }
    await writeFile(new URL(`${src.name}.md`, OUT_DIR), `# ${src.name}\n\n${sections.join('\n')}`);
    console.log(`${src.name}: ${sections.length} 首 → cloudbase/kb/${src.name}.md`);
  }

  const sections: string[] = [];
  const perAuthor = new Map<string, number>();
  let duplicates = 0;
  for (let idx = 0; idx <= CI_SONG_MAX; idx += CI_SONG_STEP) {
    const poems = await getJson(`${CI_SONG_BASE}ci.song.${idx}.json`, `全宋词 ${idx}`);
    for (const poem of poems) {
      const author = toSimplified(poem.author || '').trim();
      if (!CI_SONG_AUTHORS.has(author)) continue;
      const title = toSimplified(poem.title || poem.rhythmic || '无题').trim();
      const body = (poem.paragraphs ?? [])
        .map((p) => toSimplified(p).trim())
        .filter((p) => p.length >= 4)
        .join('\n');
      if (!body) continue;
      const key = bodyKey(body);
      if (seen.has(key)) {
        duplicates++;
        continue;
      }
      seen.add(key);
      perAuthor.set(author, (perAuthor.get(author) ?? 0) + 1);
      sections.push(`## ${title} · ${author}（宋）\n\n${body}\n`);
    }
    process.stderr.write('.');
  }
  process.stderr.write('\n');
  await writeFile(new URL('全宋词.md', OUT_DIR), `# 全宋词\n\n${sections.join('\n')}`);
  const breakdown = [...perAuthor].map(([a, n]) => `${a} ${n}`).join('，');
  console.log(
    `全宋词: ${sections.length} 首（${breakdown}；与三百首重复剔除 ${duplicates} 首）→ cloudbase/kb/全宋词.md`
  );
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
