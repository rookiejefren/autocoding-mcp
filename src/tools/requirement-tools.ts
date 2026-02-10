import type { LogRepository } from '../storage/repository.js';
import type { RequirementCategory, RequirementDirection, TestLog } from '../types.js';

interface ProposeRequirementsInput {
  sessionIds?: string[];
  recentSessions?: number;
}

interface RequirementMetrics {
  totalSessions: number;
  cliSessions: number;
  browserSessions: number;
  failedSessions: number;
  errorLogs: number;
  warningLogs: number;
  failedAssertions: number;
  passedAssertions: number;
  networkErrors: number;
  consoleErrors: number;
  screenshots: number;
}

interface RequirementTemplate {
  key: string;
  title: string;
  category: RequirementCategory;
  direction: string;
  effort: 'S' | 'M' | 'L';
  impact: number;
  confidence: number;
  rationale: string;
  evidence: string[];
  acceptanceCriteria: string[];
}

const EFFORT_SCORE: Record<'S' | 'M' | 'L', number> = {
  S: 2,
  M: 5,
  L: 8
};

const EFFORT_LABELS: Record<'S' | 'M' | 'L', string> = {
  S: '小',
  M: '中',
  L: '大'
};

const CATEGORY_LABELS: Record<RequirementCategory, string> = {
  feature: '功能增长',
  quality: '质量保障',
  performance: '性能优化',
  reliability: '稳定性',
  security: '安全性',
  observability: '可观测性',
  testing: '测试工程',
  devex: '研发效能'
};

const SCORING_FORMULA = 'priorityScore = (impact × confidence) / effort';

const toFixedScore = (value: number): number => Number(value.toFixed(2));

function dedupe(values: string[]): string[] {
  return [...new Set(values)];
}

function shortText(text: string, max = 120): string {
  if (text.length <= max) {
    return text;
  }

  return `${text.slice(0, max - 3)}...`;
}

function buildMetrics(repository: LogRepository, sessionIds: string[]): RequirementMetrics {
  const sessions = sessionIds
    .map((id) => repository.getSession(id))
    .filter((item): item is NonNullable<typeof item> => Boolean(item));

  const logs = sessionIds.flatMap((id) => repository.getSessionLogs(id));

  const failedAssertions = logs.filter((log) => log.type === 'assertion' && log.level === 'fail').length;
  const passedAssertions = logs.filter((log) => log.type === 'assertion' && log.level === 'pass').length;

  return {
    totalSessions: sessions.length,
    cliSessions: sessions.filter((session) => session.track === 'cli').length,
    browserSessions: sessions.filter((session) => session.track === 'browser').length,
    failedSessions: sessions.filter((session) => session.status === 'failed' || session.status === 'error').length,
    errorLogs: logs.filter((log) => log.level === 'error').length,
    warningLogs: logs.filter((log) => log.level === 'warn').length,
    failedAssertions,
    passedAssertions,
    networkErrors: logs.filter((log) => log.type === 'network' && log.level === 'error').length,
    consoleErrors: logs.filter((log) => log.type === 'console' && log.level === 'error').length,
    screenshots: sessionIds.reduce((count, id) => count + repository.getSessionScreenshots(id).length, 0)
  };
}

function extractFailureEvidence(logs: TestLog[]): string[] {
  const candidates = logs
    .filter((log) => log.level === 'error' || log.level === 'fail')
    .slice(0, 3)
    .map((log) => `${log.type}: ${shortText(log.content.replaceAll('\n', ' '))}`);

  return candidates.length > 0 ? candidates : ['未发现直接失败日志，本轮建议偏向预防性建设与稳态加固。'];
}

function buildTemplates(metrics: RequirementMetrics, failureEvidence: string[]): RequirementTemplate[] {
  const baseEvidence = [
    `已分析 ${metrics.totalSessions} 个测试会话（CLI: ${metrics.cliSessions}，Browser: ${metrics.browserSessions}）。`,
    `日志中发现 error: ${metrics.errorLogs} 条，warn: ${metrics.warningLogs} 条。`,
    `断言结果：通过 ${metrics.passedAssertions} / 失败 ${metrics.failedAssertions}。`
  ];

  return [
    {
      key: 'auto-fix-loop',
      title: '建设确定性的失败自动修复闭环',
      category: 'reliability',
      direction:
        '将 fix_failures 从 stub 升级为“失败归因 + 补丁生成 + 双轨即时回归”的确定性流程。',
      effort: 'L',
      impact: Math.min(10, 7 + (metrics.failedSessions > 0 ? 2 : 1)),
      confidence: 8,
      rationale:
        metrics.failedSessions > 0
          ? '最近会话已出现失败，自动归因与修复可以直接降低恢复时间。'
          : '即使当前失败较少，提前建设确定性修复链路也能显著降低后续 MTTR。',
      evidence: [...baseEvidence, ...failureEvidence],
      acceptanceCriteria: [
        '失败分类器可将根因划分为 assertion/network/runtime/infra，样本精度不低于 90%。',
        '自动修复最多重试 3 轮，每轮都保留可回滚快照。',
        '每次修复尝试都必须产出可追踪 diff 与前后测试证据。'
      ]
    },
    {
      key: 'test-generation',
      title: '实现生产级自动化测试生成',
      category: 'testing',
      direction:
        '将 generate_tests 从 stub 升级为“需求感知型测试生成器”，覆盖单测/API/E2E 并输出覆盖率增量。',
      effort: 'M',
      impact: 9,
      confidence: 8,
      rationale: '当前测试生成仍是 stub，限制了回归保护网的持续扩张。',
      evidence: [...baseEvidence, '当前工具层中的 generate_tests 仍为 stub。'],
      acceptanceCriteria: [
        '按项目约定（命名/框架/目录）生成可直接运行的测试文件。',
        '至少在一个样例需求上满足“实现前失败、实现后通过”。',
        '每轮执行都输出并持久化覆盖率增量。'
      ]
    },
    {
      key: 'requirement-backlog',
      title: '建立带评分与人工闸门的需求池',
      category: 'feature',
      direction:
        '每轮固定生成 10 条候选需求，按 impact/confidence/effort 评分，并由人工确认 Top-1 再进入实现。',
      effort: 'M',
      impact: 10,
      confidence: 9,
      rationale: '避免系统自嗨式演进，确保持续迭代始终对齐业务意图。',
      evidence: [...baseEvidence, '当前流程要求：测试结束后固定输出 10 条需求/优化方向。'],
      acceptanceCriteria: [
        '每轮严格输出 10 条需求，且每条包含评分、证据、验收标准。',
        '只有人工批准的需求才能进入实现闭环。',
        '被选中/被拒绝的需求都要持久化记录（含原因）。'
      ]
    },
    {
      key: 'browser-regression',
      title: '定义关键路径浏览器回归套件',
      category: 'quality',
      direction:
        '将核心用户路径固化为浏览器交互与断言，并在 run_pipeline 中作为发布门禁。',
      effort: 'M',
      impact: Math.min(10, 6 + (metrics.browserSessions > 0 ? 2 : 1)),
      confidence: 8,
      rationale:
        metrics.browserSessions > 0
          ? '浏览器轨道已可用，把关键路径产品化可将临时验证升级为稳定质量门。'
          : '尽早建立稳定的浏览器回归集合，能更早拦截 UI/运行时回归。',
      evidence: [
        ...baseEvidence,
        `浏览器日志中 network 错误响应数量：${metrics.networkErrors}。`,
        `浏览器日志中 console/runtime 错误数量：${metrics.consoleErrors}。`
      ],
      acceptanceCriteria: [
        '至少沉淀 3 条关键用户路径，且选择器与断言具备确定性。',
        '任意关键断言失败都阻断发布候选。',
        '失败时自动采集截图、console 片段与 network 诊断信息。'
      ]
    },
    {
      key: 'observability',
      title: '升级可观测性：测试与运行日志全链路追踪',
      category: 'observability',
      direction:
        '在 CLI 测试、浏览器动作与未来线上遥测之间打通 traceId，实现失败全链路定位。',
      effort: 'M',
      impact: Math.min(10, 6 + (metrics.errorLogs > 0 ? 2 : 1)),
      confidence: 7,
      rationale: '统一追踪是企业级排障、审计与事故响应的前置条件。',
      evidence: [...baseEvidence, `分析范围内已采集截图数量：${metrics.screenshots}。`],
      acceptanceCriteria: [
        '每个 session/log/screenshot 都可通过关联 ID 串起来。',
        '支持按关联 ID 一次查询完整动作时间线。',
        '日志保留周期与导出策略可配置。'
      ]
    },
    {
      key: 'performance-budget',
      title: '在流水线中引入浏览器/API 性能预算',
      category: 'performance',
      direction:
        '对关键步骤建立延迟与渲染预算，超过阈值即判定流水线失败。',
      effort: 'M',
      impact: 8,
      confidence: 7,
      rationale: '企业级交付不仅要功能正确，还要持续防止性能退化。',
      evidence: [
        ...baseEvidence,
        '当前流水线仅做通过/失败判断，尚未引入可量化性能预算。'
      ],
      acceptanceCriteria: [
        '为关键 API 与页面加载点定义 p95 目标。',
        '流水线输出最近 20 次执行的性能趋势报告。',
        '超出阈值的性能回退必须阻断发布门禁。'
      ]
    },
    {
      key: 'security-gates',
      title: '增加自动化安全与依赖门禁',
      category: 'security',
      direction:
        '在发布候选审批前，把依赖审计、密钥扫描、基础 SAST 纳入默认测试周期。',
      effort: 'M',
      impact: 9,
      confidence: 7,
      rationale: '企业级交付需要把安全检查前置为默认门禁，而不是事后补救。',
      evidence: [...baseEvidence, '当前流水线尚未形成专门的安全门禁。'],
      acceptanceCriteria: [
        '高危/严重级 CVE 默认阻断流水线。',
        '合并前在 diff 级别执行密钥泄露扫描。',
        '安全发现结果作为一等测试工件持久化存储。'
      ]
    },
    {
      key: 'release-governance',
      title: '建立发布候选治理与回滚流程',
      category: 'reliability',
      direction:
        '双轨测试通过后自动生成发布候选清单，绑定质量证据并提供脚本化回滚路径。',
      effort: 'L',
      impact: 10,
      confidence: 8,
      rationale: '测试通过是必要非充分条件；企业发布还需要可复现审批与可验证回滚。',
      evidence: [...baseEvidence, '当前系统已有测试验证，但尚无正式发布候选治理模块。'],
      acceptanceCriteria: [
        '每个发布候选都必须附带测试证据、风险评分、变更摘要。',
        '自动生成回滚命令并在预发环境演练验证。',
        '审批状态机完整记录审批人、时间、理由。'
      ]
    },
    {
      key: 'flaky-detection',
      title: '自动识别并隔离脆弱（Flaky）测试',
      category: 'quality',
      direction:
        '对不稳定失败执行重复验证，识别 flaky 特征并按负责人与有效期策略隔离。',
      effort: 'M',
      impact: Math.min(10, 6 + (metrics.failedAssertions > 0 ? 2 : 1)),
      confidence: 7,
      rationale: 'Flaky 失败会拖慢迭代并削弱自动化可信度，隔离机制可保持流水线可执行性。',
      evidence: [...baseEvidence, `本轮观测到失败断言数量：${metrics.failedAssertions}。`],
      acceptanceCriteria: [
        '失败用例需重复执行 N 次后再归类为 flaky。',
        '被隔离的 flaky 用例不阻断主门禁，但必须纳入 SLA 跟踪。',
        '提供周报，展示 flaky 责任人排名与趋势。'
      ]
    },
    {
      key: 'production-feedback',
      title: '将线上事故反馈回需求生成闭环',
      category: 'feature',
      direction:
        '把线上错误峰值、慢接口、关键路径流失等信号作为加权输入，影响下一轮 10 条需求排序。',
      effort: 'L',
      impact: 10,
      confidence: 8,
      rationale: '将测试循环与真实业务结果闭环连接，避免只做局部技术优化。',
      evidence: [...baseEvidence, '当前需求循环主要由测试驱动，尚未接入线上信号。'],
      acceptanceCriteria: [
        '事故接入 API 能记录严重度、业务影响、受影响用户路径。',
        '重复出现且高影响的事故会提高需求评分权重。',
        '下一轮提案必须显式引用线上证据。'
      ]
    }
  ];
}

function scoreDirection(template: RequirementTemplate, index: number): RequirementDirection {
  const effortScore = EFFORT_SCORE[template.effort];
  const priorityScore = toFixedScore((template.impact * template.confidence) / effortScore);

  return {
    id: `req-${String(index + 1).padStart(2, '0')}`,
    title: template.title,
    direction: template.direction,
    category: template.category,
    categoryLabel: CATEGORY_LABELS[template.category],
    rationale: template.rationale,
    evidence: template.evidence,
    acceptanceCriteria: template.acceptanceCriteria,
    estimatedEffort: template.effort,
    estimatedEffortLabel: EFFORT_LABELS[template.effort],
    impact: template.impact,
    confidence: template.confidence,
    effort: effortScore,
    priorityScore,
    scoringFormula: SCORING_FORMULA
  };
}

export function proposeRequirements(
  repository: LogRepository,
  input: ProposeRequirementsInput = {}
): {
  analyzedSessionIds: string[];
  metrics: RequirementMetrics;
  requirements: RequirementDirection[];
} {
  const chosenSessionIds = dedupe(
    (input.sessionIds && input.sessionIds.length > 0
      ? input.sessionIds
      : repository.listRecentSessions(input.recentSessions ?? 6).map((session) => session.id)
    ).filter(Boolean)
  );

  const metrics = buildMetrics(repository, chosenSessionIds);
  const logs = chosenSessionIds.flatMap((id) => repository.getSessionLogs(id));
  const failureEvidence = extractFailureEvidence(logs);
  const templates = buildTemplates(metrics, failureEvidence);

  const sorted = templates
    .map((template, idx) => ({ template, idx }))
    .sort((a, b) => {
      const scoreA = (a.template.impact * a.template.confidence) / EFFORT_SCORE[a.template.effort];
      const scoreB = (b.template.impact * b.template.confidence) / EFFORT_SCORE[b.template.effort];
      return scoreB - scoreA;
    })
    .slice(0, 10)
    .map((item, idx) => scoreDirection(item.template, idx));

  return {
    analyzedSessionIds: chosenSessionIds,
    metrics,
    requirements: sorted
  };
}
