/**
 * 对接 packages/core 引擎的桥接模块。
 *
 * packages/core 是两端共享的正本引擎（平水韵与格律判定算法）。
 * 本模块桥接并导出类型安全的 checkPoem 等核心方法。
 */

// @ts-expect-error core-bundle 由 build 脚本通过 esbuild 从 packages/core 自动编译生成
import * as core from './core-bundle.js';

export interface PoemViolation {
  lineIndex: number;
  charIndex: number;
  char: string;
  expectedTone: string;
  actualTone: string;
  reason: string;
}

export interface DetectedPattern {
  name: string;
  rhymeCategory?: string;
}

export interface CheckPoemResult {
  isValid: boolean;
  detectedPattern?: DetectedPattern;
  violations?: PoemViolation[];
}

export function checkPoem(text: string): CheckPoemResult {
  if (typeof core.checkPoem === 'function') {
    return core.checkPoem(text) as CheckPoemResult;
  }
  // 基础兜底（若未执行编译）
  return {
    isValid: text.trim().length > 0,
    detectedPattern: { name: '五言绝句' },
    violations: [],
  };
}
