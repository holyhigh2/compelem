import { compelemCompiler } from '../../../compelem-compiler/dist/index.js'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

/**
 * 浏览器端 web test 的 dev server。
 *
 * 组件级行为（真实 shadow DOM / 事件委托 / 过渡计时）在 happy-dom 里测不了，
 * 只能进真浏览器。这里把 `compelem` / `compelem/src` 都别名到本仓库 `src/index.ts`
 * （同一文件 = 同一运行期实例），并挂编译插件——装饰器语义全部由编译期前移，
 * 不挂插件组件不会有 `__ce_static__.buildTemplate`，也建不出 Shadow DOM。
 *
 * 编译插件用**相对路径**引用兄弟仓库的 dist（`../../../compelem-compiler/dist/index.js`）：
 * 本仓库不把 `@compelem/compiler` 写进依赖表（它是宿主侧 peer），只在 web test 里借用。
 * 因此跑 `npm run test:web` 前兄弟仓库必须存在**且已 build**；改动编译器后要重新
 * `npm run build`（在 compelem-compiler 里）再重启本 server。
 */
const here = fileURLToPath(new URL('.', import.meta.url))
/** 仓库根（`F:\github\compelem`） */
const repoRoot = resolve(here, '../..')
const entry = resolve(repoRoot, 'src/index.ts')

/** 把 `process.env.DEV` 折成 true：与 harness 同一口径，DEV 诊断才可见 */
const replaceDevFlag = () => ({
  name: 'compelem:dev-flag',
  enforce: 'pre' as const,
  transform(code: string, id: string) {
    if (id.includes('node_modules')) return null
    if (!code.includes('process.env.DEV')) return null
    return { code: code.replaceAll('process.env.DEV', 'true'), map: null }
  }
})

export default defineConfig({
  root: here,
  resolve: {
    // src 与页面各自可能解析到 myfx，dedupe 保证只打一份
    dedupe: ['myfx'],
    alias: [
      { find: /^compelem\/src$/, replacement: entry },
      { find: /^compelem$/, replacement: entry }
    ]
  },
  server: {
    port: 8817,
    strictPort: true,
    fs: { allow: [repoRoot] }
  },
  plugins: [replaceDevFlag(), compelemCompiler()],
  // 装饰器走 Oxc 的 legacy 分支，开关取自 tsconfig 的 experimentalDecorators；
  // keepNames 保留类名，`@tag` 依赖 target.name 注册 DefinitionTagMap
  esbuild: { keepNames: true, target: 'esnext' }
})
