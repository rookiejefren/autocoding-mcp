import type { AutoDevConfig } from '../config.js';
import type { CompactCheckResult, CompactPolicy } from '../types.js';

export interface CheckCompactInput {
  contextText?: string;
  contextChars?: number;
  warningThreshold?: number;
  compactThreshold?: number;
  estimatedMaxChars?: number;
}

function normalizeThreshold(value: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }

  if (value < 0.5) {
    return 0.5;
  }

  if (value > 1.5) {
    return 1.5;
  }

  return value;
}

export function checkCompactPolicy(config: AutoDevConfig, input: CheckCompactInput = {}): CompactCheckResult {
  const policy: CompactPolicy = {
    enabled: config.compactPolicy.enabled,
    warningThreshold: normalizeThreshold(input.warningThreshold ?? config.compactPolicy.warningThreshold, 0.8),
    compactThreshold: normalizeThreshold(input.compactThreshold ?? config.compactPolicy.compactThreshold, 1)
  };

  const estimatedMaxChars = Math.max(1000, Math.floor(input.estimatedMaxChars ?? config.compactPolicy.estimatedMaxChars));
  const contextChars = Math.max(
    0,
    Math.floor(input.contextChars ?? (typeof input.contextText === 'string' ? input.contextText.length : 0))
  );

  const usageRatio = contextChars / estimatedMaxChars;
  const usagePercent = Number((usageRatio * 100).toFixed(2));

  let action: CompactCheckResult['action'] = 'none';
  let advice = '上下文充足，无需 compact。';

  if (!policy.enabled) {
    advice = '自动 compact 已禁用。';
  } else if (usageRatio >= policy.compactThreshold) {
    action = 'compact';
    advice = '上下文已达到 compact 阈值，建议立即执行 compact 后再继续下一个功能点。';
  } else if (usageRatio >= policy.warningThreshold) {
    action = 'warn';
    advice = '上下文已超过预警阈值，建议在完成当前小任务后执行 compact。';
  }

  return {
    contextChars,
    estimatedMaxChars,
    usageRatio: Number(usageRatio.toFixed(4)),
    usagePercent,
    action,
    policy,
    advice
  };
}
