import type { ScoreDoc } from "../model/score.js";
import { emitScore } from "./emit.js";
import type { Warning } from "./ir.js";
import { resolveScore, type ResolvedScore } from "./resolve.js";

export interface CompileResult {
  xml: string;
  warnings: Warning[];
  resolved: ResolvedScore;
}

export function compileScore(doc: ScoreDoc): CompileResult {
  const resolved = resolveScore(doc);
  const xml = emitScore(resolved);
  return { xml, warnings: resolved.warnings, resolved };
}

export function formatWarnings(warnings: Warning[], limit = 60): string {
  if (!warnings.length) return "No problems found.";
  const order = { error: 0, warning: 1, info: 2 };
  const sorted = [...warnings].sort((a, b) => order[a.level] - order[b.level]);
  const lines = sorted.slice(0, limit).map((w) => `${w.level.toUpperCase()} ${w.where}: ${w.message}`);
  if (sorted.length > limit) lines.push(`... and ${sorted.length - limit} more`);
  return lines.join("\n");
}

export { InputError } from "./events.js";
