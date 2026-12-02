import type { GlobalMeasureSpec, GroupSpec, MetaSpec, PartMeasureSpec, PartSpec, SettingsSpec } from "./schema.js";

export interface PartDoc extends PartSpec {
  id: string;
  measures: (PartMeasureSpec | null)[];
}

export interface ScoreDoc {
  id: string;
  meta: MetaSpec;
  settings: SettingsSpec;
  parts: PartDoc[];
  /** Score-wide measure properties keyed by 1-based measure index. */
  global: Record<string, GlobalMeasureSpec>;
  groups: GroupSpec[];
  /** Explicit measure count (at least this many measures are exported). */
  measureCount: number;
  createdAt: string;
  updatedAt: string;
}

export function totalMeasures(doc: ScoreDoc): number {
  let n = doc.measureCount;
  for (const p of doc.parts) n = Math.max(n, p.measures.length);
  for (const k of Object.keys(doc.global)) n = Math.max(n, Number(k));
  return Math.max(n, 1);
}
