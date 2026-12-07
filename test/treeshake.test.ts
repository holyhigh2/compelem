import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * 消费者侧 tree-shaking：只 import 一个原语时，不该把事件系统 / 指令 / 过渡样式整套带进来。
 *
 * 为什么用 vite 而不是 esbuild：vite 是本仓库的直接 devDependency，
 * 且它（rolldown）就是使用者实际的打包链；为此单独引入一个打包器不划算。
 * 断言用源码入口而非 `dist`：`dist` 是单文件压缩产物，跨声明 DCE 更保守，
 * 数字会虚高，不适合当阈值（见 AGENTS「包元数据与 DCE」）。
 */
const ROOT = join(__dirname, '..')
const SIGNAL = join(ROOT, 'src', 'signal.ts').replace(/\\/g, '/')

async function bundleEntry(code: string): Promise<string> {
  // 运行时按需取 vite：仓库的 moduleResolution 解析不了 vite 的类型入口，
  // 静态/字面量 import 都会让 `tsc --noEmit` 报 TS2307（这里只要它的运行时 build API）
  const viteId: string = 'vite'
  const { build } = (await import(/* @vite-ignore */ viteId)) as any
  const dir = mkdtempSync(join(tmpdir(), 'compelem-shake-'))
  const entry = join(dir, 'entry.js')
  writeFileSync(entry, code)
  await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      outDir: join(dir, 'out'),
      emptyOutDir: true,
      minify: true,
      rollupOptions: {
        input: entry,
        external: ['myfx'],
        output: { format: 'esm', entryFileNames: 'out.js' }
      }
    }
  })
  return readFileSync(join(dir, 'out', 'out.js'), 'utf8')
}

describe('tree-shaking', () => {
  it('只 import signal 时产物保持极简，不拖入事件/指令/过渡', async () => {
    const code = await bundleEntry(`import { signal } from "${SIGNAL}";\nglobalThis.__ce = signal;`)
    // 阈值宽松（实测约 4KB）：真正的目的是拦住「新增模块级副作用」这类回归
    expect(code.length).toBeLessThan(25 * 1024)
    expect(code).not.toMatch(/customElements|attachShadow|adoptedStyleSheets/)
    expect(code).not.toMatch(/enter-from|compelem-devtools/)
    // 单实例检测随 signal 入口加载：token 必须留下，否则双实例会静默形成调度岛
    expect(code).toMatch(/compelem\.runtime\.token/)
  })

  it('事件模块没有模块级 document 监听（outside 改为惰性安装）', () => {
    const src = readFileSync(join(ROOT, 'src', 'events', 'extends.ts'), 'utf8')
    // 顶层直接 addEventListener 会让整个事件模块不可摇除
    expect(src).toMatch(/function ensureOutsideListeners/)
    expect(src).not.toMatch(/^if \(typeof document !== "undefined"\) \{/m)
    expect(src).not.toMatch(/^const resizeObserver[^\n]*new ResizeObserver/m)
  })
})
