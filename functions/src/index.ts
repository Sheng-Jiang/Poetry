import { onRequest, type Request } from 'firebase-functions/v2/https';
import { setGlobalOptions } from 'firebase-functions/v2';
import { defineSecret } from 'firebase-functions/params';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import type { Response } from 'express';
import { complete as geminiComplete, stream as geminiStream, embed } from './gemini.js';
import { complete as hunyuanComplete, stream as hunyuanStream } from './hunyuan.js';

const GEMINI_KEY = defineSecret('GEMINI_KEY');
const HUNYUAN_KEY = defineSecret('HUNYUAN_KEY');
const INGEST_TOKEN = defineSecret('INGEST_TOKEN');

// Each generation issues up to ~4 Gemini/Hunyuan calls (1 generate + up to 2 corrections
// + 1 mood). 150 calls/day ≈ ~30 generations per client — tune as traffic grows.
const DAILY_CALL_LIMIT = 150;

// Cap request bodies so a single client can't push huge payloads to /log.
const MAX_BODY_BYTES = 64 * 1024;

setGlobalOptions({ region: 'asia-east1', maxInstances: 10 });

initializeApp();
const db = getFirestore();

function clientIdOf(req: Request): string {
  const header = req.get('x-client-id');
  if (header && header.length <= 128) return header;
  return req.ip || 'anon';
}

/**
 * Per-client, per-day Gemini/Hunyuan call budget enforced via a Firestore transaction.
 * Returns true if the call is allowed (and increments the counter).
 */
async function allowCall(clientId: string): Promise<boolean> {
  const day = new Date().toISOString().slice(0, 10); // YYYY-MM-DD (UTC)
  const ref = db.collection('rate_limits').doc(`${clientId}_${day}`);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const count = (snap.exists ? (snap.data()?.count as number) : 0) ?? 0;
    if (count >= DAILY_CALL_LIMIT) return false;
    tx.set(
      ref,
      { count: count + 1, day, updatedAt: FieldValue.serverTimestamp() },
      { merge: true }
    );
    return true;
  });
}

function tooBig(req: Request): boolean {
  const len = Number(req.get('content-length') || 0);
  return len > MAX_BODY_BYTES;
}

function getPrompt(req: Request): string | null {
  const prompt = (req.body as { prompt?: unknown })?.prompt;
  return typeof prompt === 'string' && prompt.trim() ? prompt : null;
}

/** SSE streaming endpoint: POST /api/generate { prompt, provider? } */
async function handleGenerate(req: Request, res: Response): Promise<void> {
  const prompt = getPrompt(req);
  if (!prompt) {
    res.status(400).json({ error: '缺少 prompt' });
    return;
  }
  const provider = (req.body as { provider?: unknown })?.provider;
  if (!(await allowCall(clientIdOf(req)))) {
    res.status(429).json({ error: '今日生成次数已达上限，请明日再来。' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  try {
    const streamGenerator = provider === 'hunyuan' ? hunyuanStream(prompt) : geminiStream(prompt);
    for await (const text of streamGenerator) {
      res.write(`data: ${JSON.stringify({ text })}\n\n`);
    }
    res.write('data: [DONE]\n\n');
  } catch (err) {
    const message = err instanceof Error ? err.message : '生成失败';
    res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
  } finally {
    res.end();
  }
}

/** Non-streaming endpoint: POST /api/complete { prompt, provider? } (corrections + mood). */
async function handleComplete(req: Request, res: Response): Promise<void> {
  const prompt = getPrompt(req);
  if (!prompt) {
    res.status(400).json({ error: '缺少 prompt' });
    return;
  }
  const provider = (req.body as { provider?: unknown })?.provider;
  if (!(await allowCall(clientIdOf(req)))) {
    res.status(429).json({ error: '今日生成次数已达上限，请明日再来。' });
    return;
  }
  try {
    const text = provider === 'hunyuan' ? await hunyuanComplete(prompt) : await geminiComplete(prompt);
    res.json({ text });
  } catch (err) {
    const message = err instanceof Error ? err.message : '生成失败';
    res.status(502).json({ error: message });
  }
}

/** RAG retrieval: POST /api/retrieve { text, author?, topK? } → nearest classical lines. */
async function handleRetrieve(req: Request, res: Response): Promise<void> {
  const text = (req.body as { text?: unknown })?.text;
  if (typeof text !== 'string' || !text.trim()) {
    res.status(400).json({ error: '缺少 text' });
    return;
  }
  const author = (req.body as { author?: unknown })?.author;
  const topKRaw = Number((req.body as { topK?: unknown })?.topK);
  const topK = Number.isFinite(topKRaw) ? Math.min(Math.max(1, topKRaw), 10) : 5;

  if (!(await allowCall(clientIdOf(req)))) {
    res.status(429).json({ error: '今日次数已达上限，请明日再来。' });
    return;
  }

  try {
    const vector = await embed(text.slice(0, 2000));
    
    let baseQuery: any = db.collection('poem_lines');
    if (typeof author === 'string' && author.trim()) {
      baseQuery = baseQuery.where('author', '==', author.trim());
    }

    const snap = await baseQuery
      .findNearest({
        vectorField: 'embedding',
        queryVector: vector,
        limit: topK,
        distanceMeasure: 'COSINE',
        distanceResultField: 'vector_distance',
      })
      .get();

    const results = snap.docs.map((d: any) => ({
      text: d.get('text'),
      title: d.get('title'),
      author: d.get('author'),
      dynasty: d.get('dynasty'),
      source: d.get('source'),
      distance: d.get('vector_distance'),
    }));
    res.json({ results });
  } catch (err) {
    const message = err instanceof Error ? err.message : '检索失败';
    res.status(502).json({ error: message });
  }
}

/**
 * Admin corpus ingestion: POST /api/ingest with header X-Ingest-Token.
 * Runs the embedding job server-side (Gemini is reachable here). Long-running —
 * call the function's DIRECT Cloud Run URL, not the Hosting domain (which caps
 * proxied requests at 60s). See DEPLOY.md §7.
 */
async function handleIngest(req: Request, res: Response): Promise<void> {
  const expected = process.env.INGEST_TOKEN?.trim();
  const headerVal = req.get('x-ingest-token')?.trim();
  if (!expected || headerVal !== expected) {
    res.status(403).json({ error: 'forbidden' });
    return;
  }
  try {
    const { ingestCorpus } = await import('./ingest.js');
    const summary = await ingestCorpus(db, (m) => console.log(m));
    res.json({ ok: true, ...summary });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'ingest failed';
    console.error('ingest failed:', err);
    res.status(500).json({ error: message });
  }
}

/** HITL log endpoint: POST /api/log { ...generation record }. Best-effort. */
async function handleLog(req: Request, res: Response): Promise<void> {
  const b = (req.body ?? {}) as Record<string, unknown>;
  try {
    await db.collection('poems').add({
      clientId: clientIdOf(req),
      provider: typeof b.provider === 'string' ? b.provider.slice(0, 64) : 'gemini',
      model: typeof b.model === 'string' ? b.model.slice(0, 64) : '',
      inputText: typeof b.inputText === 'string' ? b.inputText.slice(0, 4000) : '',
      form: typeof b.form === 'string' ? b.form : '',
      finalPoem: typeof b.finalPoem === 'string' ? b.finalPoem.slice(0, 2000) : '',
      fullMarkdown:
        typeof b.fullMarkdown === 'string' ? b.fullMarkdown.slice(0, 16000) : '',
      iterations: Array.isArray(b.iterations) ? b.iterations.slice(0, 10) : [],
      totalRounds: typeof b.totalRounds === 'number' ? b.totalRounds : 0,
      isFullyValid: b.isFullyValid === true,
      poet: typeof b.poet === 'string' ? b.poet.slice(0, 64) : '',
      createdAt: FieldValue.serverTimestamp(),
    });
    res.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'log failed';
    res.status(500).json({ error: message });
  }
}

/**
 * Single 2nd-gen function, fronted by a Firebase Hosting rewrite (/api/** → api),
 * so the SPA calls it same-origin (no CORS). Routes on the last path segment.
 */
export const api = onRequest(
  { secrets: [GEMINI_KEY, HUNYUAN_KEY, INGEST_TOKEN], timeoutSeconds: 540, memory: '512MiB' },
  async (req, res) => {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method Not Allowed' });
    return;
  }
  if (tooBig(req)) {
    res.status(413).json({ error: '请求体过大' });
    return;
  }

  const route = req.path.split('/').filter(Boolean).pop();
  switch (route) {
    case 'generate':
      await handleGenerate(req, res);
      return;
    case 'complete':
    case 'mood':
      await handleComplete(req, res);
      return;
    case 'retrieve':
      await handleRetrieve(req, res);
      return;
    case 'ingest':
      await handleIngest(req, res);
      return;
    case 'debug-token':
      res.json({
        envExists: typeof process.env.INGEST_TOKEN !== 'undefined',
        envLength: process.env.INGEST_TOKEN?.length ?? 0,
        headerExists: typeof req.get('x-ingest-token') !== 'undefined',
        headerLength: req.get('x-ingest-token')?.length ?? 0,
        match: process.env.INGEST_TOKEN === req.get('x-ingest-token')
      });
      return;
    case 'log':
      await handleLog(req, res);
      return;
    default:
      res.status(404).json({ error: `未知接口: ${route ?? ''}` });
  }
});
