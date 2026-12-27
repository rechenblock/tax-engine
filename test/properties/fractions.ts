/* Test-only: exact numbers, so that a second calculation has no rounding at all. */

const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? (a < 0n ? -a : a) : gcd(b, a % b));

export class Fraction {
  readonly n: bigint;
  readonly d: bigint;

  constructor(n: bigint, d = 1n) {
    const k = gcd(n, d) * (d < 0n ? -1n : 1n);
    this.n = n / k;
    this.d = d / k;
  }

  plus(x: Fraction) {
    return new Fraction(this.n * x.d + x.n * this.d, this.d * x.d);
  }
  minus(x: Fraction) {
    return new Fraction(this.n * x.d - x.n * this.d, this.d * x.d);
  }
  times(x: Fraction) {
    return new Fraction(this.n * x.n, this.d * x.d);
  }
  over(x: Fraction) {
    return new Fraction(this.n * x.d, this.d * x.n);
  }
  lessThan(x: Fraction) {
    return this.n * x.d < x.n * this.d;
  }

  floor(): bigint {
    return this.n / this.d - (this.n < 0n && this.n % this.d !== 0n ? 1n : 0n);
  }
  ceil(): bigint {
    return -new Fraction(-this.n, this.d).floor();
  }

  /** With `places` decimals, half away from zero, without zeros at the end. */
  toFixed(places: number): string {
    const scale = 10n ** BigInt(places);
    const [n, sign] = this.n < 0n ? [-this.n, '-'] : [this.n, ''];
    const digits = String((2n * n * scale + this.d) / (2n * this.d)).padStart(places + 1, '0');
    const text = `${digits.slice(0, digits.length - places)}.${digits.slice(digits.length - places)}`.replace(/\.?0+$/, '');
    return text === '0' ? '0' : sign + text;
  }
}

export const ZERO = new Fraction(0n);
