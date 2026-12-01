import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { contentSecurityPolicy } from './src/shared/csp'

function cspPlugin() {
  return {
    name: 'octopus-csp',
    transformIndexHtml(html: string, ctx: { server?: unknown }) {
      const meta = `<meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy(Boolean(ctx.server), 'meta')}" />`
      return html.replace('<head>', `<head>\n    ${meta}`)
    }
  }
}

/** فصل العملية الرئيسية عن الواجهة حتى تبقى النواة قابلة للاختبار. */
export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias: { '@core': resolve('src/core'), '@shared': resolve('src/shared') } }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias: { '@shared': resolve('src/shared') } },
    build: {
      rollupOptions: {
        output: {
          format: 'cjs',
          entryFileNames: 'index.js'
        }
      }
    }
  },
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer'),
        '@core': resolve('src/core'),
        '@shared': resolve('src/shared')
      }
    },
    plugins: [react(), cspPlugin()],
    server: { headers: { 'Content-Security-Policy': contentSecurityPolicy(true, 'header') } }
  }
})
