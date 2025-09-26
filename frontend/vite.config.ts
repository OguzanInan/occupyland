import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'
import { nodePolyfills } from 'vite-plugin-node-polyfills'

// 通过环境变量注入 basePath（在 GitHub Actions 中自动推导）
const rawBase = process.env.VITE_BASE_PATH ?? ''
// 规范化为 Vite 需要的以 / 开头并以 / 结尾形式。空值兼容为 "/"
const normalizedBase = (() => {
  if (!rawBase) return '/'
  const withLeading = rawBase.startsWith('/') ? rawBase : `/${rawBase}`
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`
})()

// https://vite.dev/config/
export default defineConfig({
  base: normalizedBase,
  plugins: [
    react(),
    // 为浏览器注入 Node 标准库 polyfills（events/buffer/util 等）
    nodePolyfills(),
  ],
  resolve: {
    alias: {
      '@root-artifacts': path.resolve(__dirname, '../artifacts'),
    },
  },
  server: {
    port: 3040,
    fs: {
      // 允许访问到项目根目录（读取 artifacts）
      allow: [path.resolve(__dirname, '..')],
    },
    headers: {
      // 使 WebAssembly 线程与 SharedArrayBuffer 可用
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
  preview: {
    port: 3040,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
  define: {
    // 兼容部分依赖使用 global
    global: 'globalThis',
  },
  assetsInclude: [/\.wasm$/],
  build: {
    rollupOptions: {
      input: 'index.html',
    },
  },
})
