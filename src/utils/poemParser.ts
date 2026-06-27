import type { Template } from '../types';

/**
 * Detects whether the input text appears to be modern prose
 * rather than classical poetry (triggers the AI converter offer).
 */
export function detectProse(text: string): boolean {
  if (!text.trim()) return false;
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  if (lines.length === 0) return false;

  for (const line of lines) {
    const chineseChars = line.replace(/[^\u4e00-\u9fa5]/g, '');
    if (chineseChars.length > 12) return true;
  }

  const lengths = lines
    .map(line => line.replace(/[^\u4e00-\u9fa5]/g, '').length)
    .filter(len => len > 0);

  if (lengths.length > 0) {
    const isStandard = lengths.every(len => len === 5 || len === 7);
    if (!isStandard) return true;
  }

  return false;
}

/**
 * Extracts the raw poem text from a Gemini-generated markdown response.
 * Looks for `### 格律诗作` section and pulls Chinese text lines.
 */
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
