// Ad-hoc pure-function tests for shareText.ts.
// Run with: npx tsx src/services/shareText.test.ts
// (Not wired into `npm run test`, which is reserved for the rhythm engine per CLAUDE.md.)
import { cropPrompt, wrapText } from './shareText';

function assertEqual<T>(actual: T, expected: T, label: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`FAIL ${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
  console.log(`PASS ${label}`);
}

assertEqual(cropPrompt('夜深了'), '夜深了', 'cropPrompt: short text unchanged');
assertEqual(
  cropPrompt('一二三四五六七八九十一二三四五六七八九十一二三四五'),
  '一二三四五六七八九十一二三四五六七八九十…',
  'cropPrompt: truncates after 20 chars and appends ellipsis'
);
assertEqual(cropPrompt('  带空格的开头和结尾  '), '带空格的开头和结尾', 'cropPrompt: trims whitespace');

class FakeCtx {
  font = '';
  measureText(text: string): { width: number } {
    // Fixed-width stub: every character is 10px wide, so wrapping behavior
    // is verified independently of real font metrics.
    return { width: Array.from(text).length * 10 };
  }
}

const fakeCtx = new FakeCtx() as unknown as CanvasRenderingContext2D;
assertEqual(wrapText(fakeCtx, '一二三四五', 100), ['一二三四五'], 'wrapText: fits on one line');
assertEqual(
  wrapText(fakeCtx, '一二三四五六七八九十', 50),
  ['一二三四五', '六七八九十'],
  'wrapText: wraps at width boundary'
);
assertEqual(wrapText(fakeCtx, '', 100), [], 'wrapText: empty text produces no lines');

console.log('All shareText tests passed.');
