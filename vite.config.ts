import { build, defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = fileURLToPath(new URL('.', import.meta.url))

function bundleBackgroundCapture(): Plugin {
  return {
    name: 'jotdown-background-capture',
    apply: 'build',
    async writeBundle({ dir }) {
      // The extension worker uses importScripts(), which needs a classic script.
      await build({
        configFile: false,
        publicDir: false,
        logLevel: 'warn',
        build: {
          outDir: path.join(dir ?? path.join(projectRoot, 'dist'), 'background'),
          emptyOutDir: false,
          lib: {
            entry: path.join(projectRoot, 'src/composition/backgroundCapture.ts'),
            name: 'JotDownLiveCapture',
            formats: ['iife'],
            fileName: () => 'live-capture.js',
          },
        },
      })
    },
  }
}

function copyOnnxRuntimeAssets(): Plugin {
  const ortSrcDir = path.join(projectRoot, 'node_modules', 'onnxruntime-web', 'dist')
  const ortFiles = [
    'ort-wasm-simd-threaded.asyncify.mjs',
    'ort-wasm-simd-threaded.jsep.mjs',
    'ort-wasm-simd-threaded.jsep.wasm',
  ]

  return {
    name: 'jotdown-copy-ort-wasm',
    configureServer(server) {
      server.middlewares.use('/ort', (req, res, next) => {
        const fileName = path.basename((req.url ?? '').split('?')[0] ?? '')
        if (!ortFiles.includes(fileName)) return next()
        const filePath = path.join(ortSrcDir, fileName)
        if (!fs.existsSync(filePath)) return next()
        res.setHeader(
          'Content-Type',
          fileName.endsWith('.wasm') ? 'application/wasm' : 'text/javascript; charset=utf-8',
        )
        fs.createReadStream(filePath).pipe(res)
      })
    },
    closeBundle() {
      if (!fs.existsSync(ortSrcDir)) return
      const outDir = path.join(projectRoot, 'dist', 'ort')
      fs.mkdirSync(outDir, { recursive: true })
      for (const fileName of ortFiles) {
        const source = path.join(ortSrcDir, fileName)
        if (fs.existsSync(source)) {
          fs.copyFileSync(source, path.join(outDir, fileName))
        }
      }
    },
  }
}

export default defineConfig({
  base: '/',
  plugins: [react(), tailwindcss(), copyOnnxRuntimeAssets(), bundleBackgroundCapture()],
  build: {
    rollupOptions: {
      preserveEntrySignatures: 'exports-only',
      input: {
        main: path.join(projectRoot, 'index.html'),
        popup: path.join(projectRoot, 'popup.html'),
        offscreen: path.join(projectRoot, 'offscreen.html'),
        jotMotion: path.join(projectRoot, 'src/components/jot-motion.ts'),
        feedback: path.join(projectRoot, 'src/components/feedback.ts'),
        liveTranscript: path.join(projectRoot, 'src/pages/liveTranscript.tsx'),
      },
      output: {
        entryFileNames: (chunk) => {
          if (chunk.name === 'jotMotion') return 'assets/jot-motion.js'
          if (chunk.name === 'feedback') return 'assets/feedback.js'
          if (chunk.name === 'liveTranscript') return 'assets/live-transcript.js'
          return 'assets/[name]-[hash].js'
        },
      },
    },
  },
  worker: { format: 'es' },
  resolve: {
    alias: { '@': path.join(projectRoot, 'src') },
  },
  server: { host: 'localhost', port: 8443, strictPort: true },
  preview: { host: 'localhost', port: 8443 },
})
