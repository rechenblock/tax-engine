/** A number nobody would guess, so that amounts cannot be traced back: 0.21 … 2.99, but not 1.00, which would hide nothing. */
export function randomFactor(): string {
  const steps = 278;
  // the 65,536 numbers are no multiple of 278: those above the last whole one are drawn again, or small factors would come more often
  for (;;) {
    const [n = 0] = crypto.getRandomValues(new Uint16Array(1));
    if (n >= 65_536 - (65_536 % steps)) continue;
    const hundredths = 21 + (n % steps);
    return ((hundredths < 100 ? hundredths : hundredths + 1) / 100).toFixed(2);
  }
}
