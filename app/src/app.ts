/**
 * The app controller: navigation state + current pack + display. No globals, so tests can drive it.
 *
 * A newer pack fetched while you are deep in a category waits until you are back on Home,
 * so the list under your cursor never changes.
 */
import type { AppEvent } from './input'
import { HOME, clampState, reduce, type State } from './nav'
import { shouldReplace, type LoadedPack } from './pack'
import { screenFor, type Screen } from './screens'

export interface Screens {
  show(screen: Screen, force?: boolean): Promise<void>
  exitDialog(): Promise<boolean>
}

export class App {
  private state: State = HOME
  private pending: LoadedPack | null = null
  private busy: Promise<void> = Promise.resolve()

  constructor(
    private loaded: LoadedPack,
    private readonly display: Screens,
    private readonly refresh: () => Promise<LoadedPack>,
    private readonly log: (msg: string) => void = () => {},
  ) {}

  get current(): { state: State; loaded: LoadedPack } {
    return { state: this.state, loaded: this.loaded }
  }

  start(): Promise<void> {
    return this.serial(async () => {
      await this.render(true)
    })
  }

  /** Inputs are handled one at a time, in order. */
  handle(ev: AppEvent): Promise<void> {
    return this.serial(() => this.apply(ev))
  }

  /** Fetches the pack; shows it now on Home, or holds it until the next return to Home. */
  update(): Promise<void> {
    return this.refresh()
      .then((next) => this.serial(async () => {
        if (!shouldReplace(this.pending ?? this.loaded, next)) return
        // The latest fetch matches what is showing: drop any older held pack.
        this.pending = shouldReplace(this.loaded, next) ? next : null
        if (this.state.screen === 'home') await this.applyPending()
      }))
      .catch((e) => this.log(`refresh failed: ${String(e)}`))
  }

  private serial(fn: () => Promise<void>): Promise<void> {
    const run = this.busy.then(fn)
    this.busy = run.catch((e) => this.log(`error: ${String(e)}`))
    return run
  }

  private async apply(ev: AppEvent): Promise<void> {
    if (ev.kind === 'background') return
    if (ev.kind === 'foreground') {
      await this.render(true)
      void this.update()
      return
    }
    const step = reduce(this.loaded.pack, this.state, ev)
    if (step.effect === 'exit') {
      await this.display.exitDialog()
      return
    }
    if (step.effect === 'none') return
    this.state = step.state
    if (this.state.screen === 'home' && this.pending) {
      await this.applyPending()
      return
    }
    await this.render(false)
  }

  private async applyPending(): Promise<void> {
    if (!this.pending) return
    this.loaded = this.pending
    this.pending = null
    this.state = clampState(this.loaded.pack, this.state)
    await this.render(false)
  }

  /**
   * Draws the current state. On failure it tries once more with a full rebuild, so what the
   * glasses show matches `state` again before the next tap is interpreted against it.
   */
  private async render(force: boolean): Promise<void> {
    try {
      await this.display.show(screenFor(this.loaded, this.state), force)
    } catch (e) {
      this.log(`render failed, retrying: ${String(e)}`)
      await this.display.show(screenFor(this.loaded, this.state), true)
    }
  }
}
