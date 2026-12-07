import { defineConfig } from 'vitest/config'

/**
 * 仓库内单元测试只跑「不依赖编译器产物」的部分：
 * 样式/class 解析、`t2s`、信号调度与 batch、上下文解析、FACE、tree-shaking、产物断言。
 *
 * 需要编译产物与真实 DOM 的组件级行为在 `npm run test:web`
 * （`playwright.config.ts` + `test/browser/`），不要塞回这一层。
 */
export default defineConfig({
  test: {
    environment: 'happy-dom',
    include: ['test/**/*.test.ts'],
    reporters: 'default',
  },
})
