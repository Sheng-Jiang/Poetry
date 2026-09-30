/**
 * corpusParse 的解析契约测试。
 *
 * 为什么要单独测：`## 标题 · 作者（朝代）` 是 buildKbFiles.ts（写入）与
 * buildVectorIndex.ts（读取）之间的格式契约，两边都不会因为契约漂移而报错 ——
 * 读错只会写出**字段错位**的索引（如标题里的「・」被误当分隔符，title/author
 * 各错一半），两边都非空，运行时的非空自检也拦不住。
 *
 * 运行：npm run test
 */

import { parseCorpusMarkdown } from './corpusParse.js';

let failed = 0;

function eq(actual: unknown, expected: unknown, label: string): void {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) {
    console.log(`  ✓ ${label}`);
  } else {
    failed++;
    console.error(`  ✗ ${label}\n      期望 ${b}\n      实际 ${a}`);
  }
}

// 1. 常规 chunk：切出三段，正文不含标题行，内部换行保留
const normal = parseCorpusMarkdown(
  '# 唐诗三百首\n\n## 静夜思 · 李白（唐）\n\n床前明月光，\n疑是地上霜。\n\n## 春晓 · 孟浩然（唐）\n\n春眠不觉晓。\n',
  '唐诗三百首.md'
);
eq(normal.length, 2, '常规：切出 2 首');
eq([normal[0].t, normal[0].a, normal[0].d], ['静夜思', '李白', '唐'], '常规：标题/作者/朝代');
eq(normal[0].x, '床前明月光，\n疑是地上霜。', '常规：正文去掉标题行且保留内部换行');
eq(normal[0].s, '唐诗三百首.md', '常规：来源文件名透传');
eq(normal[1].t, '春晓', '常规：第二首不受第一首影响');

// 2. 半角括号的朝代
const halfWidth = parseCorpusMarkdown('## 念奴娇 · 苏轼(宋)\n\n大江东去。\n', 'x.md');
eq([halfWidth[0].t, halfWidth[0].a, halfWidth[0].d], ['念奴娇', '苏轼', '宋'], '半角括号：苏轼(宋)');

// 3. 标题内部的 U+30FB「・」不得被当作分隔符（分隔符是 U+00B7「·」）
const middleDot = parseCorpusMarkdown('## 孤雁儿・御街行 · 李清照（宋）\n\n藤床纸帐朝眠起。\n', 'x.md');
eq(middleDot[0].t, '孤雁儿・御街行', 'U+30FB：标题完整保留，未在「・」处切开');
eq(middleDot[0].a, '李清照', 'U+30FB：作者正确');

// 4. 首个标题之前的内容（文件标题、空行）被丢弃，不产生残诗
eq(parseCorpusMarkdown('# 全宋词\n\n## 江城子 · 苏轼（宋）\n\n十年生死两茫茫。\n', 'x.md').length, 1,
  '文件标题：不产生额外的残诗');

// 5. 畸形输入不得抛异常（整条链路是 fail-open 的）
for (const bad of ['', '\n\n', '## 没有作者\n', '## · （）\n', '## 标题 · 作者（\n']) {
  try {
    parseCorpusMarkdown(bad, 'x.md');
  } catch (err) {
    failed++;
    console.error(`  ✗ 畸形输入不应抛异常：${JSON.stringify(bad)} → ${String(err)}`);
  }
}
console.log('  ✓ 畸形输入不抛异常');

// 6. 无正文的标题不成诗（否则索引里会混进空条目，向量恒为噪声）
eq(parseCorpusMarkdown('## 空壳 · 李白（唐）\n', 'x.md').length, 0, '空正文：不成诗');

if (failed) {
  console.error(`\ntestCorpusParse 失败 ${failed} 项`);
  process.exit(1);
}
console.log('\n✓ testCorpusParse 全部通过');
