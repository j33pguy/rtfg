import { describe, expect, it } from 'vitest'
import { App, type Screens } from '../src/app'
import type { LoadedPack } from '../src/pack'
import type { Screen } from '../src/screens'
import { realPack, testPack } from './fixtures'

function fakeDisplay() {
  const shown: { screen: Screen; force: boolean }[] = []
  let exits = 0
  const display: Screens = {
    show: async (screen, force = false) => { shown.push({ screen, force }) },
    exitDialog: async () => { exits++; return true },
  }
  return { display, shown, exits: () => exits }
}

const cached: LoadedPack = { pack: testPack, source: 'cached' }
const liveNew: LoadedPack = { pack: realPack, source: 'live' }

describe('App', () => {
  it('start draws Home with a full create/rebuild', async () => {
    const f = fakeDisplay()
    await new App(cached, f.display, async () => cached).start()
    expect(f.shown).toHaveLength(1)
    expect(f.shown[0]).toMatchObject({ force: true, screen: { key: 'home' } })
  })

  it('double tap on Home opens the exit dialog and does not redraw', async () => {
    const f = fakeDisplay()
    const app = new App(cached, f.display, async () => cached)
    await app.start()
    await app.handle({ kind: 'double' })
    expect(f.exits()).toBe(1)
    expect(f.shown).toHaveLength(1)
  })

  it('tap, swipe, back flow', async () => {
    const f = fakeDisplay()
    const app = new App(cached, f.display, async () => cached)
    await app.start()
    await app.handle({ kind: 'tap', index: 0 })
    await app.handle({ kind: 'tap', index: 1 })
    await app.handle({ kind: 'next' })
    expect(app.current.state).toEqual({ screen: 'card', cat: 0, entry: 1 })
    await app.handle({ kind: 'double' })
    expect(app.current.state).toEqual({ screen: 'category', cat: 0, page: 0 })
    expect(f.shown.map((s) => s.screen.key)).toEqual(['home', 'category', 'card', 'card', 'category'])
  })

  it('applies a live pack immediately on Home', async () => {
    const f = fakeDisplay()
    const app = new App(cached, f.display, async () => liveNew)
    await app.start()
    await app.update()
    expect(app.current.loaded).toBe(liveNew)
    expect(f.shown).toHaveLength(2)
  })

  it('holds a live pack while browsing, applies it on return to Home', async () => {
    const f = fakeDisplay()
    const app = new App(cached, f.display, async () => liveNew)
    await app.start()
    await app.handle({ kind: 'tap', index: 1 })
    await app.update()
    expect(app.current.loaded).toBe(cached)
    await app.handle({ kind: 'tap', index: 0 }) // "< Back"
    expect(app.current.state).toEqual({ screen: 'home' })
    expect(app.current.loaded).toBe(liveNew)
  })

  it('foreground redraws with force and refreshes the pack', async () => {
    const f = fakeDisplay()
    let refreshes = 0
    const app = new App(cached, f.display, async () => { refreshes++; return cached })
    await app.start()
    await app.handle({ kind: 'foreground' })
    await new Promise((r) => setTimeout(r, 0))
    expect(f.shown[f.shown.length - 1].force).toBe(true)
    expect(refreshes).toBe(1)
  })

  it('a failed render is retried once with a full rebuild', async () => {
    const f = fakeDisplay()
    let fail = 1
    const display: Screens = {
      show: async (screen, force = false) => {
        if (fail-- > 0) throw new Error('ble')
        f.shown.push({ screen, force })
      },
      exitDialog: f.display.exitDialog,
    }
    const app = new App(cached, display, async () => cached)
    await app.start()
    expect(f.shown).toEqual([expect.objectContaining({ force: true, screen: expect.objectContaining({ key: 'home' }) })])
  })

  it('a refetch that matches what is showing drops an older held pack', async () => {
    const f = fakeDisplay()
    const first: LoadedPack = { pack: testPack, source: 'live' }
    let next: LoadedPack = liveNew
    const app = new App(first, f.display, async () => next)
    await app.start()
    await app.handle({ kind: 'tap', index: 1 })
    await app.update() // liveNew held
    next = { pack: testPack, source: 'live' }
    await app.update() // repo back at testPack
    await app.handle({ kind: 'tap', index: 0 }) // back to Home
    expect(app.current.loaded.pack).toBe(testPack)
  })

  it('a live fetch of the same version clears the cached marker', async () => {
    const f = fakeDisplay()
    const app = new App(cached, f.display, async () => ({ pack: testPack, source: 'live' }))
    await app.start()
    await app.update()
    expect(app.current.loaded.source).toBe('live')
  })

  it('a failing refresh keeps the current pack', async () => {
    const f = fakeDisplay()
    const app = new App(cached, f.display, async () => { throw new Error('offline') })
    await app.start()
    await app.update()
    expect(app.current.loaded).toBe(cached)
  })
})
