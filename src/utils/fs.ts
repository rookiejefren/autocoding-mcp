import { mkdirSync, existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';

export function ensureParentDir(filePath: string): void {
  mkdirSync(dirname(filePath), { recursive: true });
}

export function ensureDir(dirPath: string): void {
  mkdirSync(dirPath, { recursive: true });
}

export function readJsonFile<T>(filePath: string): T | null {
  if (!existsSync(filePath)) {
    return null;
  }

  const raw = readFileSync(filePath, 'utf-8');
  return JSON.parse(raw) as T;
}

export function toAbsolutePath(pathValue: string, cwd: string): string {
  return isAbsolute(pathValue) ? pathValue : resolve(cwd, pathValue);
}
