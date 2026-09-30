import type { Template } from './types';

/**
 * Extracts the raw poem text from a Gemini-generated markdown response.
 * Looks for `### 格律诗作` section and pulls Chinese text lines.
 */

// 独立成行的书名号标题。模型常在校验用的 `### 格律诗作` 段落里先写一行标题，
// 它会被 parsePoemText 按标点当成额外一句 —— 绝句 4 句变 5 句，形状闸门随即误判
// （实测：147 条真实记录里 15 次形状失败，13 次的元凶就是这个标题）。
//
// 只剥《…》形式（可选 ** / __ 包裹）：**裸短行有意不剥** —— 5 字的裸首行是完全
// 合法的五言句，剥错会破坏正常的诗。锚定 ^，所以 `白居易《长恨歌》` 这类作者前缀
// 不会误匹配。
const TITLE_LINE_RE = /^(?:[*]{2}|__)? *《[^》]{1,24}》 *(?:[*]{2}|__)?$/;

// 标题与首句挤在同一行的形式：《秋思》枯藤老树昏鸦，
const TITLE_PREFIX_RE = /^(?:[*]{2}|__)? *《[^》]{1,24}》 *(?:[*]{2}|__)? */;

export function extractPoem(markdown: string): string {
  const lines = markdown.split('\n');
  const poemIndex = lines.findIndex(
    line =>
      line.includes('### 格律诗作') ||
      line.includes('### 格律诗词') ||
      line.includes('### 诗作')
  );
  if (poemIndex === -1) return '';

  const poemLines: string[] = [];
  for (let i = poemIndex + 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (line.startsWith('###')) break;
    if (/[\u4e00-\u9fa5]/.test(line)) {
      poemLines.push(line);
    }
  }

  // 剥掉开头的标题行 —— 它不是诗句。必须在这里剥：调用方（checkPoem 与
  // buildCorrectionPrompt）都直接吃这个返回值，剥晚了句数就会多一句。
  while (poemLines.length > 0 && TITLE_LINE_RE.test(poemLines[0])) {
    poemLines.shift();
  }
  // 标题与首句同行的情况；只处理第一行（粘在后面某句属未观察到的另一种情况）。
  if (poemLines.length > 0) {
    poemLines[0] = poemLines[0].replace(TITLE_PREFIX_RE, '').trim();
    if (!poemLines[0]) poemLines.shift();
  }
  return poemLines.join('\n');
}

/**
 * Pre-built example poems for the template selector.
 */
export const TEMPLATES: Template[] = [
  {
    name: '登鹳雀楼',
    desc: '五言绝句 (标准款)',
    content: '白日依山尽，黄河入海流。\n欲穷千里目，更上一层楼。'
  },
  {
    name: '出塞',
    desc: '七言绝句 (王昌龄)',
    content: '秦时明月汉时关，万里长征人未还。\n但使龙城飞将在，不教胡马度阴山。'
  },
  {
    name: '春夜喜雨',
    desc: '五言律诗 (杜甫)',
    content: '好雨知时节，当春乃发生。\n随风潜入夜，润物细无声。\n野径云俱黑，江船火独明。\n晓看红湿处，花重锦官城。'
  },
  {
    name: '登高',
    desc: '七言律诗 (杜甫)',
    content: '风急天高猿啸哀，渚清沙白鸟飞回。\n无边落木萧萧下，不尽长江滚滚来。\n万里悲秋常作客，百年多病独登台。\n艰难苦恨繁霜鬓，潦倒新停浊酒杯。'
  },
  {
    name: '出律示例',
    desc: '测试错误拦截',
    content: '大漠孤烟直，长河落日圆。\n今天中午吃什么，明天早上喝稀饭。'
  }
];
