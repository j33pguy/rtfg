/**
 * Sends screens to the glasses. All bridge calls go through one serial queue with a timeout:
 * concurrent calls over BLE are unsafe, and a flaky hop can hang for ~30 s.
 *
 * First screen: createStartUpPageContainer. Layout change: rebuildPageContainer, then the logo
 * (image containers start empty). Same layout, new text (card to card): textContainerUpgrade.
 */
import {
  CreateStartUpPageContainer,
  ImageContainerProperty,
  ImageRawDataUpdate,
  ListContainerProperty,
  ListItemContainerProperty,
  RebuildPageContainer,
  TextContainerProperty,
  TextContainerUpgrade,
} from '@evenrealities/even_hub_sdk'
import type { ContainerSpec, Screen } from './screens'

export const CALL_TIMEOUT_MS = 5000
export const IMAGE_TIMEOUT_MS = 10000

/** The bridge methods this app uses (a subset of EvenAppBridge, so tests can fake it). */
export interface DisplayBridge {
  createStartUpPageContainer(c: CreateStartUpPageContainer): Promise<unknown>
  rebuildPageContainer(c: RebuildPageContainer): Promise<boolean>
  textContainerUpgrade(c: TextContainerUpgrade): Promise<boolean>
  updateImageRawData(d: ImageRawDataUpdate): Promise<unknown>
  shutDownPageContainer(exitMode?: number): Promise<boolean>
}

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} timed out after ${ms} ms`)), ms)
  })
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer))
}

export class SerialQueue {
  private tail: Promise<unknown> = Promise.resolve()

  run<T>(what: string, fn: () => Promise<T>, ms = CALL_TIMEOUT_MS): Promise<T> {
    const next = this.tail.then(() => withTimeout(fn(), ms, what))
    this.tail = next.catch(() => undefined)
    return next
  }
}

export function toContainers(specs: readonly ContainerSpec[]) {
  const textObject: TextContainerProperty[] = []
  const listObject: ListContainerProperty[] = []
  const imageObject: ImageContainerProperty[] = []
  for (const s of specs) {
    const box = { xPosition: s.x, yPosition: s.y, width: s.w, height: s.h, containerID: s.id, containerName: s.name }
    if (s.kind === 'text') {
      textObject.push(new TextContainerProperty({
        ...box, content: s.content, isEventCapture: s.capture ? 1 : 0, paddingLength: s.padding ?? 4,
        ...(s.color !== undefined ? { textColor: s.color } : {}),
      }))
    } else if (s.kind === 'list') {
      listObject.push(new ListContainerProperty({
        ...box, isEventCapture: s.capture ? 1 : 0, paddingLength: 4,
        itemContainer: new ListItemContainerProperty({
          itemCount: s.items.length, itemWidth: s.w - 8, isItemSelectBorderEn: 1, itemName: [...s.items],
        }),
      }))
    } else {
      imageObject.push(new ImageContainerProperty(box))
    }
  }
  return { containerTotalNum: specs.length, textObject, listObject, imageObject }
}

/** True when only text content differs, so textContainerUpgrade can be used instead of a rebuild. */
function textOnlyChange(prev: Screen, next: Screen): boolean {
  if (prev.key !== next.key || prev.containers.length !== next.containers.length) return false
  return prev.containers.every((p, i) => {
    const n = next.containers[i]
    if (p.kind !== n.kind || p.id !== n.id) return false
    if (p.kind === 'list' && n.kind === 'list') return p.items.join('\n') === n.items.join('\n')
    return true
  })
}

export class Display {
  private readonly queue = new SerialQueue()
  private shown: Screen | null = null
  private created = false

  constructor(
    private readonly bridge: DisplayBridge,
    private readonly logo: () => Promise<number[]>,
    private readonly log: (msg: string) => void = () => {},
  ) {}

  /** Draws `next`. `force` rebuilds even if it looks unchanged (after returning to foreground). */
  async show(next: Screen, force = false): Promise<void> {
    const prev = this.shown
    if (this.created && prev && !force && textOnlyChange(prev, next)) {
      for (let i = 0; i < next.containers.length; i++) {
        const p = prev.containers[i]
        const n = next.containers[i]
        if (n.kind !== 'text' || p.kind !== 'text' || p.content === n.content) continue
        await this.queue.run(`text:${n.name}`, () => this.bridge.textContainerUpgrade(new TextContainerUpgrade({
          containerID: n.id, containerName: n.name, content: n.content,
        })))
      }
      this.shown = next
      return
    }
    const parts = toContainers(next.containers)
    if (!this.created) {
      await this.queue.run('create', () => this.bridge.createStartUpPageContainer(new CreateStartUpPageContainer(parts)))
      this.created = true
    } else {
      const ok = await this.queue.run('rebuild', () => this.bridge.rebuildPageContainer(new RebuildPageContainer(parts)))
      if (!ok) throw new Error('rebuildPageContainer returned false')
    }
    this.shown = next
    for (const s of next.containers) {
      if (s.kind !== 'image') continue
      const bytes = await this.logo()
      const result = await this.queue.run(`image:${s.name}`, () => this.bridge.updateImageRawData(new ImageRawDataUpdate({
        containerID: s.id, containerName: s.name, imageData: bytes,
      })), IMAGE_TIMEOUT_MS)
      if (String(result) !== 'success') this.log(`image ${s.name}: ${String(result)}`)
    }
  }

  /** Root double tap: the OS exit dialog (exitMode 1), as the store requires. */
  exitDialog(): Promise<boolean> {
    return this.queue.run('exit', () => this.bridge.shutDownPageContainer(1))
  }
}
