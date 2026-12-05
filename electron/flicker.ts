import type { FlickerState } from '../src/types'

export class FlickerFinder {
  private baseline?: number[]
  private changed: boolean[] = []
  private current: number[] = []

  start(values: number[]) {
    if (!values.length) throw new Error('Wait for live DMX data before starting Flicker Finder')
    this.baseline = [...values]
    this.current = [...values]
    this.changed = values.map(() => false)
  }
  stop() { this.baseline = undefined; this.changed = []; this.current = [] }
  update(values: number[]) {
    if (!this.baseline) return
    this.current = [...values]
    for (let i = 0; i < values.length; i++) {
      if (this.baseline[i] === undefined) {
        this.baseline[i] = values[i]
        this.changed[i] = false
      } else if (values[i] !== this.baseline[i]) this.changed[i] = true
    }
  }
  state(): FlickerState[] | undefined {
    if (!this.baseline) return
    return this.current.map((value, i) => value > this.baseline![i] ? 'higher' : value < this.baseline![i] ? 'lower' : this.changed[i] ? 'returned' : 'unchanged')
  }
}
