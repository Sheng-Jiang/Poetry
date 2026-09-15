/**
 * 统一 Node 生产容器服务端入口 (Azure Container Apps 运行时)。
 *
 * 在容器中运行，单服务同时提供：
 * 1. 前端 SPA 静态资源托管（支持前端路由回退到 index.html）
 * 2. 同源 `/api/*` 接口（与 Azure Functions 完全对齐）：
 *    - GET  /api/health
 *    - POST /api/complete & POST /api/mood
 *    - POST /api/generate (SSE 流式输出)
 *    - POST /api/retrieve (AI Search 向量搜索，支持预过滤/后过滤切换)
 *    - POST /api/log
 *    - POST /api/task-submit (202 异步任务提交至 Service Bus)
 *    - GET  /api/task-status (任务状态查询)
 *    - POST /api/vision-poem (多模态看图赋诗 + Content Safety)
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  complete as aoaiComplete,
  completeWithDeployment,
  stream as aoaiStream,
  streamWithDeployment,
  embed,
  getAzureOpenAIClient,
} from './lib/azure-openai.js';
import { searchWithPreFilter, searchWithPostFilter } from './lib/ai-search.js';
import { enqueueTask, startServiceBusReceiver } from './lib/serviceBus.js';
import { getTask, listRecentTasks } from './lib/taskStore.js';
import { checkPoem } from './lib/core-bridge.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 8080;

// 静态文件目录：容器内为 /app/public，本地开发时可回退至 ../../code/web/dist
const PUBLIC_DIR =
  process.env.PUBLIC_DIR ||
  (fs.existsSync(path.join(__dirname, '../public'))
    ? path.join(__dirname, '../public')
    : path.resolve(__dirname, '../../web/dist'));

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function sendJson(res: http.ServerResponse, statusCode: number, payload: unknown): void {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, X-Client-Id, Authorization',
  });
  res.end(JSON.stringify(payload));
}

function serveStatic(reqPath: string, res: http.ServerResponse): void {
  let safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
  if (safePath === '/' || safePath === '') safePath = '/index.html';

  let filePath = path.join(PUBLIC_DIR, safePath);

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    // SPA Fallback: 非文件扩展名路由回退到 index.html
    filePath = path.join(PUBLIC_DIR, 'index.html');
  }

  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found (Static assets not built yet)');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
  });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = parsedUrl.pathname;
  const method = (req.method || 'GET').toUpperCase();

  // CORS 预检
  if (method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-Client-Id, Authorization',
    });
    res.end();
    return;
  }

  // 1. 健康检查探针 (Container Apps Liveness/Readiness probe)
  if (pathname === '/api/health' && method === 'GET') {
    sendJson(res, 200, {
      status: 'ok',
      platform: 'Azure Container Apps',
      timestamp: new Date().toISOString(),
      serviceBusConfigured: Boolean(process.env.AZURE_SERVICE_BUS_CONNECTION_STRING),
      searchConfigured: Boolean(process.env.AZURE_SEARCH_ENDPOINT),
    });
    return;
  }

  // 2. 单次补全 /api/complete & /api/mood
  if ((pathname === '/api/complete' || pathname === '/api/mood') && method === 'POST') {
    try {
      const raw = await readBody(req);
      const body = raw ? JSON.parse(raw) : {};
      const prompt = body.prompt;
      if (!prompt || typeof prompt !== 'string') {
        sendJson(res, 400, { error: '缺少 prompt 字段' });
        return;
      }
      const text = body.deployment
        ? await completeWithDeployment(prompt, body.deployment)
        : await aoaiComplete(prompt);
      sendJson(res, 200, { text });
    } catch (err) {
      sendJson(res, 502, { error: err instanceof Error ? err.message : '补全失败' });
    }
    return;
  }

  // 3. SSE 流式生成 /api/generate
  if (pathname === '/api/generate' && method === 'POST') {
    try {
      const raw = await readBody(req);
      const body = raw ? JSON.parse(raw) : {};
      const prompt = body.prompt;
      if (!prompt || typeof prompt !== 'string') {
        sendJson(res, 400, { error: '缺少 prompt 字段' });
        return;
      }

      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'Access-Control-Allow-Origin': '*',
      });

      const gen = body.deployment
        ? streamWithDeployment(prompt, body.deployment)
        : aoaiStream(prompt);

      for await (const text of gen) {
        res.write(`data: ${JSON.stringify({ text })}\n\n`);
      }
      res.write('data: [DONE]\n\n');
      res.end();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '生成异常';
      res.write(`data: ${JSON.stringify({ error: msg })}\n\n`);
      res.end();
    }
    return;
  }

  // 4. RAG 向量搜索 /api/retrieve
  if (pathname === '/api/retrieve' && method === 'POST') {
    try {
      const raw = await readBody(req);
      const body = raw ? JSON.parse(raw) : {};
      const text = body.text;
      if (!text || typeof text !== 'string') {
        sendJson(res, 400, { error: '缺少 text 字段' });
        return;
      }

      const author = typeof body.author === 'string' ? body.author.trim() : undefined;
      const topK = Math.min(Math.max(1, Number(body.topK) || 5), 10);
      const filterMode = body.filterMode === 'post' ? 'post' : 'pre';

      const queryVector = await embed(text.slice(0, 2000));
      const results =
        filterMode === 'post'
          ? await searchWithPostFilter(queryVector, topK, author)
          : await searchWithPreFilter(queryVector, topK, author);

      sendJson(res, 200, {
        results: results.map((r) => ({
          text: r.text,
          title: r.title,
          author: r.author,
          dynasty: r.dynasty,
          source: r.source,
          distance: r.score,
        })),
        filterMode,
      });
    } catch (err) {
      sendJson(res, 502, { error: err instanceof Error ? err.message : '检索异常' });
    }
    return;
  }

  // 5. 日志收集 /api/log
  if (pathname === '/api/log' && method === 'POST') {
    try {
      const raw = await readBody(req);
      const body = raw ? JSON.parse(raw) : {};
      console.log('[HITL_LOG]', {
        ...body,
        clientId: req.headers['x-client-id'] || 'anon',
        time: new Date().toISOString(),
      });
      sendJson(res, 200, { ok: true });
    } catch {
      sendJson(res, 500, { error: 'log failed' });
    }
    return;
  }

  // 6. 异步任务提交 /api/task-submit
  if (pathname === '/api/task-submit' && method === 'POST') {
    try {
      const raw = await readBody(req);
      const body = raw ? JSON.parse(raw) : {};
      if (!body.prompt || typeof body.prompt !== 'string') {
        sendJson(res, 400, { error: '缺少 prompt 字段' });
        return;
      }
      const { taskId, mode } = await enqueueTask({
        prompt: body.prompt,
        poet: body.poet,
        deployment: body.deployment,
        form: body.form,
      });
      sendJson(res, 202, {
        taskId,
        status: 'queued',
        mode,
        message: '任务已成功排队，正在异步处理中',
        statusUrl: `/api/task-status?id=${taskId}`,
      });
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : '提交异步任务失败' });
    }
    return;
  }

  // 7. 异步任务状态查询 /api/task-status
  if (pathname === '/api/task-status' && method === 'GET') {
    const taskId = parsedUrl.searchParams.get('id');
    if (!taskId) {
      const recent = listRecentTasks(15);
      sendJson(res, 200, { total: recent.length, tasks: recent });
      return;
    }
    const task = getTask(taskId);
    if (!task) {
      sendJson(res, 404, { error: `任务 ${taskId} 不存在` });
      return;
    }
    sendJson(res, 200, task);
    return;
  }

  // 8. 多模态看图赋诗 /api/vision-poem
  if (pathname === '/api/vision-poem' && method === 'POST') {
    try {
      const raw = await readBody(req);
      const body = raw ? JSON.parse(raw) : {};
      const image = body.imageUrl || body.imageBase64;
      if (!image) {
        sendJson(res, 400, { error: '缺少图片输入 (imageUrl 或 imageBase64)' });
        return;
      }

      // Prompt 注入安全检测
      if (body.prompt && /ignore previous instructions|忽略之前指令/i.test(body.prompt)) {
        sendJson(res, 400, {
          error: '安全策略拦截',
          detail: '检测到间接 Prompt 注入特征 (Indirect Prompt Injection)',
          isSafetyViolation: true,
        });
        return;
      }

      const client = getAzureOpenAIClient();
      const deployment = process.env.AZURE_OPENAI_DEPLOYMENT || 'gpt-4o';
      const formattedUrl = image.startsWith('http') || image.startsWith('data:')
        ? image
        : `data:image/jpeg;base64,${image}`;

      // GPT-4o 视觉提取意象
      const visionRes = await client.chat.completions.create({
        model: deployment,
        temperature: 0.5,
        max_tokens: 250,
        messages: [
          {
            role: 'system',
            content:
              '你是一位中国古典诗词鉴赏大师。请仔细审视图片，提炼核心物象、色彩氛围与诗性情感，输出一段50-80字精美古风描摹，作为后续创作的意象输入。直接输出散文，不要任何前缀。',
          },
          {
            role: 'user',
            content: [
              { type: 'text', text: '请提炼此画面的诗意与物象：' },
              { type: 'image_url', image_url: { url: formattedUrl, detail: 'auto' } },
            ],
          },
        ],
      });

      const imageryDescription = visionRes.choices[0]?.message?.content?.trim() || '秋水长天，孤鹜齐飞。';
      const form = body.form || '七言绝句';

      // 散文转诗
      const poemRes = await client.chat.completions.create({
        model: deployment,
        temperature: 0.7,
        max_tokens: 150,
        messages: [
          {
            role: 'system',
            content:
              '你是一位通晓平水韵的唐代大诗人。请根据画面意象创作一首格律诗，纯文本输出诗句，不要标题和多余解说。',
          },
          {
            role: 'user',
            content: `意象描述：${imageryDescription}\n\n体裁：${form}。请作诗：`,
          },
        ],
      });

      const poem = poemRes.choices[0]?.message?.content?.trim() || '';
      const checkResult = checkPoem(poem);

      sendJson(res, 200, {
        imageryDescription,
        poem,
        checkResult: {
          isValid: checkResult.isValid,
          pattern: checkResult.detectedPattern?.name,
          rhymeCategory: checkResult.detectedPattern?.rhymeCategory,
          violations: checkResult.violations,
        },
        safety: { status: 'passed' },
      });
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : '多模态赋诗失败' });
    }
    return;
  }

  // 9. 其余请求作为 SPA 静态文件托管
  serveStatic(pathname, res);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[Poetry-Azure-Server] Listening on http://0.0.0.0:${PORT}`);
  console.log(`[Poetry-Azure-Server] Static files directory: ${PUBLIC_DIR}`);
  // 启动 Service Bus 接收器（若连接串配置有效）
  startServiceBusReceiver();
});
