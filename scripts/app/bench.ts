// Bench regenerator: replays every seed scenario K times through the kernel.
//   npm run bench            -> writes docs/assets/bench.json
//   npm run bench -- --check -> re-runs, fails if verdicts or N/N differ from the committed artifact
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { SeedFile } from "../../src/engine/contracts";
import { verify } from "../../src/engine/index";

const K = 200;
const OUT = resolve(process.cwd(), "docs/assets/bench.json");
const seed = JSON.parse(
  readFileSync(resolve(process.cwd(), "seed/demo-data.json"), "utf-8"),
) as SeedFile;

const pct = (sorted: number[], p: number) =>
  sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
const round = (n: number) => Number(n.toFixed(3));

const scenarios: Record<
  string,
  { expected: string; verdicts: Record<string, number>; reproduced: boolean }
> = {};
const all: number[] = [];
let ok = 0;
for (const s of seed.scenarios) {
  const verdicts: Record<string, number> = {};
  for (let i = 0; i < K; i++) {
    const t0 = performance.now();
    const r = await verify(s.request, s.policy, { fallbackUsed: true });
    all.push(performance.now() - t0);
    verdicts[r.verdict] = (verdicts[r.verdict] ?? 0) + 1;
  }
  const reproduced = verdicts[s.expectedVerdict] === K;
  if (reproduced) ok++;
  scenarios[s.id] = { expected: s.expectedVerdict, verdicts, reproduced };
}
all.sort((a, b) => a - b);
const result = {
  generatedAt: new Date().toISOString(),
  node: process.version,
  runsPerScenario: K,
  reproduced: `${ok}/${seed.scenarios.length}`,
  scenarios,
  latencyMs: { p50: round(pct(all, 50)), p95: round(pct(all, 95)) },
};

if (process.argv.includes("--check")) {
  if (!existsSync(OUT)) {
    console.error(`bench --check: ${OUT} missing; run npm run bench first`);
    process.exit(1);
  }
  const committed = JSON.parse(readFileSync(OUT, "utf-8")) as typeof result;
  const same =
    committed.reproduced === result.reproduced &&
    JSON.stringify(committed.scenarios) === JSON.stringify(result.scenarios);
  console.log(
    `bench --check: reproduced ${result.reproduced} (committed ${committed.reproduced}); ` +
      `fresh latency p50=${result.latencyMs.p50}ms p95=${result.latencyMs.p95}ms on ${result.node}`,
  );
  if (!same) {
    console.error("bench --check: FAIL — verdicts differ from docs/assets/bench.json");
    process.exit(1);
  }
  process.exit(ok === seed.scenarios.length ? 0 : 1);
}

writeFileSync(OUT, JSON.stringify(result, null, 2) + "\n");
console.log(
  `bench: wrote ${OUT} (reproduced ${result.reproduced}, p50=${result.latencyMs.p50}ms p95=${result.latencyMs.p95}ms)`,
);
