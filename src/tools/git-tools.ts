import { spawn } from 'node:child_process';
import type { AutoDevConfig } from '../config.js';
import type { GitCommitResult, GitStatusSummary } from '../types.js';

interface GitCommandResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface CommitFeatureInput {
  projectRoot: string;
  featureName?: string;
  commitMessage?: string;
  addPaths?: string[];
  autoCommit?: boolean;
}

const DEFAULT_SENSITIVE_PATTERNS = [
  '(^|/)\\.env(\\..*)?$',
  '(^|/)credentials\\.json$',
  '(^|/)secret(s)?(\\.|$)',
  '(^|/).+\\.pem$',
  '(^|/).+\\.key$'
];

function runGit(projectRoot: string, args: string[]): Promise<GitCommandResult> {
  return new Promise((resolve) => {
    const child = spawn('git', args, {
      cwd: projectRoot,
      stdio: ['ignore', 'pipe', 'pipe']
    });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf-8');
    });

    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf-8');
    });

    child.on('close', (code) => {
      resolve({
        code: code ?? -1,
        stdout,
        stderr
      });
    });

    child.on('error', (error) => {
      resolve({
        code: -1,
        stdout,
        stderr: error.message
      });
    });
  });
}

function parseLines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function slugifyFeature(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function compileSensitivePatterns(patterns: string[]): RegExp[] {
  return patterns.map((pattern) => new RegExp(pattern, 'i'));
}

async function detectGitRepository(projectRoot: string): Promise<boolean> {
  const result = await runGit(projectRoot, ['rev-parse', '--is-inside-work-tree']);
  return result.code === 0 && result.stdout.trim() === 'true';
}

function makeSkip(reason: string, repoDetected = false): GitCommitResult {
  return {
    attempted: false,
    committed: false,
    skipped: true,
    repoDetected,
    reason
  };
}

export async function summarizeGitStatus(projectRoot: string): Promise<GitStatusSummary> {
  const repoDetected = await detectGitRepository(projectRoot);
  if (!repoDetected) {
    return {
      repoDetected,
      hasChanges: false,
      changedFiles: [],
      stagedFiles: [],
      unstagedFiles: []
    };
  }

  const branchResult = await runGit(projectRoot, ['rev-parse', '--abbrev-ref', 'HEAD']);
  const statusResult = await runGit(projectRoot, ['status', '--porcelain']);

  const changedFiles: string[] = [];
  const stagedFiles: string[] = [];
  const unstagedFiles: string[] = [];

  for (const rawLine of statusResult.stdout.split('\n')) {
    if (!rawLine || rawLine.length < 4) {
      continue;
    }

    const x = rawLine[0];
    const y = rawLine[1];
    const path = rawLine.slice(3).trim();
    if (!path) {
      continue;
    }

    changedFiles.push(path);

    if (x !== ' ' && x !== '?') {
      stagedFiles.push(path);
    }

    if (y !== ' ' || x === '?') {
      unstagedFiles.push(path);
    }
  }

  return {
    repoDetected,
    branch: branchResult.code === 0 ? branchResult.stdout.trim() : undefined,
    hasChanges: changedFiles.length > 0,
    changedFiles: [...new Set(changedFiles)],
    stagedFiles: [...new Set(stagedFiles)],
    unstagedFiles: [...new Set(unstagedFiles)]
  };
}

export async function commitFeatureWithPolicy(
  config: AutoDevConfig,
  input: CommitFeatureInput
): Promise<GitCommitResult> {
  const projectRoot = input.projectRoot;
  const autoCommit = input.autoCommit ?? config.gitPolicy.autoCommitOnFeatureComplete;

  if (!config.gitPolicy.enabled) {
    return makeSkip('Git 自动提交功能已禁用。');
  }

  if (!autoCommit) {
    return makeSkip('本次未启用自动提交策略。');
  }

  const repoDetected = await detectGitRepository(projectRoot);
  if (!repoDetected) {
    return makeSkip('当前目录不是 Git 仓库，跳过提交。', false);
  }

  const summary = await summarizeGitStatus(projectRoot);
  if (!summary.hasChanges) {
    return makeSkip('未检测到代码变更，跳过提交。', true);
  }

  const addResult =
    input.addPaths && input.addPaths.length > 0
      ? await runGit(projectRoot, ['add', '--', ...input.addPaths])
      : await runGit(projectRoot, ['add', '-A']);

  if (addResult.code !== 0) {
    return {
      attempted: true,
      committed: false,
      skipped: false,
      repoDetected: true,
      reason: 'git add 执行失败。',
      stdout: addResult.stdout,
      stderr: addResult.stderr
    };
  }

  const stagedResult = await runGit(projectRoot, ['diff', '--cached', '--name-only']);
  const stagedFiles = parseLines(stagedResult.stdout);
  if (stagedFiles.length === 0) {
    return makeSkip('暂存区为空，跳过提交。', true);
  }

  if (config.gitPolicy.protectSensitiveFiles) {
    const patterns = compileSensitivePatterns(config.gitPolicy.sensitiveFilePatterns);
    const blockedFiles = stagedFiles.filter((filePath) => patterns.some((pattern) => pattern.test(filePath)));
    if (blockedFiles.length > 0) {
      return {
        attempted: true,
        committed: false,
        skipped: true,
        repoDetected: true,
        reason: '检测到疑似敏感文件，已阻止自动提交。',
        stagedFiles,
        blockedFiles
      };
    }
  }

  const featureSlug = input.featureName ? slugifyFeature(input.featureName) : 'feature';
  const commitMessage =
    input.commitMessage ?? `${config.gitPolicy.defaultCommitPrefix}(${featureSlug}): 完成小功能并通过自动化测试`;

  const commitResult = await runGit(projectRoot, ['commit', '-m', commitMessage]);
  const outputText = `${commitResult.stdout}\n${commitResult.stderr}`.toLowerCase();

  if (commitResult.code !== 0) {
    if (outputText.includes('nothing to commit')) {
      return makeSkip('没有可提交内容。', true);
    }

    return {
      attempted: true,
      committed: false,
      skipped: false,
      repoDetected: true,
      reason: 'git commit 执行失败。',
      stagedFiles,
      stdout: commitResult.stdout,
      stderr: commitResult.stderr
    };
  }

  const hashResult = await runGit(projectRoot, ['rev-parse', 'HEAD']);
  const branchResult = await runGit(projectRoot, ['rev-parse', '--abbrev-ref', 'HEAD']);

  return {
    attempted: true,
    committed: true,
    skipped: false,
    repoDetected: true,
    message: commitMessage,
    branch: branchResult.code === 0 ? branchResult.stdout.trim() : undefined,
    commitHash: hashResult.code === 0 ? hashResult.stdout.trim() : undefined,
    stagedFiles,
    stdout: commitResult.stdout,
    stderr: commitResult.stderr
  };
}

export const DEFAULT_GIT_SENSITIVE_PATTERNS = DEFAULT_SENSITIVE_PATTERNS;
