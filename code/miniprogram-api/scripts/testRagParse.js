// 知识库 chunk 解析契约测试。
//
// 被测对象是 battle-retrieve —— 2026-08-10 混元 Web flavor 退役、rag-retrieve 一并删除后，
// 它成了知识库唯一的读取方，服务的是**已发布的线上小程序**。
// 这个契约的两端是：语料生成脚本 buildKbFiles.ts 写出的 `## 标题 · 作者（朝代）` 标题行，
// 与这里的解析。改任何一端都必须同步改另一端，否则召回会静默退化为无参照生成（fail-open）。

const { _parseDoc } = require('../functions/battle-retrieve/index.js');

function assertEq(actual, expected, label) {
  if (actual !== expected) throw new Error(`${label}: 期望 ${JSON.stringify(expected)}，得到 ${JSON.stringify(actual)}`);
}

const doc = (text, fileTitle, score) => ({
  data: { text },
  documentSet: { fileTitle },
  score,
});

// 1. 正常 chunk：标题行拆出 title/author/dynasty，正文去掉标题行
const r1 = _parseDoc(doc(
  '## 静夜思 · 李白（唐）\n\n床前明月光，疑是地上霜。\n举头望明月，低头思故乡。',
  '唐诗三百首.md',
  0.8,
));
assertEq(r1.title, '静夜思', 'title');
assertEq(r1.author, '李白', 'author');
assertEq(r1.dynasty, '唐', 'dynasty');
assertEq(r1.source, '唐诗三百首.md', 'source 取 documentSet.fileTitle');
// 注意：与已删除的 rag-retrieve 不同，这里**保留正文内部换行**，只做首尾 trim
assertEq(r1.text, '床前明月光，疑是地上霜。\n举头望明月，低头思故乡。', 'text 保留内部换行');
assertEq(Math.round(r1.distance * 100) / 100, 0.2, 'distance = 1 - score');

// 2. 半角括号也要认（语料里两种括号都出现过）
const r2 = _parseDoc(doc('## 江城子 · 苏轼(宋)\n\n十年生死两茫茫。', '全宋词.md', 0.5));
assertEq(r2.title, '江城子', '半角括号 title');
assertEq(r2.author, '苏轼', '半角括号 author');
assertEq(r2.dynasty, '宋', '半角括号 dynasty');

// 3. 标题里含 U+30FB「・」不能被误当成分隔符 U+00B7「·」
const r3 = _parseDoc(doc('## 孤雁儿・御街行 · 李清照（宋）\n\n藤床纸帐朝眠起。', '全宋词.md', 0.6));
assertEq(r3.title, '孤雁儿・御街行', '标题内的 U+30FB 不参与切分');
assertEq(r3.author, '李清照', 'U+30FB 场景下 author 仍正确');

// 4. 无标题行的裸文本：title 空（调用方会据此过滤掉）
const r4 = _parseDoc(doc('无标题行的裸文本。', '唐诗三百首.md', 0.4));
assertEq(r4.title, '', '无标题行时 title 为空');
assertEq(r4.text, '无标题行的裸文本。', '无标题行时整段为 text');

// 5. 空/畸形输入不能抛异常 —— 整条链路是 fail-open 的，这里炸了会拖垮整次检索
const r5 = _parseDoc(doc('', '', undefined));
assertEq(r5.text, '', '空 chunk 不炸');
assertEq(r5.title, '', '空 chunk title 为空');
assertEq(r5.distance, undefined, 'score 缺失时 distance 为 undefined');

const r6 = _parseDoc({});
assertEq(r6.text, '', '整个 doc 为空对象也不炸');
assertEq(r6.source, '', 'documentSet 缺失时 source 为空串');

console.log('✓ testRagParse 全部通过');
