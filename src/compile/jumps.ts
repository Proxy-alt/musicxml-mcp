import type { GlobalMeasureSpec } from "../model/schema.js";

const BACK_JUMP = /d\.? ?c\.?|da capo|d\.? ?s\.?|dal segno/;
const AFTER_JUMP = /^(to coda|al coda|fine)$/;

const norm = (t: string) => t.toLowerCase().replace(/\s+/g, " ").trim();

interface Span {
  end: number;
  numbers: number[];
}

/** Volta brackets by start measure, from ending specs (same forms emit accepts). */
function endingSpans(specs: (GlobalMeasureSpec | undefined)[]): Map<number, Span> {
  const spans = new Map<number, Span>();
  let open: { start: number; numbers: number[] } | undefined;
  specs.forEach((s, i) => {
    if (s?.ending === undefined) return;
    const e = typeof s.ending === "string" ? { number: s.ending, type: "start-stop" } : s.ending;
    const numbers = e.number
      .split(/[,\s]+/)
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0);
    if (e.type.startsWith("start")) open = { start: i, numbers };
    if (open && (e.type.endsWith("stop") || e.type.endsWith("discontinue"))) {
      spans.set(open.start, { end: i, numbers: open.numbers });
      open = undefined;
    }
  });
  return spans;
}

/**
 * MusicXML players take a D.S./D.C. the first time its measure is reached and a To Coda (or Fine) the
 * second time, unless <sound time-only> says otherwise. Inside repeats those measures are reached more
 * often before the D.S./D.C. is taken (a To Coda in a repeated head would fire on the repeat and skip
 * everything up to the coda), so walk the form up to the first D.S./D.C. and return the pass on which
 * each jump should fire, for the measures (0-based) where that differs from the default.
 */
export function jumpTimeOnly(specs: (GlobalMeasureSpec | undefined)[]): Map<number, string> {
  const out = new Map<number, string>();
  const n = specs.length;
  const spans = endingSpans(specs);
  const spanEnds = new Set([...spans.values()].map((s) => s.end));
  const visits = new Array<number>(n).fill(0);
  let i = 0;
  let sectionStart = 0;
  let pass = 1;
  let returning = false;
  for (let steps = 0; i < n && steps < n * 50; steps++) {
    const s = specs[i];
    if (s?.repeatStart && !returning) {
      sectionStart = i;
      pass = 1;
    }
    returning = false;
    const span = spans.get(i);
    if (span && !span.numbers.includes(pass)) {
      i = span.end + 1;
      continue;
    }
    visits[i]++;
    // A repeat ending in this measure is taken before a D.S./D.C. printed on it.
    if (s?.repeatEnd) {
      const times = s.repeatEnd === true ? 2 : s.repeatEnd;
      if (pass < times) {
        pass++;
        i = sectionStart;
        returning = true;
        continue;
      }
    }
    if (s?.jump && BACK_JUMP.test(norm(s.jump))) {
      if (visits[i] !== 1) out.set(i, String(visits[i]));
      specs.forEach((t, k) => {
        if (t?.jump && AFTER_JUMP.test(norm(t.jump)) && visits[k] + 1 !== 2) out.set(k, String(visits[k] + 1));
      });
      return out;
    }
    // Leaving a finished repeat (or its last ending): later repeats start fresh.
    if (s?.repeatEnd || spanEnds.has(i)) {
      pass = 1;
      sectionStart = i + 1;
    }
    i++;
  }
  return out;
}

/** Volta brackets that stop without starting, or never stop (1-based measure numbers). */
export function endingProblems(specs: (GlobalMeasureSpec | undefined)[]): { measure: number; message: string }[] {
  const out: { measure: number; message: string }[] = [];
  let open: { measure: number; number: string } | undefined;
  specs.forEach((s, i) => {
    if (s?.ending === undefined) return;
    const e = typeof s.ending === "string" ? { number: s.ending, type: "start-stop" } : s.ending;
    if (e.type.startsWith("start")) {
      if (open) out.push({ measure: open.measure, message: `ending ${open.number} is never stopped before ending ${e.number} starts` });
      open = { measure: i + 1, number: e.number };
    }
    if (e.type.endsWith("stop") || e.type.endsWith("discontinue")) {
      if (!open) out.push({ measure: i + 1, message: `ending ${e.number} ${e.type} has no start; use type "start-${e.type}" for a one-measure ending` });
      open = undefined;
    }
  });
  if (open) out.push({ measure: open.measure, message: `ending ${open.number} is never stopped` });
  return out;
}

const TO_CODA = /^(to coda|al coda)$/;
const FINE = /^fine$/;

export interface PlayOrder {
  /** 0-based measure indices in performance order. */
  order: number[];
  problems: string[];
}

/**
 * The order measures are performed in: repeats (with endings), then a D.S./D.C. (repeats are not
 * retaken afterwards and only the last ending is played), then To Coda or Fine.
 */
export function playOrder(specs: (GlobalMeasureSpec | undefined)[]): PlayOrder {
  const n = specs.length;
  const spans = endingSpans(specs);
  const spanEnds = new Set([...spans.values()].map((s) => s.end));
  const lastEnding = (s: Span) => !spans.has(s.end + 1);
  const problems: string[] = [];
  const order: number[] = [];
  let i = 0;
  let sectionStart = 0;
  let pass = 1;
  let returning = false;
  let jumped = false;
  for (let steps = 0; i < n; steps++) {
    if (steps > n * 50) {
      problems.push("the form never ends (check repeats and jumps)");
      break;
    }
    const s = specs[i];
    if (s?.repeatStart && !returning && !jumped) {
      sectionStart = i;
      pass = 1;
    }
    returning = false;
    const span = spans.get(i);
    if (span && (jumped ? !lastEnding(span) : !span.numbers.includes(pass))) {
      i = span.end + 1;
      continue;
    }
    order.push(i);
    const jump = s?.jump ? norm(s.jump) : undefined;
    if (!jumped && s?.repeatEnd) {
      const times = s.repeatEnd === true ? 2 : s.repeatEnd;
      if (pass < times) {
        pass++;
        i = sectionStart;
        returning = true;
        continue;
      }
    }
    if (!jumped && jump && BACK_JUMP.test(jump)) {
      jumped = true;
      if (/d\.? ?c\.?|da capo/.test(jump)) i = 0;
      else {
        const segno = specs.findIndex((t) => t?.segno);
        if (segno < 0) {
          problems.push(`m.${i + 1}: "${s!.jump}" but no measure has a segno`);
          break;
        }
        i = segno;
      }
      continue;
    }
    if (jumped && jump && TO_CODA.test(jump)) {
      const coda = specs.findIndex((t, k) => k > i && t?.coda);
      if (coda < 0) {
        problems.push(`m.${i + 1}: "${s!.jump}" but no coda sign after it`);
        break;
      }
      i = coda;
      continue;
    }
    if (jumped && jump && FINE.test(jump)) break;
    if (!jumped && (s?.repeatEnd || spanEnds.has(i))) {
      pass = 1;
      sectionStart = i + 1;
    }
    i++;
  }
  const hasBack = specs.some((t) => t?.jump && BACK_JUMP.test(norm(t.jump)));
  specs.forEach((t, k) => {
    if (!t?.jump) return;
    const j = norm(t.jump);
    if (!hasBack && (TO_CODA.test(j) || FINE.test(j))) problems.push(`m.${k + 1}: "${t.jump}" has no D.S./D.C. to follow, so it is never taken`);
  });
  return { order, problems };
}

/** "1-14, 7-12, 15-104, 7-12, 105-110" (1-based positions). */
export function formatOrder(order: number[]): string {
  const runs: string[] = [];
  let start = -1;
  let prev = -2;
  const flush = () => start >= 0 && runs.push(start === prev ? `${start + 1}` : `${start + 1}-${prev + 1}`);
  for (const i of order) {
    if (i === prev + 1) prev = i;
    else {
      flush();
      start = prev = i;
    }
  }
  flush();
  return runs.join(", ");
}
