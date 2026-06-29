import { GoogleGenAI } from '@google/genai';

// Server-side Gemini wrapper. The key is read from the GEMINI_KEY secret,
// which Cloud Functions injects into process.env when the function declares it.
const MODEL = 'gemini-2.5-flash';
const EMBED_MODEL = 'gemini-embedding-001';

// Firestore vector indexes cap at 2048 dims; 768 is the quality/size sweet spot.
// Keep this in sync with the `dimension` in firestore.indexes.json.
export const EMBED_DIM = 768;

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

// gemini-2.5-flash thinks by default, which adds ~10–30s of latency per call and
// delays the first streamed byte (so the Hosting 60s proxy cap can 502 us before
// any output flushes). 格律 accuracy is recovered by the agentic correction loop,
// so we disable thinking outright for a much faster, reliably-streaming response.
const NO_THINKING = { thinkingConfig: { thinkingBudget: 0 } } as const;

/** Single-shot completion (used for correction rounds and mood detection). */
export async function complete(prompt: string): Promise<string> {
  const res = await getAI().models.generateContent({
    model: MODEL,
    contents: prompt,
    config: NO_THINKING,
  });
  return res.text ?? '';
}

/** Streaming completion — yields incremental text chunks. */
export async function* stream(prompt: string): AsyncGenerator<string> {
  const responseStream = await getAI().models.generateContentStream({
    model: MODEL,
    contents: prompt,
    config: NO_THINKING,
  });
  for await (const chunk of responseStream) {
    if (chunk.text) yield chunk.text;
  }
}

/** Embeds a batch of texts; returns one EMBED_DIM-length vector per input. */
export async function embedBatch(texts: string[]): Promise<number[][]> {
  const res = await getAI().models.embedContent({
    model: EMBED_MODEL,
    contents: texts,
    config: { outputDimensionality: EMBED_DIM },
  });
  const embeddings = res.embeddings ?? [];
  if (embeddings.length !== texts.length) {
    throw new Error(`嵌入数量不匹配: 期望 ${texts.length}, 实际 ${embeddings.length}`);
  }
  return embeddings.map((e) => {
    if (!e.values || e.values.length === 0) throw new Error('空嵌入向量');
    return e.values;
  });
}

/** Embeds a single text into an EMBED_DIM-length vector (for RAG retrieval). */
export async function embed(text: string): Promise<number[]> {
  return (await embedBatch([text]))[0];
}
