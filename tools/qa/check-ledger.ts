// Owner-request ledger check (docs/qa/OWNER-REQUESTS.md). Every row cites the tests that protect it as
// `path :: title`; this verifies that each cited file exists and still contains the cited title, so a deleted or
// renamed test cannot silently drop protection. It also checks ids, statuses and that "protected" cites a test.
//   pnpm qa:ledger
// Exits 1 on any problem.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const STATUSES = ['protected', 'weak', 'unprotected'] as const;
export type LedgerStatus = (typeof STATUSES)[number];

export interface LedgerRow {
  id: string;
  status: string;
  cites: { file: string; title: string }[];
}

export interface LedgerReport {
  rows: LedgerRow[];
  problems: string[];
}

/** Splits a table row on pipes. Cells may not contain a pipe. */
function cells(line: string): string[] {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
}

/**
 * Columns: id, request, from, code, protection, status, last checked. Rows are the lines that start with "| OR-".
 * `readFile` returns the text of a repo-relative file, or null when it does not exist.
 */
export function checkLedger(markdown: string, readFile: (path: string) => string | null): LedgerReport {
  const rows: LedgerRow[] = [];
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const line of markdown.split('\n')) {
    if (!/^\|\s*OR-\d+/.test(line)) continue;
    const c = cells(line);
    const id = c[0] ?? '';
    if (c.length !== 7) {
      problems.push(`${id}: expected 7 columns, found ${c.length}`);
      continue;
    }
    if (seen.has(id)) problems.push(`${id}: duplicate id`);
    seen.add(id);
    const status = (c[5] ?? '').split(/[\s:]/)[0] ?? '';
    if (!(STATUSES as readonly string[]).includes(status)) problems.push(`${id}: status "${c[5]}" must start with protected, weak or unprotected`);
    const cites: { file: string; title: string }[] = [];
    for (const m of (c[4] ?? '').matchAll(/`([^`]+?) :: ([^`]+)`/g)) cites.push({ file: m[1]!, title: m[2]! });
    if (status === 'protected' && cites.length === 0) problems.push(`${id}: protected but cites no test`);
    if (status === 'unprotected' && cites.length > 0) problems.push(`${id}: unprotected but cites a test`);
    for (const { file, title } of cites) {
      const text = readFile(file);
      if (text === null) problems.push(`${id}: ${file} does not exist`);
      else if (!text.includes(title)) problems.push(`${id}: ${file} has no test titled "${title}"`);
    }
    rows.push({ id, status, cites });
  }
  if (rows.length === 0) problems.push('no ledger rows found');
  return { rows, problems };
}

function main(): void {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const md = readFileSync(join(root, 'docs', 'qa', 'OWNER-REQUESTS.md'), 'utf8');
  const report = checkLedger(md, (p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : null));
  const count = (s: string): number => report.rows.filter((r) => r.status === s).length;
  process.stdout.write(`ledger: ${report.rows.length} rows (${count('protected')} protected, ${count('weak')} weak, ${count('unprotected')} unprotected)\n`);
  for (const p of report.problems) console.error(`  problem: ${p}`);
  if (report.problems.length > 0) process.exit(1);
  process.stdout.write('ledger: every cited test file and title exists\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
