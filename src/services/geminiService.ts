import { GoogleGenAI } from '@google/genai';
import type { PoemForm } from '../types';
import { FORM_LABELS } from '../types';

let aiInstance: GoogleGenAI | null = null;
let cachedApiKey = '';

function getAI(apiKey: string): GoogleGenAI {
  if (!aiInstance || cachedApiKey !== apiKey) {
    aiInstance = new GoogleGenAI({ apiKey });
    cachedApiKey = apiKey;
  }
  return aiInstance;
}

/**
 * Detects the mood/sentiment from user-inputted text.
 * Returns a concise Chinese phrase (≤15 chars).
 */
export async function detectMood(
  apiKey: string,
  text: string
): Promise<string> {
  const ai = getAI(apiKey);

  const prompt = `请分析以下这段话表达了什么样的意境、情感或画面。请用非常精炼的中文短句（不超过 15 个字）概括，不要有任何其他解释或前缀。例如："雨夜的思乡之愁"、"对大自然美景的赞美"、"惆怅的离别之情"。
输入文本：
"${text}"`;

  const response = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: prompt,
  });

  return response.text?.trim().replace(/^["'【「]|["'】」]$/g, '') ?? '';
}

/**
 * Builds the initial poem generation prompt.
 */
export function buildGeneratePrompt(text: string, form: PoemForm): string {
  return `请根据用户输入文本所表达的意境、情感、画面与心境，为其创作一首严格符合古典格律的传统近体诗。

【输入文本】：
"${text}"

【创作要求】：
- 目标诗体：${FORM_LABELS[form] || form}
- 必须严格遵循《平水韵》（平声韵）。
- 绝句在第2、4句尾押韵，律诗在第2、4、6、8句尾押韵。
- 必须符合平仄规律，遵循"二四六分明，一三五不论"，绝对避免孤平、三平调。
- 如果是律诗，颔联（第3-4句）与颈联（第5-6句）必须严密对仗。

请以 Markdown 格式输出以下结构：

### 意境与情感分析
[分析你捕获到的用户文本意境与情感]

### 格律诗作
[生成的古典诗，每联一行，标点正确。例如：
白日依山尽，黄河入海流。
欲穷千里目，更上一层楼。]

### 现代汉语译文
[诗句的现代白话译文]

### 格律与韵部解析
[说明这首诗所用的《平水韵》韵部、平仄款式以及具体的平仄设计说明]`;
}

/**
 * Builds a correction prompt that feeds checkPoem errors back to Gemini.
 */
export function buildCorrectionPrompt(
  originalPoem: string,
  errors: string[],
  form: PoemForm,
  round: number
): string {
  const errorList = errors.map((e, i) => `${i + 1}. ${e}`).join('\n');

  return `你之前生成了以下格律诗，但经过我的平水韵规则引擎检测后发现以下声律错误。请修正这些错误，同时尽量保留原诗的意境和措辞。

【当前诗作（第 ${round} 轮）】：
${originalPoem}

【检测到的声律错误】：
${errorList}

【修正要求】：
- 目标诗体：${FORM_LABELS[form] || form}
- 只修改必要的字词来修正上述声律错误
- 必须严格遵循《平水韵》，押韵句尾字必须押平声韵且属于同一韵部
- 遵循"二四六分明"，避免孤平、三平尾
- 保持诗意连贯与意境优美

请以 Markdown 格式输出以下结构：

### 格律诗作
[修正后的古典诗，每联一行，标点正确]

### 修正说明
[逐条说明你对每个错误做了什么修改]`;
}

/**
 * Generates content with streaming. Returns the accumulated text.
 */
export async function generateStream(
  apiKey: string,
  prompt: string,
  onChunk: (accumulated: string) => void
): Promise<string> {
  const ai = getAI(apiKey);

  const responseStream = await ai.models.generateContentStream({
    model: 'gemini-2.5-flash',
    contents: prompt,
  });

  let accumulated = '';
  for await (const chunk of responseStream) {
    if (chunk.text) {
      accumulated += chunk.text;
      onChunk(accumulated);
    }
  }

  return accumulated;
}

/**
 * Generates content without streaming (for correction rounds).
 */
export async function generateContent(
  apiKey: string,
  prompt: string
): Promise<string> {
  const ai = getAI(apiKey);

  const response = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: prompt,
  });

  return response.text ?? '';
}
