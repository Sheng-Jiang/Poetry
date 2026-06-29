import { GoogleGenAI } from '@google/genai';

// Server-side Gemini wrapper. The key is read from the GEMINI_KEY secret,
// which Cloud Functions injects into process.env when the function declares it.
const MODEL = 'gemini-2.5-flash';

let ai: GoogleGenAI | null = null;

function getAI(): GoogleGenAI {
  if (!ai) {
    const apiKey = process.env.GEMINI_KEY;
    if (!apiKey) {
      throw new Error('GEMINI_KEY 未配置（请先执行 firebase functions:secrets:set GEMINI_KEY）');
    }
    ai = new GoogleGenAI({ apiKey });
  }
  return ai;
}

/** Single-shot completion (used for correction rounds and mood detection). */
export async function complete(prompt: string): Promise<string> {
  const res = await getAI().models.generateContent({
    model: MODEL,
    contents: prompt,
  });
  return res.text ?? '';
}

/** Streaming completion — yields incremental text chunks. */
export async function* stream(prompt: string): AsyncGenerator<string> {
  const responseStream = await getAI().models.generateContentStream({
    model: MODEL,
    contents: prompt,
  });
  for await (const chunk of responseStream) {
    if (chunk.text) yield chunk.text;
  }
}
