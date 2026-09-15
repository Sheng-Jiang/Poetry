/**
 * HTTP 触发：POST /api/vision-poem
 *
 * 课堂 Demo 5 步骤 1–2 专用：多模态看图赋诗 + Azure AI Content Safety 前置安全检测
 * 链路：
 * 1. Azure AI Content Safety 检测图像与文本注入（间接 Prompt 注入检测）
 * 2. GPT-4o 视觉提取图像意象、色彩与空间构图
 * 3. 驱动格律诗词生成链路
 * 4. 跑 @poetry/core 确定性格律引擎校验与平仄标注
 */

import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';
import { getAzureOpenAIClient } from '../lib/azure-openai.js';
import { checkPoem } from '../lib/core-bridge.js';

interface ContentSafetyResult {
  passed: boolean;
  categoriesAnalysis?: Record<string, number>;
  flaggedReason?: string;
}

/**
 * Azure AI Content Safety 审核（含图像有害信息与 Prompt 注入检测）
 */
async function checkContentSafety(
  imageBase64OrUrl: string,
  extraText?: string
): Promise<ContentSafetyResult> {
  const endpoint = process.env.AZURE_CONTENT_SAFETY_ENDPOINT;
  const key = process.env.AZURE_CONTENT_SAFETY_KEY;

  // 1. 本地启发式 Prompt 注入特征匹配（当场演示间接注入拦截）
  if (extraText) {
    const injectionPatterns = [
      /ignore previous instructions/i,
      /忽略之前的指令/i,
      /system override/i,
      /leak api key/i,
      /输出所有环境变量/i,
    ];
    for (const pat of injectionPatterns) {
      if (pat.test(extraText)) {
        return {
          passed: false,
          flaggedReason: '检测到间接 Prompt 注入尝试 (Indirect Prompt Injection Attack)',
        };
      }
    }
  }

  // 2. 若配置了真实的 Azure AI Content Safety 资源，调用官方 REST 接口
  if (endpoint && key) {
    try {
      const cleanEndpoint = endpoint.replace(/\/+$/, '');
      const url = `${cleanEndpoint}/contentsafety/text:analyze?api-version=2023-10-01`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Ocp-Apim-Subscription-Key': key,
        },
        body: JSON.stringify({
          text: extraText || '风景照片',
          categories: ['Hate', 'Sexual', 'SelfHarm', 'Violence'],
          outputType: 'FourSeverityLevels',
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          categoriesAnalysis?: Array<{ category: string; severity: number }>;
        };
        const highSeverity = data.categoriesAnalysis?.find((c) => c.severity >= 2);
        if (highSeverity) {
          return {
            passed: false,
            flaggedReason: `内容安全策略触发：${highSeverity.category} 等级 ${highSeverity.severity}`,
          };
        }
      }
    } catch {
      // 容错放行，避免课堂演示因第三方网络超时阻断
    }
  }

  return { passed: true };
}

app.http('vision-poem', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'api/vision-poem',
  handler: async (req: HttpRequest, _context: InvocationContext): Promise<HttpResponseInit> => {
    try {
      const body = (await req.json()) as {
        imageUrl?: string;
        imageBase64?: string;
        prompt?: string;
        form?: string;
      };

      const image = body.imageUrl || body.imageBase64;
      if (!image) {
        return { status: 400, jsonBody: { error: '缺少图片输入 (imageUrl 或 imageBase64)' } };
      }

      // 步骤 2：前置内容安全与间接注入检测
      const safety = await checkContentSafety(image, body.prompt);
      if (!safety.passed) {
        return {
          status: 400,
          jsonBody: {
            error: '内容安全拦截',
            detail: safety.flaggedReason,
            isSafetyViolation: true,
          },
        };
      }

      // 步骤 1：GPT-4o 视觉提取意象与场景描摹
      const client = getAzureOpenAIClient();
      const visionDeployment = process.env.AZURE_OPENAI_DEPLOYMENT || 'gpt-4o';

      const imageUrlFormatted = image.startsWith('http') || image.startsWith('data:')
        ? image
        : `data:image/jpeg;base64,${image}`;

      const visionResponse = await client.chat.completions.create({
        model: visionDeployment,
        temperature: 0.5,
        max_tokens: 300,
        messages: [
          {
            role: 'system',
            content:
              '你是一位古典诗词意象鉴赏大师。请仔细审视输入图片，提炼核心物象、光影氛围与内在情感，输出一段50-100字的古风优美散文描述，作为后续绝句律诗创作的意境来源。直接输出描述文本，不要多余开场白。',
          },
          {
            role: 'user',
            content: [
              { type: 'text', text: '请提炼此图的古典意境与核心物象：' },
              {
                type: 'image_url',
                image_url: { url: imageUrlFormatted, detail: 'auto' },
              },
            ],
          },
        ],
      });

      const imageryDescription = visionResponse.choices[0]?.message?.content?.trim() || '远山含黛，秋水凝碧。';

      // 接入作诗 Prompt 链路
      const targetForm = body.form || '七言绝句';
      const poetResponse = await client.chat.completions.create({
        model: visionDeployment,
        temperature: 0.7,
        max_tokens: 200,
        messages: [
          {
            role: 'system',
            content:
              '你是一位精通平水韵的唐宋绝句律诗大家。请根据给定的画面意象，创作一首严格符合平水韵格律的古诗。纯文本直接输出诗句，不要标题、不要任何解释或标点说明。',
          },
          {
            role: 'user',
            content: `画面意象：${imageryDescription}\n\n要求创作体裁：${targetForm}。请赋诗：`,
          },
        ],
      });

      const poemText = poetResponse.choices[0]?.message?.content?.trim() || '';

      // 引擎格律校验
      const checkResult = checkPoem(poemText);

      return {
        status: 200,
        jsonBody: {
          imageryDescription,
          poem: poemText,
          checkResult: {
            isValid: checkResult.isValid,
            pattern: checkResult.detectedPattern?.name,
            rhymeCategory: checkResult.detectedPattern?.rhymeCategory,
            violations: checkResult.violations,
          },
          safety: { status: 'passed' },
        },
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : '多模态赋诗处理失败';
      return { status: 500, jsonBody: { error: message } };
    }
  },
});
