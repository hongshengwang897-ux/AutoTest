import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    // FIX-TEST-SCOPE：只收集 src 下的测试源码——排除 dist 编译产物（其中会生成 *.test.js，
    // 曾导致 vitest 把旧构建副本当测试跑出假失败）
    include: ['src/**/*.test.ts'],
  },
})
