import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ClauseOp, SeedFile } from '../../src/engine/contracts';

const VALID_OPS = new Set<ClauseOp>(['<=', '<', '>=', '>', '==', '!=']);
const seedPath = resolve(process.cwd(), 'seed/demo-data.json');
const seed = JSON.parse(readFileSync(seedPath, 'utf-8')) as SeedFile;

describe('seed/demo-data.json schema invariants', () => {
  it('has schemaVersion 1 and 5 distinct scenarios', () => {
    expect(seed.schemaVersion).toBe(1);
    expect(seed.scenarios.length).toBe(5);
    const ids = seed.scenarios.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(['FIN-408', 'SUP-219', 'HR-088', 'MKT-114', 'OPS-307']);
  });

  it('uses valid clause operators, existing approval policy versions, and declared escalation grants', () => {
    for (const scenario of seed.scenarios) {
      expect(scenario.policy.versions.length).toBeGreaterThan(0);
      const versionNums = new Set(scenario.policy.versions.map((v) => v.version));

      for (const approval of scenario.request.approvals) {
        expect(versionNums.has(approval.policyVersion)).toBe(true);
      }

      for (const ver of scenario.policy.versions) {
        for (const clause of ver.clauses) {
          expect(VALID_OPS.has(clause.op)).toBe(true);
          if (clause.escalation) {
            const grantKey = `D+:${clause.escalation}`;
            expect(scenario.policy.capabilityGrants[grantKey]).toBeDefined();
            expect(scenario.policy.capabilityGrants[grantKey].length).toBeGreaterThan(0);
          }
        }
      }
    }
  });
});
