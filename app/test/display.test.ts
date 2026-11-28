import { describe, expect, it } from 'vitest'
import { Display, SerialQueue, type DisplayBridge } from '../src/display'
import { HOME } from '../src/nav'
import { screenFor } from '../src/screens'
import { realPack } from './fixtures'

function fakeBridge(imageResult = 'success') {
  const log: string[] = []
  const bridge: DisplayBridge = {
    createStartUpPageContainer: async () => { log.push('create'); return 0 },
    rebuildPageContainer: async () => { log.push('rebuild'); return true },
    textContainerUpgrade: async (c) => { log.push(`text:${c.containerName}`); return true },
    updateImageRawData: async (d) => { log.push(`image:${d.containerName}:${(d.imageData as number[]).length}`); return imageResult },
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

  it('logs a rejected image instead of throwing', async () => {
    const { bridge } = fakeBridge('imageSizeInvalid')
    const msgs: string[] = []
    await new Display(bridge, async () => [1], (m) => msgs.push(m)).show(home)
    expect(msgs).toEqual(['image logo: imageSizeInvalid'])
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

  it('times out a hung call and keeps going', async () => {
    const q = new SerialQueue()
    await expect(q.run('hang', () => new Promise(() => {}), 10)).rejects.toThrow('hang timed out')
    await expect(q.run('next', async () => 'ok')).resolves.toBe('ok')
  })
})
