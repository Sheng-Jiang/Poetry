import { createHash } from 'node:crypto';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import * as OpenCC from 'opencc-js';
import { embedBatch } from './gemini.js';

// Runs the corpus embedding job *inside the cloud function* (where Gemini is
// reachable), so it no longer depends on the operator's local network.
// Idempotent and resumable: doc IDs are content hashes and already-embedded
// lines are skipped, so re-running continues where a timed-out run left off.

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

export interface IngestSummary {
  total: number;
  written: number;
  skipped: number;
  sources: string[];
}

export async function ingestCorpus(
  db: Firestore,
  log: (msg: string) => void = () => {}
): Promise<IngestSummary> {
  const toSimplified = OpenCC.Converter({ from: 't', to: 'cn' });

  const byId = new Map<string, Unit>();
  for (const src of SOURCES) {
    const res = await fetch(src.url);
    if (!res.ok) throw new Error(`下载失败 ${src.name}: HTTP ${res.status}`);
    const poems = (await res.json()) as PoemEntry[];
    for (const poem of poems) {
      const title = toSimplified(poem.title || poem.rhythmic || '');
      const author = toSimplified(poem.author || '');
      for (const para of poem.paragraphs ?? []) {
        const text = toSimplified(para).trim();
        if (text.length < 4) continue;
        const id = createHash('sha1').update(`${src.name}|${text}`).digest('hex');
        byId.set(id, { id, text, title, author, dynasty: src.dynasty, source: src.name });
      }
    }
    log(`· ${src.name}: ${poems.length} 首`);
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
        const id = createHash('sha1').update(`全宋词|${text}`).digest('hex');
        byId.set(id, { id, text, title, author, dynasty: '宋', source: '全宋词' });
        count++;
      }
    }
    log(`· 全宋词 shard ${idx}: ${poems.length} 首中匹配 ${count} 句`);
  }

  const units = [...byId.values()];
  let written = 0;
  let skipped = 0;

  for (let i = 0; i < units.length; i += EMBED_BATCH) {
    const chunk = units.slice(i, i + EMBED_BATCH);
    const refs = chunk.map((u) => db.collection('poem_lines').doc(u.id));
    const existing = await db.getAll(...refs);
    const missing = chunk.filter((_, j) => !existing[j].exists);
    skipped += chunk.length - missing.length;

    if (missing.length > 0) {
      const vectors = await embedBatch(missing.map((u) => u.text));
      const batch = db.batch();
      missing.forEach((u, j) => {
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
      written += missing.length;
    }
    log(`  进度 ${Math.min(i + EMBED_BATCH, units.length)}/${units.length}（新增 ${written}，跳过 ${skipped}）`);
  }

  return { total: units.length, written, skipped, sources: [...SOURCES.map((s) => s.name), '全宋词'] };
}
