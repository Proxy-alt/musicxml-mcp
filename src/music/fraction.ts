export function gcd(a: number, b: number): number {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a || 1;
}

export function lcm(a: number, b: number): number {
  return Math.abs(a * b) / gcd(a, b);
}

/** Immutable rational number; durations are measured in quarter notes. */
export class Frac {
  readonly n: number;
  readonly d: number;

  constructor(n: number, d = 1) {
    if (d === 0) throw new Error("Fraction with zero denominator");
    if (d < 0) {
      n = -n;
      d = -d;
    }
    const g = gcd(n, d);
    this.n = n / g;
    this.d = d / g;
  }

  static readonly ZERO = new Frac(0);

  add(o: Frac): Frac {
    return new Frac(this.n * o.d + o.n * this.d, this.d * o.d);
  }
  sub(o: Frac): Frac {
    return new Frac(this.n * o.d - o.n * this.d, this.d * o.d);
  }
  mul(o: Frac): Frac {
    return new Frac(this.n * o.n, this.d * o.d);
  }
  div(o: Frac): Frac {
    return new Frac(this.n * o.d, this.d * o.n);
  }
  cmp(o: Frac): number {
    return this.n * o.d - o.n * this.d;
  }
  eq(o: Frac): boolean {
    return this.cmp(o) === 0;
  }
  lt(o: Frac): boolean {
    return this.cmp(o) < 0;
  }
  gt(o: Frac): boolean {
    return this.cmp(o) > 0;
  }
  isZero(): boolean {
    return this.n === 0;
  }
  toNumber(): number {
    return this.n / this.d;
  }
  toString(): string {
    return this.d === 1 ? `${this.n}` : `${this.n}/${this.d}`;
  }
  /** Converts to an integer count of divisions; throws if not representable. */
  toDivisions(divisions: number): number {
    const v = (this.n * divisions) / this.d;
    if (!Number.isInteger(v)) throw new Error(`Duration ${this} not representable with divisions=${divisions}`);
    return v;
  }

  static fromNumber(x: number, maxDen = 1024): Frac {
    for (let d = 1; d <= maxDen; d++) {
      const n = Math.round(x * d);
      if (Math.abs(n / d - x) < 1e-9) return new Frac(n, d);
    }
    return new Frac(Math.round(x * maxDen), maxDen);
  }
}
