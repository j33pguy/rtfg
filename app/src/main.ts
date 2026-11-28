/** Entry point: wires the Even bridge, the pack loader and the display together. */
import { waitForEvenAppBridge } from '@evenrealities/even_hub_sdk'
import bundledJson from '../../dist/pack.json'
import { App } from './app'
import logoUrl from './assets/logo.png'
import { Display } from './display'
import { toAppEvent } from './input'
import { CACHE_KEY, loadPack, parsePack, parsePackText, type LoadedPack, type Pack } from './pack'

const statusEl = document.getElementById('status')

function status(msg: string): void {
  if (statusEl) statusEl.textContent = msg
}

function log(msg: string): void {
  console.warn(`[rtfg] ${msg}`)
}

const bundledPack = parsePack(bundledJson)
if (!bundledPack) throw new Error('bundled dist/pack.json is invalid: run tools/build.py')
const bundled: Pack = bundledPack

async function fetchText(url: string, timeoutMs: number): Promise<string> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    // Plain GET, no custom headers: no CORS preflight. raw.githubusercontent.com sends ACAO: *.
    const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.text()
  } finally {
    clearTimeout(timer)
  }
}

let logoBytes: number[] | null = null
async function loadLogo(): Promise<number[]> {
  if (!logoBytes) {
    const res = await fetch(logoUrl)
    logoBytes = Array.from(new Uint8Array(await res.arrayBuffer()))
  }
  return logoBytes
}

function describe(l: LoadedPack): string {
  const n = l.pack.categories.reduce((sum, c) => sum + c.entries.length, 0)
  return `pack ${l.pack.version} (${l.source}), ${l.pack.categories.length} categories, ${n} commands`
}

async function main(): Promise<void> {
  status('waiting for glasses...')
  const bridge = await waitForEvenAppBridge()

  const getCache = async (): Promise<string | null> => (await bridge.getLocalStorage(CACHE_KEY)) || null
  const setCache = async (text: string): Promise<void> => {
    if (!(await bridge.setLocalStorage(CACHE_KEY, text))) throw new Error('setLocalStorage returned false')
  }

  // First paint never waits on the network: cached copy, else the bundled pack.
  const cached = parsePackText(await getCache().catch(() => null))
  const initial: LoadedPack = cached ? { pack: cached, source: 'cached' } : { pack: bundled, source: 'bundled' }

  const display = new Display(bridge, loadLogo, log)
  const refresh = async (): Promise<LoadedPack> => {
    const l = await loadPack({ fetchText, getCache, setCache, bundled, log })
    status(describe(l))
    return l
  }
  const app = new App(initial, display, refresh, log)

  bridge.onEvenHubEvent((ev) => {
    const e = toAppEvent(ev)
    if (e) void app.handle(e)
  })

  status(describe(initial))
  await app.start()
  await app.update()
}

main().catch((e) => {
  log(`startup failed: ${String(e)}`)
  status(`error: ${String(e)}`)
})
