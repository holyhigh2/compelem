import { defineConfig } from '@playwright/test'

/**
 * 浏览器端 web test（`npm run test:web`）。
 *
 * 与 `npm test`（vitest + happy-dom，零浏览器）分开：这一层只放**必须真浏览器**
 * 的行为——shadow DOM、自定义元素升级、事件委托的真实监听器、getComputedStyle。
 * 页面宿主是同目录的 `vite.config.mts`，它把 `compelem` 别名到本仓库 `src/index.ts`
 * 并挂 `@compelem/compiler`（按绝对路径引用兄弟仓库 dist，不进本仓库依赖）。
 *
 * 用本机已装的 Chrome（`channel: 'chrome'`），不下载 Playwright 自带浏览器。
 */
export default defineConfig({
  testDir: './test/browser',
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:8817',
    channel: 'chrome',
    headless: true
  },
  webServer: {
    command: 'npx vite --config test/browser/vite.config.mts',
    url: 'http://127.0.0.1:8817/pages/context.html',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    stdout: 'ignore',
    stderr: 'pipe'
  }
})
