import { describe, expect, it } from 'vitest';
import { checkLedger } from './check-ledger.ts';

const files: Record<string, string> = { 'a/x.test.ts': "it('does the thing', () => {})\nit('does another', () => {})" };
const read = (p: string): string | null => files[p] ?? null;
const row = (id: string, cite: string, status: string): string => `| ${id} | request | R1 | src/x.ts | ${cite} | ${status} | 2026-12-02 pass |`;

describe('checkLedger', () => {
  it('accepts rows whose cited test file and title exist', () => {
    const r = checkLedger(row('OR-001', '`a/x.test.ts :: does the thing`; `a/x.test.ts :: does another`', 'protected'), read);
    expect(r.problems).toEqual([]);
    expect(r.rows[0]?.cites).toHaveLength(2);
  });
  it('flags a deleted file and a renamed test', () => {
    const r = checkLedger([row('OR-001', '`a/gone.test.ts :: x`', 'protected'), row('OR-002', '`a/x.test.ts :: renamed`', 'weak: partly')].join('\n'), read);
    expect(r.problems).toEqual(['OR-001: a/gone.test.ts does not exist', 'OR-002: a/x.test.ts has no test titled "renamed"']);
  });
  it('flags a protected row with no test, an unprotected row with one, a bad status, a duplicate id and a short row', () => {
    const md = [row('OR-001', 'none', 'protected'), row('OR-002', '`a/x.test.ts :: does the thing`', 'unprotected'), row('OR-003', 'none', 'maybe'), row('OR-003', 'none', 'unprotected'), '| OR-004 | only | three |'].join('\n');
    expect(checkLedger(md, read).problems).toEqual([
      'OR-001: protected but cites no test',
      'OR-002: unprotected but cites a test',
      'OR-003: status "maybe" must start with protected, weak or unprotected',
      'OR-003: duplicate id',
      'OR-004: expected 7 columns, found 3',
    ]);
  });
  it('fails when the file holds no rows', () => {
    expect(checkLedger('# nothing', read).problems).toEqual(['no ledger rows found']);
  });
});
