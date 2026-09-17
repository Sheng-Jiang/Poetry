/**
 * 语料处理 TypeScript 基准快照生成器。
 *
 * 读取 test/fixtures/sample_poems_fixture.json，
 * 执行 buildKbFiles.ts / ingest.ts 的正本逻辑，
 * 输出 test/fixtures/expected_corpus_snapshot.json 供 Python 单测进行 100% 对齐校验。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import * as OpenCC from 'opencc-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SUPPORTED_FORM_CHARS = new Set([20, 28, 40, 56]);
const POET_TARGET = 2; // 测试夹具中使用的配平上限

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

interface SourceConfig {
  name: string;
  dynasty: string;
  poems: PoemEntry[];
}

interface ExtraSourceConfig {
  name: string;
  dynasty: string;
  authors: string[];
  poems: PoemEntry[];
}

const toSimplified = OpenCC.Converter({ from: 't', to: 'cn' });

function bodyKey(body: string): string {
  return body.replace(/\s+/g, '');
}

function countHanzi(text: string): number {
  return (text.match(/[\u4e00-\u9fff]/g) || []).length;
}

function isSupportedForm(body: string): boolean {
  return SUPPORTED_FORM_CHARS.has(countHanzi(body));
}

function pick<T>(items: T[], k: number): T[] {
  if (items.length <= k) return items;
  const out: T[] = [];
  for (let i = 0; i < k; i++) {
    out.push(items[Math.floor((i * items.length) / k)]);
  }
  return out;
}

function toBody(poem: PoemEntry): string {
  return (poem.paragraphs ?? [])
    .map((p) => toSimplified(p).trim())
    .filter((p) => p.length >= 4)
    .join('\n');
}

function makeId(sourceName: string, text: string): string {
  return createHash('sha1').update(`${sourceName}|${text}`).digest('hex');
}

export function processFixture(fixtureData: {
  SOURCES: SourceConfig[];
  EXTRA_SOURCES: ExtraSourceConfig[];
}): {
  units: Unit[];
  authorCounts: Record<string, number>;
  dedupCount: number;
} {
  const seen = new Set<string>();
  const already = new Map<string, number>();
  const allUnits: Unit[] = [];
  let totalDuplicates = 0;

  for (const src of fixtureData.SOURCES) {
    for (const poem of src.poems) {
      const title = toSimplified(poem.title || poem.rhythmic || '').trim();
      const author = toSimplified(poem.author || '').trim();
      const body = toBody(poem);
      if (!body) continue;

      const key = bodyKey(body);
      if (seen.has(key)) {
        totalDuplicates++;
        continue;
      }
      seen.add(key);
      already.set(author, (already.get(author) ?? 0) + 1);

      for (const para of body.split('\n')) {
        const text = para.trim();
        if (text.length < 4) continue;
        allUnits.push({
          id: makeId(src.name, text),
          text,
          title,
          author,
          dynasty: src.dynasty,
          source: src.name,
        });
      }
    }
  }

  for (const src of fixtureData.EXTRA_SOURCES) {
    const pool = new Map<string, Array<{ body: string; title: string; author: string; dynasty: string; source: string }>>(
      src.authors.map((a) => [a, []])
    );

    for (const poem of src.poems) {
      const author = toSimplified(poem.author || '').trim();
      const bucket = pool.get(author);
      if (!bucket) continue;

      const body = toBody(poem);
      if (!body) continue;

      const key = bodyKey(body);
      if (seen.has(key)) {
        totalDuplicates++;
        continue;
      }
      seen.add(key);

      const title = toSimplified(poem.title || poem.rhythmic || '').trim();
      bucket.push({
        body,
        title,
        author,
        dynasty: src.dynasty,
        source: src.name,
      });
    }

    for (const author of src.authors) {
      const candidates = pool.get(author) ?? [];
      const have = already.get(author) ?? 0;
      const need = Math.max(0, POET_TARGET - have);

      candidates.sort((a, b) => (a.body < b.body ? -1 : a.body > b.body ? 1 : 0));
      const preferred = candidates.filter((c) => isSupportedForm(c.body));
      const rest = candidates.filter((c) => !isSupportedForm(c.body));
      const chosen = pick(preferred, need);
      if (chosen.length < need) {
        chosen.push(...pick(rest, need - chosen.length));
      }

      for (const c of chosen) {
        for (const para of c.body.split('\n')) {
          const text = para.trim();
          if (text.length < 4) continue;
          allUnits.push({
            id: makeId(c.source, text),
            text,
            title: c.title,
            author: c.author,
            dynasty: c.dynasty,
            source: c.source,
          });
        }
      }
    }
  }

  const byId = new Map<string, Unit>();
  for (const u of allUnits) {
    byId.set(u.id, u);
  }
  const units = Array.from(byId.values());

  const authorCounts: Record<string, number> = {};
  for (const u of units) {
    authorCounts[u.author] = (authorCounts[u.author] || 0) + 1;
  }

  return { units, authorCounts, dedupCount: totalDuplicates };
}

function main() {
  const fixturePath = path.join(__dirname, 'fixtures', 'sample_poems_fixture.json');
  const raw = fs.readFileSync(fixturePath, 'utf-8');
  const fixtureData = JSON.parse(raw);

  const snapshot = processFixture(fixtureData);

  const outputPath = path.join(__dirname, 'fixtures', 'expected_corpus_snapshot.json');
  fs.writeFileSync(outputPath, JSON.stringify(snapshot, null, 2), 'utf-8');
  console.log(`[OK] TypeScript 基准快照已生成: ${outputPath}`);
  console.log(`  生成切片数: ${snapshot.units.length}, 重复过滤: ${snapshot.dedupCount}`);
  console.log(`  作者切片分布:`, snapshot.authorCounts);
}

main();
