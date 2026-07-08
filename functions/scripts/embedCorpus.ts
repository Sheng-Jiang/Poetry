/**
 * One-time offline job: download 唐诗三百首 + 宋词三百首, convert to simplified,
 * embed each couplet/line with Gemini, and write them to the Firestore
 * `poem_lines` collection (with a vector field) for RAG retrieval.
 *
 * Run from the `functions/` dir:
 *   GEMINI_KEY=<your key> \
 *   GOOGLE_APPLICATION_CREDENTIALS=<path to a SA key with Firestore write> \
 *   npm run embed
 *
 * (Or `gcloud auth application-default login` instead of the SA key.)
 * Idempotent: doc IDs are content hashes, so re-running overwrites in place.
 */
import { createHash } from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import * as OpenCC from 'opencc-js';

const PROJECT_ID = 'poetry-500709';
const EMBED_MODEL = 'gemini-embedding-001';
const EMBED_DIM = 768;
const EMBED_BATCH = 50; // texts per embedContent call (also the Firestore batch size)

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

interface Unit {
  id: string;
  text: string;
  title: string;
  author: string;
  dynasty: string;
  source: string;
}

const toSimplified = OpenCC.Converter({ from: 't', to: 'cn' });

const apiKey = process.env.GEMINI_KEY;
if (!apiKey) {
  console.error('✗ 缺少环境变量 GEMINI_KEY');
  process.exit(1);
}
const ai = new GoogleGenAI({ apiKey });

initializeApp({ credential: applicationDefault(), projectId: PROJECT_ID });
const db = getFirestore();

function hashId(source: string, text: string): string {
  return createHash('sha1').update(`${source}|${text}`).digest('hex');
}

async function collectUnits(): Promise<Unit[]> {
  const byId = new Map<string, Unit>();
  for (const src of SOURCES) {
    const res = await fetch(src.url);
    if (!res.ok) throw new Error(`下载失败 ${src.name}: HTTP ${res.status}`);
    const poems = (await res.json()) as PoemEntry[];
    let count = 0;
    for (const poem of poems) {
      const title = toSimplified(poem.title || poem.rhythmic || '');
      const author = toSimplified(poem.author || '');
      for (const para of poem.paragraphs ?? []) {
        const text = toSimplified(para).trim();
        if (text.length < 4) continue; // skip stray fragments
        const id = hashId(src.name, text);
        byId.set(id, { id, text, title, author, dynasty: src.dynasty, source: src.name });
      }
    }
    count = [...byId.values()].filter((u) => u.source === src.name).length;
    console.log(`· ${src.name}: ${poems.length} 首 → ${count} 句`);
  }

  // Load and filter 全宋词 shards for 苏轼 & 李清照
  for (let idx = 0; idx <= 21000; idx += 1000) {
    const url = `https://raw.githubusercontent.com/chinese-poetry/chinese-poetry/master/%E5%AE%8B%E8%AF%8D/ci.song.${idx}.json`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`下载失败 全宋词 ${idx}: HTTP ${res.status}`);
    const poems = (await res.json()) as PoemEntry[];
    let count = 0;
    for (const poem of poems) {
      const author = toSimplified(poem.author || '');
      if (author !== '苏轼' && author !== '李清照') continue;
      const title = toSimplified(poem.title || poem.rhythmic || '');
      for (const para of poem.paragraphs ?? []) {
        const text = toSimplified(para).trim();
        if (text.length < 4) continue;
        const id = hashId('全宋词', text);
        byId.set(id, { id, text, title, author, dynasty: '宋', source: '全宋词' });
        count++;
      }
    }
    console.log(`· 全宋词 shard ${idx}: ${poems.length} 首 中匹配 ${count} 句`);
  }

  return [...byId.values()];
}

async function embedBatch(texts: string[]): Promise<number[][]> {
  const res = await ai.models.embedContent({
    model: EMBED_MODEL,
    contents: texts,
    config: { outputDimensionality: EMBED_DIM },
  });
  const embeddings = res.embeddings ?? [];
  if (embeddings.length !== texts.length) {
    throw new Error(`嵌入数量不匹配: 期望 ${texts.length}, 实际 ${embeddings.length}`);
  }
  return embeddings.map((e) => {
    if (!e.values || e.values.length === 0) throw new Error('空嵌入向量');
    return e.values;
  });
}

async function main() {
  console.log('▶ 收集语料…');
  const units = await collectUnits();
  console.log(`共 ${units.length} 条待嵌入。\n`);

  let written = 0;
  for (let i = 0; i < units.length; i += EMBED_BATCH) {
    const chunk = units.slice(i, i + EMBED_BATCH);
    const vectors = await embedBatch(chunk.map((u) => u.text));

    // Firestore batch write (chunk is <= EMBED_BATCH <= WRITE_BATCH)
    const batch = db.batch();
    chunk.forEach((u, j) => {
      batch.set(db.collection('poem_lines').doc(u.id), {
        text: u.text,
        title: u.title,
        author: u.author,
        dynasty: u.dynasty,
        source: u.source,
        embedding: FieldValue.vector(vectors[j]),
      });
    });
    await batch.commit();

    written += chunk.length;
    console.log(`  嵌入并写入 ${written}/${units.length}…`);
  }

  console.log(`\n✅ 完成：${written} 条诗句已写入 Firestore poem_lines。`);
  process.exit(0);
}

main().catch((err) => {
  console.error('✗ 失败:', err);
  process.exit(1);
});
