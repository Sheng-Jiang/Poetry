const { _parseChunk } = require('../functions/rag-retrieve/index.js');

function assertEq(actual, expected, label) {
  if (actual !== expected) throw new Error(`${label}: 期望 ${expected}，得到 ${actual}`);
}

const r1 = _parseChunk('## 静夜思 · 李白（唐）\n\n床前明月光，疑是地上霜。\n举头望明月，低头思故乡。', '唐诗三百首');
assertEq(r1.title, '静夜思', 'title');
assertEq(r1.author, '李白', 'author');
assertEq(r1.dynasty, '唐', 'dynasty');
assertEq(r1.source, '唐诗三百首', 'source');
assertEq(r1.text, '床前明月光，疑是地上霜。举头望明月，低头思故乡。', 'text 合并去空白');

const r2 = _parseChunk('无标题行的裸文本。', '宋词三百首');
assertEq(r2.title, '', '无标题行时 title 空');
assertEq(r2.text, '无标题行的裸文本。', '无标题行时整段为 text');

const r3 = _parseChunk('', '唐诗三百首');
assertEq(r3.text, '', '空 chunk 不炸');

console.log('✓ testRagParse 全部通过');
