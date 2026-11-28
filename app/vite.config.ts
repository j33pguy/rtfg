import { defineConfig } from 'vitest/config'

export default defineConfig({
  // The bundled fallback pack is ../dist/pack.json, outside the app root.
  server: { host: true, port: 5176, strictPort: true, fs: { allow: ['..'] } },
  build: { target: 'es2020' },
  test: { environment: 'node' },
})
