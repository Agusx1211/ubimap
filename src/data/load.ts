/** Reads indicator and patch files from disk (Node only). */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { IndicatorFile, Issue, PatchFile } from './validate';

export const DATA_DIR = resolve(import.meta.dirname, '../../data');

function readJsonDir<T>(dir: string, issues: Issue[]): T[] {
  if (!existsSync(dir)) return [];
  const out: T[] = [];
  for (const name of readdirSync(dir).sort()) {
    if (!name.endsWith('.json')) continue;
    try {
      out.push(JSON.parse(readFileSync(join(dir, name), 'utf8')) as T);
    } catch (err) {
      issues.push({ level: 'error', code: 'bad-file', message: `${dir}/${name} is not valid JSON: ${(err as Error).message}` });
    }
  }
  return out;
}

export function loadRawData(dataDir: string = DATA_DIR): {
  files: IndicatorFile[];
  patches: PatchFile[];
  issues: Issue[];
} {
  const issues: Issue[] = [];
  const files = readJsonDir<IndicatorFile>(join(dataDir, 'indicators'), issues);
  const patches = readJsonDir<PatchFile>(join(dataDir, 'patches'), issues);
  return { files, patches, issues };
}
