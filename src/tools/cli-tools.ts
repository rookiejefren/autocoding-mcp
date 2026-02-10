import { spawn } from 'node:child_process';
import { cwd } from 'node:process';
import type { AutoDevConfig } from '../config.js';
import type { LogRepository } from '../storage/repository.js';

function runCommand(command: string, workdir: string): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, {
      cwd: workdir,
      shell: true,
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

    child.on('error', (error) => {
      reject(error);
    });

    child.on('close', (code) => {
      resolve({ code: code ?? -1, stdout, stderr });
    });
  });
}

export interface RunCliTestsInput {
  command?: string;
  project?: string;
  metadata?: Record<string, unknown>;
}

export async function runCliTests(
  repository: LogRepository,
  config: AutoDevConfig,
  input: RunCliTestsInput
): Promise<{
  sessionId: string;
  status: 'passed' | 'failed' | 'error';
  command: string;
  exitCode: number;
  stdout: string;
  stderr: string;
}> {
  const command = input.command ?? config.defaultCliTestCommand;
  const project = input.project ?? cwd();

  const session = repository.createSession({
    project,
    track: 'cli',
    metadata: {
      command,
      ...(input.metadata ?? {})
    }
  });

  repository.appendLog({
    sessionId: session.id,
    track: 'cli',
    type: 'action',
    level: 'info',
    content: `Running CLI tests: ${command}`,
    metadata: { command }
  });

  try {
    const result = await runCommand(command, config.projectRoot);

    if (result.stdout.trim().length > 0) {
      repository.appendLog({
        sessionId: session.id,
        track: 'cli',
        type: 'test_result',
        level: 'info',
        source: 'stdout',
        content: result.stdout
      });
    }

    if (result.stderr.trim().length > 0) {
      repository.appendLog({
        sessionId: session.id,
        track: 'cli',
        type: 'error',
        level: result.code === 0 ? 'warn' : 'error',
        source: 'stderr',
        content: result.stderr
      });
    }

    const status = result.code === 0 ? 'passed' : 'failed';
    const summary = {
      command,
      exitCode: result.code,
      stdoutLength: result.stdout.length,
      stderrLength: result.stderr.length
    };

    repository.completeSession(session.id, status, summary);

    return {
      sessionId: session.id,
      status,
      command,
      exitCode: result.code,
      stdout: result.stdout,
      stderr: result.stderr
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    repository.appendLog({
      sessionId: session.id,
      track: 'cli',
      type: 'error',
      level: 'error',
      content: message
    });

    repository.completeSession(session.id, 'error', {
      command,
      error: message
    });

    return {
      sessionId: session.id,
      status: 'error',
      command,
      exitCode: -1,
      stdout: '',
      stderr: message
    };
  }
}

export function generateTestsStub(repository: LogRepository, project: string, goal: string): { message: string } {
  const session = repository.createSession({
    project,
    track: 'cli',
    metadata: { feature: 'generate_tests', goal }
  });

  repository.appendLog({
    sessionId: session.id,
    track: 'cli',
    type: 'action',
    level: 'info',
    content: `generate_tests requested: ${goal}`
  });

  repository.completeSession(session.id, 'passed', {
    implemented: false,
    reason: 'stub'
  });

  return {
    message:
      'generate_tests is currently a stub. Next step: integrate your preferred test generator model and write files through guarded patch application.'
  };
}

export function fixFailuresStub(repository: LogRepository, project: string, sessionId: string): { message: string } {
  const session = repository.createSession({
    project,
    track: 'cli',
    metadata: { feature: 'fix_failures', sourceSessionId: sessionId }
  });

  repository.appendLog({
    sessionId: session.id,
    track: 'cli',
    type: 'action',
    level: 'info',
    content: `fix_failures requested for session ${sessionId}`
  });

  repository.completeSession(session.id, 'passed', {
    implemented: false,
    reason: 'stub'
  });

  return {
    message:
      'fix_failures is currently a stub. Next step: parse failing traces and generate targeted patches, then re-run CLI + browser tracks.'
  };
}
