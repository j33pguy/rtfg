import { describe, expect, it } from 'vitest'
import { Display, SerialQueue, type DisplayBridge } from '../src/display'
import { HOME } from '../src/nav'
import { screenFor } from '../src/screens'
import { realPack } from './fixtures'

function fakeBridge(imageResult = 'success', opts: { create?: unknown; text?: boolean; rebuild?: boolean } = {}) {
  const log: string[] = []
  const images = [imageResult].flat()
  const bridge: DisplayBridge = {
    createStartUpPageContainer: async () => { log.push('create'); return 'create' in opts ? opts.create : 0 },
    rebuildPageContainer: async () => { log.push('rebuild'); return opts.rebuild ?? true },
    textContainerUpgrade: async (c) => { log.push(`text:${c.containerName}`); return opts.text ?? true },
    updateImageRawData: async (d) => { log.push(`image:${d.containerName}:${(d.imageData as number[]).length}`); return images.length > 1 ? images.shift()! : images[0] },
    shutDownPageContainer: async (m) => { log.push(`exit:${m}`); return true },
  }
  return { bridge, log }
}

const loaded = { pack: realPack, source: 'live' as const }
const home = screenFor(loaded, HOME)
const card = (entry: number) => screenFor(loaded, { screen: 'card', cat: 0, entry })
const cat = screenFor(loaded, { screen: 'category', cat: 0, page: 0 })

describe('Display', () => {
  it('creates once, sends the logo after the page exists, rebuilds on layout change', async () => {
    const { bridge, log } = fakeBridge()
    const d = new Display(bridge, async () => [1, 2, 3])
    await d.show(home, true)
    await d.show(cat)
    await d.show(home)
    expect(log).toEqual(['create', 'image:logo:3', 'rebuild', 'rebuild', 'image:logo:3'])
  })

  it('card to card is a text upgrade, not a rebuild', async () => {
    const { bridge, log } = fakeBridge()
    const d = new Display(bridge, async () => [])
    await d.show(card(0))
    await d.show(card(1))
    expect(log).toEqual(['create', 'text:card'])
  })

  it('force rebuilds an unchanged screen (foreground)', async () => {
    const { bridge, log } = fakeBridge()
    const d = new Display(bridge, async () => [])
    await d.show(card(0))
    await d.show(card(0), true)
    expect(log).toEqual(['create', 'rebuild'])
  })

  it('logs a rejected image instead of throwing, and retries it on the next draw', async () => {
    const { bridge, log } = fakeBridge(['sendFailed', 'success'] as never)
    const msgs: string[] = []
    const d = new Display(bridge, async () => [1], (m) => msgs.push(m))
    await d.show(home)
    expect(msgs).toEqual(['image logo: Error: sendFailed'])
    await d.show(home) // same screen: no rebuild, but the missing logo is sent again
    expect(log).toEqual(['create', 'image:logo:1', 'image:logo:1'])
  })

  it('a logo that fails to load does not break the page', async () => {
    const { bridge, log } = fakeBridge()
    const msgs: string[] = []
    await new Display(bridge, async () => { throw new Error('404') }, (m) => msgs.push(m)).show(home)
    expect(log).toEqual(['create'])
    expect(msgs).toEqual(['image logo: Error: 404'])
  })

  it('create accepts 0 or an omitted result', async () => {
    for (const create of [0, undefined]) {
      const { bridge, log } = fakeBridge('success', { create })
      const d = new Display(bridge, async () => [])
      await d.show(card(0))
      await d.show(card(1))
      expect(log).toEqual(['create', 'text:card'])
    }
  })

  it('a refused create (page already exists after a reload) falls back to rebuild', async () => {
    const { bridge, log } = fakeBridge('success', { create: 1 })
    const d = new Display(bridge, async () => [])
    await d.show(card(0))
    await d.show(card(1))
    expect(log).toEqual(['create', 'rebuild', 'text:card'])
  })

  it('a refused create with a failing rebuild throws and tries create again next time', async () => {
    const { bridge, log } = fakeBridge('success', { create: 3, rebuild: false })
    const d = new Display(bridge, async () => [])
    await expect(d.show(card(0))).rejects.toThrow('createStartUpPageContainer failed: 3, rebuild failed too')
    await expect(d.show(card(0))).rejects.toThrow()
    expect(log).toEqual(['create', 'rebuild', 'create', 'rebuild'])
  })

  it('a failed text upgrade throws and forces a rebuild next time', async () => {
    const f = fakeBridge('success', { text: false })
    const d = new Display(f.bridge, async () => [])
    await d.show(card(0))
    await expect(d.show(card(1))).rejects.toThrow('textContainerUpgrade card returned false')
    await d.show(card(1))
    expect(f.log).toEqual(['create', 'text:card', 'rebuild'])
  })

  it('a failed rebuild forces a rebuild next time even for a text-only change', async () => {
    const f = fakeBridge('success', { rebuild: false })
    const d = new Display(f.bridge, async () => [])
    await d.show(cat)
    await expect(d.show(card(0))).rejects.toThrow('rebuildPageContainer returned false')
    await expect(d.show(card(1))).rejects.toThrow()
    expect(f.log).toEqual(['create', 'rebuild', 'rebuild'])
  })

  it('exit dialog uses exitMode 1', async () => {
    const { bridge, log } = fakeBridge()
    await new Display(bridge, async () => []).exitDialog()
    expect(log).toEqual(['exit:1'])
  })
})

describe('SerialQueue', () => {
  it('runs calls one at a time in order', async () => {
    const q = new SerialQueue()
    const order: string[] = []
    let active = 0
    const job = (name: string, ms: number) => q.run(name, async () => {
      active++
      expect(active).toBe(1)
      await new Promise((r) => setTimeout(r, ms))
      order.push(name)
      active--
    })
    await Promise.all([job('a', 20), job('b', 1), job('c', 5)])
    expect(order).toEqual(['a', 'b', 'c'])
  })

  it('times out a hung call and keeps going after the settle cap', async () => {
    const q = new SerialQueue(30)
    await expect(q.run('hang', () => new Promise(() => {}), 10)).rejects.toThrow('hang timed out')
    await expect(q.run('next', async () => 'ok')).resolves.toBe('ok')
  })

  it('a timed-out call that lands late still finishes before the next call starts', async () => {
    const q = new SerialQueue(1000)
    const order: string[] = []
    const slow = q.run('slow', () => new Promise<void>((r) => setTimeout(() => { order.push('slow done'); r() }, 40)), 10)
    const next = q.run('next', async () => { order.push('next start') })
    await expect(slow).rejects.toThrow('slow timed out')
    await next
    expect(order).toEqual(['slow done', 'next start'])
  })
})
