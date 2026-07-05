import { checkPoem, extractPoem } from '@poetry/core';
import { buildGeneratePrompt, buildCorrectionPrompt } from './prompts';
import { generateStream, generateContent, retrieveSimilar } from './aiProvider';
import type { PoemForm, AgenticLoopProgress, AgenticLoopResult, AgenticIteration } from '@poetry/core';

const MAX_RETRIES = 2;

/**
 * The Agentic Verification Loop.
 *
 * 1. Generates a poem via the configured AI provider (Gemini / 混元) (with streaming for the first round)
 * 2. Runs the local checkPoem() engine on the output
 * 3. If errors are found, sends structured corrections back to the AI provider
 * 4. Repeats up to MAX_RETRIES times
 * 5. Reports progress at each step via the onProgress callback
 */
export async function runAgenticLoop(
  apiKey: string,
  inputText: string,
  form: PoemForm,
  onProgress: (progress: AgenticLoopProgress) => void
): Promise<AgenticLoopResult> {
  const iterations: AgenticIteration[] = [];

  // --- Round 0: RAG retrieval (best-effort grounding) ---
  onProgress({
    currentRound: 1,
    maxRounds: MAX_RETRIES + 1,
    status: 'retrieving',
    message: '正在检索意境相近的古人诗句…',
    iterations: [],
    streamedMarkdown: '',
  });

  const references = await retrieveSimilar(inputText);

  // --- Round 1: Initial generation with streaming ---
  onProgress({
    currentRound: 1,
    maxRounds: MAX_RETRIES + 1,
    status: 'generating',
    message: references.length
      ? `已借鉴 ${references.length} 句古人佳作，正在琢磨字词与格律…`
      : '正在根据意境琢磨字词与格律…',
    iterations: [],
    streamedMarkdown: '',
  });

  const prompt = buildGeneratePrompt(inputText, form, references);
  let fullMarkdown = '';

  try {
    fullMarkdown = await generateStream(apiKey, prompt, (accumulated) => {
      onProgress({
        currentRound: 1,
        maxRounds: MAX_RETRIES + 1,
        status: 'generating',
        message: '正在根据意境琢磨字词与格律…',
        iterations: [],
        streamedMarkdown: accumulated,
      });
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : '生成失败';
    throw new Error(message);
  }

  // Extract and verify the poem
  const extractedPoem = extractPoem(fullMarkdown);
  if (!extractedPoem) {
    throw new Error('未能从 AI 输出中提取出格律诗句');
  }

  onProgress({
    currentRound: 1,
    maxRounds: MAX_RETRIES + 1,
    status: 'verifying',
    message: '第 1 轮：正在用平水韵规则引擎校验…',
    iterations: [],
    streamedMarkdown: fullMarkdown,
  });

  let checkResult = checkPoem(extractedPoem);

  iterations.push({
    round: 1,
    poem: extractedPoem,
    errors: [...checkResult.errors],
    isValid: checkResult.isValid,
  });

  onProgress({
    currentRound: 1,
    maxRounds: MAX_RETRIES + 1,
    status: checkResult.isValid ? 'done' : 'fixing',
    message: checkResult.isValid
      ? '✅ 第 1 轮即通过校验，格律完美！'
      : `第 1 轮校验发现 ${checkResult.errors.length} 处问题，正在修正…`,
    iterations: [...iterations],
    streamedMarkdown: fullMarkdown,
  });

  if (checkResult.isValid) {
    return {
      finalPoem: extractedPoem,
      fullMarkdown,
      iterations,
      totalRounds: 1,
      isFullyValid: true,
      references,
    };
  }

  // --- Rounds 2..MAX_RETRIES+1: Correction loop ---
  let currentPoem = extractedPoem;
  let latestMarkdown = fullMarkdown;

  for (let round = 2; round <= MAX_RETRIES + 1; round++) {
    onProgress({
      currentRound: round,
      maxRounds: MAX_RETRIES + 1,
      status: 'fixing',
      message: `第 ${round} 轮：正在根据 ${checkResult.errors.length} 处声律问题请求 AI 修正…`,
      iterations: [...iterations],
      streamedMarkdown: latestMarkdown,
    });

    const correctionPrompt = buildCorrectionPrompt(
      currentPoem,
      checkResult.errors,
      form,
      round
    );

    try {
      latestMarkdown = await generateContent(apiKey, correctionPrompt);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '修正失败';
      throw new Error(`第 ${round} 轮修正失败: ${message}`);
    }

    const correctedPoem = extractPoem(latestMarkdown);
    if (!correctedPoem) {
      // If extraction fails, keep the previous best
      iterations.push({
        round,
        poem: currentPoem,
        errors: ['AI 修正输出格式异常，未能提取诗句'],
        isValid: false,
      });
      continue;
    }

    currentPoem = correctedPoem;

    onProgress({
      currentRound: round,
      maxRounds: MAX_RETRIES + 1,
      status: 'verifying',
      message: `第 ${round} 轮：正在重新校验修正后的诗作…`,
      iterations: [...iterations],
      streamedMarkdown: latestMarkdown,
    });

    checkResult = checkPoem(currentPoem);

    iterations.push({
      round,
      poem: currentPoem,
      errors: [...checkResult.errors],
      isValid: checkResult.isValid,
    });

    if (checkResult.isValid) {
      onProgress({
        currentRound: round,
        maxRounds: MAX_RETRIES + 1,
        status: 'done',
        message: `✅ 第 ${round} 轮修正后通过校验！`,
        iterations: [...iterations],
        streamedMarkdown: latestMarkdown,
      });

      return {
        finalPoem: currentPoem,
        fullMarkdown: latestMarkdown,
        iterations,
        totalRounds: round,
        isFullyValid: true,
        references,
      };
    }

    onProgress({
      currentRound: round,
      maxRounds: MAX_RETRIES + 1,
      status: round <= MAX_RETRIES ? 'fixing' : 'failed',
      message:
        round <= MAX_RETRIES
          ? `第 ${round} 轮仍有 ${checkResult.errors.length} 处问题，继续修正…`
          : `经过 ${round} 轮尝试，仍有 ${checkResult.errors.length} 处声律问题。已展示最佳结果。`,
      iterations: [...iterations],
      streamedMarkdown: latestMarkdown,
    });
  }

  // All retries exhausted — return best attempt
  // Find the iteration with fewest errors
  const best = iterations.reduce((a, b) =>
    a.errors.length <= b.errors.length ? a : b
  );

  return {
    finalPoem: best.poem,
    fullMarkdown: latestMarkdown,
    iterations,
    totalRounds: iterations.length,
    isFullyValid: false,
    references,
  };
}
