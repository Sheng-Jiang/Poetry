import { PINGSHUI_DICT } from '../data/pingshui';

export interface CharDetails {
  char: string;
  isPunctuation: boolean;
  expected: '平' | '仄' | '通';
  actualTones: string[];      // e.g. ['上', '去']
  pingshuiTones: Array<'平' | '仄'>;  // mapped tones: ['仄']
  status: 'ok' | 'error' | 'warning' | 'saved';
  message: string;
}

export interface LineDetails {
  chars: CharDetails[];
  text: string;
  isRhymingLine: boolean;
}

export interface CheckResult {
  isValid: boolean;
  title: string;
  charCount: number;  // 5 or 7
  lineCount: number;  // 4 or 8
  patternType: number; // 1-4
  patternName: string;
  lines: LineDetails[];
  rhymeGroup: string; // e.g. 一先
  errors: string[];
}

// 4 standard tone patterns for 5-char lines (Jueju)
const BASE_PATTERNS: Record<number, { name: string; pattern: string[][] }> = {
  1: {
    name: '仄起首句不入韵',
    pattern: [
      ['仄', '仄', '平', '平', '仄'],
      ['平', '平', '仄', '仄', '平'],
      ['平', '平', '平', '仄', '仄'],
      ['仄', '仄', '仄', '平', '平']
    ]
  },
  2: {
    name: '仄起首句入韵',
    pattern: [
      ['仄', '仄', '仄', '平', '平'],
      ['平', '平', '仄', '仄', '平'],
      ['平', '平', '平', '仄', '仄'],
      ['仄', '仄', '仄', '平', '平']
    ]
  },
  3: {
    name: '平起首句不入韵',
    pattern: [
      ['平', '平', '平', '仄', '仄'],
      ['仄', '仄', '仄', '平', '平'],
      ['仄', '仄', '平', '平', '仄'],
      ['平', '平', '仄', '仄', '平']
    ]
  },
  4: {
    name: '平起首句入韵',
    pattern: [
      ['平', '平', '仄', '仄', '平'],
      ['仄', '仄', '仄', '平', '平'],
      ['仄', '仄', '平', '平', '仄'],
      ['平', '平', '仄', '仄', '平']
    ]
  }
};

/**
 * Generates the expected 2D tone matrix for a given poetry configuration.
 */
export function getExpectedTones(
  charCount: 5 | 7,
  lineCount: 4 | 8,
  type: number
): string[][] {
  const base = BASE_PATTERNS[type]?.pattern;
  if (!base) return [];

  const fullPattern: string[][] = [];
  for (let i = 0; i < lineCount; i++) {
    let line: string[];
    if (i < 4) {
      line = [...base[i]];
    } else {
      // For lines 5-8 in Lushi:
      // If首句入韵 (type 2 or 4), line 5 (index 4) is non-rhyming (type 1 or 3)
      const nonRhymeType = type === 2 ? 1 : type === 4 ? 3 : type;
      line = [...BASE_PATTERNS[nonRhymeType].pattern[i - 4]];
    }

    if (charCount === 7) {
      const firstChar = line[0];
      const prepend = firstChar === '仄' ? ['平', '平'] : ['仄', '仄'];
      line = [...prepend, ...line];
    }
    fullPattern.push(line);
  }
  return fullPattern;
}

/**
 * Normalizes input text into a clean 2D array of characters (excluding punctuation)
 * and keeps a parallel track of punctuation.
 */
export function parsePoemText(text: string): { lines: string[]; originalLines: string[] } {
  // Split by newlines, commas, periods, semicolons, question marks, and exclamation marks
  const rawLines = text.split(/[\n\r，。；：！？,.;:!?]+/);
  const lines: string[] = [];
  const originalLines: string[] = [];

  for (let rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Filter out everything except Chinese characters
    const cleanLine = trimmed.replace(/[^\u4e00-\u9fa5]/g, '');
    if (cleanLine.length > 0) {
      lines.push(cleanLine);
      originalLines.push(trimmed);
    }
  }

  return { lines, originalLines };
}

/**
 * Main function to analyze the poem.
 */
export function checkPoem(text: string): CheckResult {
  const { lines: cleanLines, originalLines } = parsePoemText(text);

  const errors: string[] = [];
  const lineCount = cleanLines.length;

  if (lineCount !== 4 && lineCount !== 8) {
    return createErrorResult("目前仅支持 4 句（绝句）或 8 句（律诗）的检测。当前行数：" + lineCount);
  }

  const charCount = cleanLines[0].length;
  if (charCount !== 5 && charCount !== 7) {
    return createErrorResult("目前仅支持五言或七言诗。第一句字数：" + charCount);
  }

  // Verify all lines have same length
  for (let i = 1; i < lineCount; i++) {
    if (cleanLines[i].length !== charCount) {
      return createErrorResult(`各句字数不一致。第 1 句为 ${charCount} 字，第 ${i + 1} 句为 ${cleanLines[i].length} 字。`);
    }
  }

  // Determine best matching pattern type (1-4) by looking at the first line
  // We check which pattern's first line has the highest matching score
  let bestType = 1;
  let highestScore = -1;

  for (let type = 1; type <= 4; type++) {
    const expected = getExpectedTones(charCount as 5 | 7, lineCount as 4 | 8, type);
    let score = 0;
    // Score based on second, fourth (and sixth if 7-char) characters of first line
    const checkIndices = charCount === 5 ? [1, 3] : [3, 5];
    for (const idx of checkIndices) {
      const char = cleanLines[0][idx];
      const entry = PINGSHUI_DICT[char];
      if (entry) {
        const hasMatchingTone = entry.some(e => e.t === expected[0][idx]);
        if (hasMatchingTone) score++;
      } else {
        // Fallback for unlisted chars
        score += 0.5;
      }
    }
    // Also score the end rhyme character
    const lastChar = cleanLines[0][charCount - 1];
    const lastEntry = PINGSHUI_DICT[lastChar];
    if (lastEntry) {
      const hasMatchingTone = lastEntry.some(e => e.t === expected[0][charCount - 1]);
      if (hasMatchingTone) score++;
    }

    if (score > highestScore) {
      highestScore = score;
      bestType = type;
    }
  }

  const expectedMatrix = getExpectedTones(charCount as 5 | 7, lineCount as 4 | 8, bestType);
  const patternInfo = BASE_PATTERNS[bestType];
  const title = `${charCount === 5 ? '五言' : '七言'}${lineCount === 4 ? '绝句' : '律诗'} (${patternInfo.name})`;

  // Determine Rhyme group
  // Rhyme lines: even lines (index 1, 3, 5, 7) and potentially line 1 (index 0) if type is 2 or 4
  const rhymingLineIndices: number[] = [1, 3];
  if (lineCount === 8) rhymingLineIndices.push(5, 7);
  if (bestType === 2 || bestType === 4) rhymingLineIndices.push(0);

  const rhymeCandidates: Set<string>[] = [];
  for (const idx of rhymingLineIndices) {
    const lastChar = cleanLines[idx][charCount - 1];
    const entries = PINGSHUI_DICT[lastChar] || [];
    const pingshuiRhymes = new Set(
      entries.filter(e => e.t === '平').map(e => e.r)
    );
    rhymeCandidates.push(pingshuiRhymes);
  }

  // Intersect candidate rhyme groups
  let commonRhymes = new Set<string>();
  if (rhymeCandidates.length > 0) {
    commonRhymes = new Set(rhymeCandidates[0]);
    for (let i = 1; i < rhymeCandidates.length; i++) {
      commonRhymes = new Set([...commonRhymes].filter(x => rhymeCandidates[i].has(x)));
    }
  }

  let determinedRhymeGroup = '未确定韵部';
  if (commonRhymes.size > 0) {
    determinedRhymeGroup = Array.from(commonRhymes)[0];
  } else {
    // If no exact common group, find the most frequent rhyme group among rhyming lines
    const counts: Record<string, number> = {};
    for (const set of rhymeCandidates) {
      for (const r of set) {
        counts[r] = (counts[r] || 0) + 1;
      }
    }
    let maxCount = 0;
    let fallbackRhyme = '';
    for (const [r, count] of Object.entries(counts)) {
      if (count > maxCount) {
        maxCount = count;
        fallbackRhyme = r;
      }
    }
    if (fallbackRhyme) {
      determinedRhymeGroup = fallbackRhyme;
      errors.push(`落韵警告：部分押韵句未归入同一韵部（推荐使用 ${fallbackRhyme} 韵）。`);
    } else {
      errors.push(`落韵错误：未能检测到平声押韵。近体诗通常要求押平水韵平声。`);
    }
  }

  // Build character-by-character analysis
  const linesDetails: LineDetails[] = [];

  for (let r = 0; r < lineCount; r++) {
    const textLine = cleanLines[r];
    const expectedLine = expectedMatrix[r];
    const isRhymingLine = rhymingLineIndices.includes(r);
    const charDetailsList: CharDetails[] = [];

    for (let c = 0; c < charCount; c++) {
      const char = textLine[c];
      const expectedTone = expectedLine[c] as '平' | '仄';
      const dictEntries = PINGSHUI_DICT[char] || [];

      const actualTones = Array.from(new Set(dictEntries.map(e => e.o)));
      const pingshuiTones = Array.from(new Set(dictEntries.map(e => e.t))) as Array<'平' | '仄'>;

      charDetailsList.push({
        char,
        isPunctuation: false,
        expected: expectedTone,
        actualTones,
        pingshuiTones,
        status: 'ok',
        message: ''
      });
    }

    linesDetails.push({
      chars: charDetailsList,
      text: originalLines[r],
      isRhymingLine
    });
  }

  // Perform Rhythm Analysis (including 孤平, 三平尾, 三仄尾, and 拗救)
  for (let r = 0; r < lineCount; r++) {
    const line = linesDetails[r];
    const chars = line.chars;
    const isRhymingLine = line.isRhymingLine;
    const coreOffset = charCount === 7 ? 2 : 0;

    // Helper to get tone of character at line position (0-based)
    const getTones = (idx: number): Array<'平' | '仄'> => {
      const c = chars[idx];
      if (c.pingshuiTones.length === 0) {
        return c.expected === '通' ? ['平', '仄'] : [c.expected as '平' | '仄'];
      }
      return c.pingshuiTones;
    };

    // Check last 3 characters for 三平尾 / 三仄尾
    const last3Tones = [getTones(charCount - 3), getTones(charCount - 2), getTones(charCount - 1)];
    const isThreeFlat = last3Tones.every(tones => !tones.includes('仄'));
    const isThreeOblique = last3Tones.every(tones => !tones.includes('平'));

    if (isThreeFlat && chars[charCount - 1].expected === '平') {
      for (let i = charCount - 3; i < charCount; i++) {
        chars[i].status = 'error';
        chars[i].message = '此处构成近体诗大忌“三平尾”（句尾连续三个平声）。';
      }
      errors.push(`第 ${r + 1} 句犯“三平尾”大忌。`);
    }

    if (isThreeOblique && chars[charCount - 1].expected === '仄') {
      for (let i = charCount - 3; i < charCount; i++) {
        chars[i].status = 'error';
        chars[i].message = '此处构成“三仄尾”（句尾连续三个仄声）。';
      }
      errors.push(`第 ${r + 1} 句犯“三仄尾”。`);
    }

    // Check 孤平 in 平平仄仄平 (or 7-char 仄仄平平仄仄平)
    const isFlatCorePattern = 
      chars[coreOffset + 1].expected === '平' && 
      chars[coreOffset + 2].expected === '仄' && 
      chars[coreOffset + 4].expected === '平'; // standard: 平平仄仄平

    if (isFlatCorePattern) {
      const idx0 = coreOffset + 0;
      const idx1 = coreOffset + 1;
      const idx2 = coreOffset + 2;

      const c0Tones = getTones(idx0);
      const c2Tones = getTones(idx2);

      // If index 0 of core is 仄
      if (c0Tones.length === 1 && c0Tones[0] === '仄') {
        // saved IF index 2 is 平
        if (c2Tones.includes('平')) {
          chars[idx0].status = 'saved';
          chars[idx0].message = '本句出拗，已通过第三字（五言第三字/七言第五字）改平声实现“孤平自救”。';
          chars[idx2].status = 'saved';
          chars[idx2].message = '此处用平声，救了本句首字的孤平（孤平自救）。';
        } else {
          chars[idx0].status = 'error';
          chars[idx0].message = '此处用仄声导致本句只剩下一个平声字（孤平），属于诗家大忌。应将第' + (idx2 + 1) + '字改为平声自救。';
          chars[idx1].status = 'error';
          chars[idx1].message = '本句因首字用仄且第三字未用平声自救，导致此字构成“孤平”大忌。';
          errors.push(`第 ${r + 1} 句犯“孤平”大忌。`);
        }
      }
    }

    // Check general tone alignment and 拗救
    for (let c = 0; c < charCount; c++) {
      const charCell = chars[c];
      if (charCell.status === 'error' || charCell.status === 'saved') continue;

      const expectedTone = charCell.expected;
      const cellTones = getTones(c);

      if (expectedTone === '通' || cellTones.includes(expectedTone as '平' | '仄')) {
        charCell.status = 'ok';
      } else {
        // Tone mismatch!
        const isFlexible = charCount === 5 
          ? (c === 0 || c === 2) 
          : (c === 0 || c === 2 || c === 4);

        if (isFlexible) {
          charCell.status = 'ok';
          charCell.message = '此位置平仄可通融（一三五不论）。';
        } else {
          // Check for "对句相救"
          // In 仄仄平平仄 style, if index 3 of core is 仄 (should be P)
          // saved if next line (which is the 对句) has index 2 of core as 平 (should be Z)
          const isL1CoreObliquePattern = 
            chars[coreOffset + 2].expected === '平' && 
            chars[coreOffset + 3].expected === '平' && 
            chars[coreOffset + 4].expected === '仄';

          let savedByCouplet = false;

          if (isL1CoreObliquePattern && c === coreOffset + 3) {
            const nextLineIdx = r + 1;
            if (nextLineIdx < lineCount && nextLineIdx % 2 === 1) {
              const nextLine = linesDetails[nextLineIdx];
              const nextChars = nextLine.chars;
              const nextC2Tones = nextChars[coreOffset + 2].pingshuiTones;
              if (nextC2Tones.includes('平')) {
                savedByCouplet = true;
                charCell.status = 'saved';
                charCell.message = '此句出拗（第四字用仄），已通过下一句（对句）第三字改用平声实现“对句相救”。';
                
                nextChars[coreOffset + 2].status = 'saved';
                nextChars[coreOffset + 2].message = '此处用平声，救了上一句（出句）第四字的出拗（对句相救）。';
              }
            }
          }

          if (!savedByCouplet) {
            charCell.status = 'error';
            charCell.message = `平仄不合律（应为${expectedTone}声，实为${cellTones.join('/')}）。`;
            errors.push(`第 ${r + 1} 句第 ${c + 1} 字平仄不符（实为${cellTones.join('/')}，应为${expectedTone}）。`);
          }
        }
      }
    }

    // Verify rhyming words
    if (isRhymingLine) {
      const lastChar = chars[charCount - 1];
      const entry = PINGSHUI_DICT[lastChar.char] || [];
      const belongsToRhyme = entry.some(e => e.t === '平' && e.r === determinedRhymeGroup);
      
      if (lastChar.pingshuiTones.length > 0 && !lastChar.pingshuiTones.includes('平')) {
        lastChar.status = 'error';
        lastChar.message = `押韵句尾字必须用平声，当前字属仄声。`;
        errors.push(`第 ${r + 1} 句尾字未押平声韵。`);
      } else if (!belongsToRhyme && entry.length > 0) {
        lastChar.status = 'error';
        lastChar.message = `未押平水韵【${determinedRhymeGroup}】部，当前字属【${entry.map(e => e.r).join('/')}】。`;
        errors.push(`第 ${r + 1} 句尾字 '${lastChar.char}' 落韵（不属于 ${determinedRhymeGroup} 韵部）。`);
      }
    }
  }

  // Check 粘对 (Stick & Match)
  for (let couplet = 0; couplet < lineCount / 2; couplet++) {
    const l1Idx = couplet * 2;
    const l2Idx = l1Idx + 1;
    const line1 = linesDetails[l1Idx];
    const line2 = linesDetails[l2Idx];
    
    const checkIdx = charCount === 5 ? 1 : 3;
    const t1s = line1.chars[checkIdx].pingshuiTones.length > 0 
      ? line1.chars[checkIdx].pingshuiTones 
      : [line1.chars[checkIdx].expected as '平' | '仄'];
    const t2s = line2.chars[checkIdx].pingshuiTones.length > 0 
      ? line2.chars[checkIdx].pingshuiTones 
      : [line2.chars[checkIdx].expected as '平' | '仄'];
    
    const canMatch = (t1s.includes('平') && t2s.includes('仄')) || (t1s.includes('仄') && t2s.includes('平'));
    
    if (!canMatch) {
      errors.push(`第 ${l1Idx + 1} 句与第 ${l2Idx + 1} 句“失对”（出联两句第 ${checkIdx + 1} 字平仄相同，应相反）。`);
      line2.chars[checkIdx].status = 'warning';
      line2.chars[checkIdx].message = `此处与上一句同位置字平仄相同，构成“失对”。`;
    }
  }

  for (let couplet = 0; couplet < (lineCount / 2) - 1; couplet++) {
    const l2Idx = couplet * 2 + 1;
    const l3Idx = l2Idx + 1;
    const line2 = linesDetails[l2Idx];
    const line3 = linesDetails[l3Idx];
    
    const checkIdx = charCount === 5 ? 1 : 3;
    const t2s = line2.chars[checkIdx].pingshuiTones.length > 0 
      ? line2.chars[checkIdx].pingshuiTones 
      : [line2.chars[checkIdx].expected as '平' | '仄'];
    const t3s = line3.chars[checkIdx].pingshuiTones.length > 0 
      ? line3.chars[checkIdx].pingshuiTones 
      : [line3.chars[checkIdx].expected as '平' | '仄'];
    
    const canStick = t2s.some(t => t3s.includes(t));
    
    if (!canStick) {
      errors.push(`第 ${l2Idx + 1} 句与第 ${l3Idx + 1} 句“失粘”（相邻联第 ${checkIdx + 1} 字平仄不同，应相同）。`);
      line3.chars[checkIdx].status = 'warning';
      line3.chars[checkIdx].message = `此处与上一联下句同位置字平仄不同，构成“失粘”。`;
    }
  }

  const isValid = errors.filter(e => 
    e.includes('错误') || 
    e.includes('大忌') || 
    e.includes('不符') || 
    e.includes('落韵') || 
    e.includes('失对') || 
    e.includes('失粘')
  ).length === 0;

  return {
    isValid,
    title,
    charCount,
    lineCount,
    patternType: bestType,
    patternName: patternInfo.name,
    lines: linesDetails,
    rhymeGroup: determinedRhymeGroup,
    errors
  };
}

function createErrorResult(message: string): CheckResult {
  return {
    isValid: false,
    title: '未识别版型',
    charCount: 0,
    lineCount: 0,
    patternType: 0,
    patternName: '未知',
    lines: [],
    rhymeGroup: '无',
    errors: [message]
  };
}
