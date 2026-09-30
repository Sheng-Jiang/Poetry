/**
 * 语料解析与向量相似度 —— battle-retrieve 本地检索的纯函数部分。
 *
 * 单独成文件是为了可测：解析契约一旦漂移，生成脚本不会报错，只会写出**字段错位**的索引
 * （例如标题里的 U+30FB「・」被误当分隔符，title/author 各错一半），而两边都非空，
 * 运行时的「字段非空」自检也拦不住。所以这里有专门的 testCorpusParse.ts。
 */

export interface Poem {
  /** 标题 */
  t: string;
  /** 作者 */
  a: string;
  /** 朝代 */
  d: string;
  /** 来源文件名 */
  s: string;
  /** 正文（不含标题行，保留内部换行） */
  x: string;
}

/**
 * `## 标题 · 作者（朝代）` —— 与 buildKbFiles.ts 之间的格式契约。
 * 分隔符是 U+00B7「·」；标题内部可能出现 U+30FB「・」（如「孤雁儿・御街行」），
 * 两者是不同码位，所以懒匹配能正确地在真正分隔符处切开。括号半角全角都认。
 */
const HEADING_RE = /^##\s*(.+?)\s*·\s*(.+?)(?:（|\()(.+?)(?:）|\))\s*$/;

export function parseCorpusMarkdown(md: string, source: string): Poem[] {
  const poems: Poem[] = [];
  let cur: Poem | null = null;
  const push = (): void => {
    if (cur && cur.x.trim()) poems.push(cur);
  };
  for (const raw of md.split('\n')) {
    const line = raw.trim();
    const m = line.match(HEADING_RE);
    if (m) {
      push();
      cur = { t: m[1], a: m[2], d: m[3], s: source, x: '' };
    } else if (cur && line && !line.startsWith('# ')) {
      cur.x += (cur.x ? '\n' : '') + line;
    }
  }
  push();
  return poems;
}

/** L2 归一化后，余弦相似度就退化成点积 —— 索引和查询向量都过这一道。 */
export function normalize(v: number[]): number[] {
  let s = 0;
  for (const x of v) s += x * x;
  const n = Math.sqrt(s) || 1;
  return v.map((x) => x / n);
}

export function cosine(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}
