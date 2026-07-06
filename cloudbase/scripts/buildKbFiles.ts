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

const OUT_DIR = new URL('../kb/', import.meta.url);

async function main(): Promise<void> {
  const toSimplified = OpenCC.Converter({ from: 't', to: 'cn' });
  await mkdir(OUT_DIR, { recursive: true });
  for (const src of SOURCES) {
    const res = await fetch(src.url);
    if (!res.ok) throw new Error(`下载失败 ${src.name}: HTTP ${res.status}`);
    const poems = (await res.json()) as PoemEntry[];
    const sections: string[] = [];
    for (const poem of poems) {
      const title = toSimplified(poem.title || poem.rhythmic || '无题').trim();
      const author = toSimplified(poem.author || '佚名').trim();
      const body = (poem.paragraphs ?? [])
        .map((p) => toSimplified(p).trim())
        .filter((p) => p.length >= 4)
        .join('\n');
      if (!body) continue;
      sections.push(`## ${title} · ${author}（${src.dynasty}）\n\n${body}\n`);
    }
    await writeFile(new URL(`${src.name}.md`, OUT_DIR), `# ${src.name}\n\n${sections.join('\n')}`);
    console.log(`${src.name}: ${sections.length} 首 → cloudbase/kb/${src.name}.md`);
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
