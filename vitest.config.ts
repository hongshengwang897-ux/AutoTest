import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig({
  plugins: [react(), tsconfigPaths()],
  test: {
    // 前端测试用 jsdom；API/后端测试用 node（execution-engine 依赖 node:vm / sharp / playwright）
    environment: 'node',
    environmentMatchGlobs: [
      ['src/**', 'jsdom'],
    ],
    // FIX-TEST-SCOPE：排除 git worktree 副本（.agents/worktrees）与 pnpm store 内的镜像源码，
    // 否则 vitest 会把旧副本的测试也跑一遍，产生与主仓库无关的失败噪音
    exclude: ['**/node_modules/**', '**/dist/**', '**/.git/**', '**/.tmp-build/**', '**/.agents/**', '**/.pnpm-store/**', '**/.zcode/**'],
    setupFiles: [],
    globals: true,
  },
})
