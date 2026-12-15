/** One Euro filter. `t` is in seconds. */
export class OneEuro {
  private x = 0
  private dx = 0
  private t = 0
  private ready = false

  constructor(
    private minCutoff = 1.5,
    private beta = 0.04,
    private dCutoff = 1,
  ) {}

  filter(value: number, t: number) {
    if (!this.ready) {
      this.ready = true
      this.x = value
      this.t = t
      return value
    }
    const dt = Math.max(1e-3, t - this.t)
    this.t = t
    const dx = (value - this.x) / dt
    const aD = alpha(this.dCutoff, dt)
    this.dx = aD * dx + (1 - aD) * this.dx
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx)
    const a = alpha(cutoff, dt)
    this.x = a * value + (1 - a) * this.x
    return this.x
  }

  reset() {
    this.ready = false
  }
}

function alpha(cutoff: number, dt: number) {
  const tau = 1 / (2 * Math.PI * cutoff)
  return 1 / (1 + tau / dt)
}
