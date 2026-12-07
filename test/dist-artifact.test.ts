import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'

const root = join(__dirname, '..')
const dist = join(root, 'dist')
const esm = join(dist, 'index.esm.js')

/** 子路径入口 → 产物文件名前缀 */
const SUBPATHS = ['signal', 'resource'] as const

/**
 * 各子路径「入口 + 本地 chunk」全链的 gz 预算（字节）。
 * 两条链都只含 signal chunk。预算 ≈ 全链 gz 实测（signal 2674 B / resource 3199 B）+ 约 10%，
 * 守住「子路径退化回整包」；chunk 切分演进后应把对应预算下调到新实测值。
 */
const GZ_BUDGET: Record<(typeof SUBPATHS)[number], number> = {
  signal: 3000,
  resource: 3500
}

/**
 * 收集入口及其本地（相对路径）依赖的文件内容。
 * 子路径入口会把共享代码切到 `chunks/`，只看入口文件会严重低估真实体积。
 */
function collectLocalJs(entry: string, seen = new Set<string>()): string[] {
  if (seen.has(entry)) return []
  seen.add(entry)
  const code = readFileSync(entry, 'utf-8')
  const files = [code]
  const re = /from\s*['"](\.[^'"]+)['"]|import\(\s*['"](\.[^'"]+)['"]\s*\)/g
  for (const m of code.matchAll(re)) {
    const spec = m[1] || m[2]
    const p = resolve(dirname(entry), spec)
    if (existsSync(p)) files.push(...collectLocalJs(p, seen))
  }
  return files
}

/**
 * 发布物断言：`dist` 被 gitignore，缺失时**必须失败**而不是静默跳过——
 * 否则干净克隆 / CI 未先 build 时，体积、握手、devtools 三条守护全部失效。
 * 本地快速循环可用 `npm run test:unit`（排除本文件）。
 */
describe('dist 产物', () => {
  it('dist/index.esm.js 必须已构建（缺失时先 npm run build）', () => {
    expect(existsSync(esm)).toBe(true)
  })

  // 构建缺失时只留下上面一条失败断言，避免后续 readFileSync 抛错中断整个测试文件
  if (!existsSync(esm)) return

  const code = readFileSync(esm, 'utf-8')

  it('prod 不包含 devtools 实现', () => {
    for (const marker of ['data-compelem', 'DEVTOOLS_NO_HINT', 'computedKeys', 'stampPage']) {
      expect(code.includes(marker), `unexpected marker: ${marker}`).toBe(false)
    }
  })

  it('prod 保留生态握手对象（version）', () => {
    expect(code.includes('__COMPELEM_ECOSYSTEM__')).toBe(true)
  })

  it('prod 保留运行时实例 token（双实例检测依赖它，不能被压缩掉）', () => {
    expect(code.includes('compelem.runtime.token')).toBe(true)
  })

  it('prod 不含 DEV 残留断言（process.env.DEV 分支须被 DCE）', () => {
    expect(code.includes('residual __dirNodeMap entries after destroy')).toBe(false)
    expect(code.includes('residual update points after destroy')).toBe(false)
  })

  it('体积不超过 90KB（min，未压缩原始字节）', () => {
    // 实测 87255 B：阈值留约 5.6% 余量，容纳常规产物改动并守住数量级膨胀。
    // 上调阈值须在 CHANGELOG 记录理由，不靠余量自然漂移。
    expect(statSync(esm).size).toBeLessThan(90 * 1024)
  })
})

describe('子路径导出', () => {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf-8'))

  it('package.json 自引用可用（exports 必须暴露 ./package.json）', () => {
    expect(pkg.exports['./package.json']).toBe('./package.json')
  })

  for (const name of SUBPATHS) {
    it(`./${name} 的 dev/prod 条件齐全且 types 在前`, () => {
      const cond = pkg.exports[`./${name}`]
      expect(cond, `missing exports["./${name}"]`).toBeTruthy()
      for (const key of Object.keys(cond)) {
        expect(Object.keys(cond[key])[0], `types must come first in "${key}"`).toBe('types')
      }
      expect(cond.import.types).toBe(cond.production.types)
    })

    it(`./${name} 的 prod 产物与声明文件都存在`, () => {
      const prod = pkg.exports[`./${name}`].production
      for (const target of [prod.types, prod.import]) {
        expect(existsSync(join(root, target)), `missing ${target}`).toBe(true)
      }
    })
  }

  for (const name of SUBPATHS) {
    it(`${name} 的实际产物（含共享 chunk）gz 不超过预算`, () => {
      const entry = join(dist, `${name}.esm.js`)
      expect(existsSync(entry), `missing ${name}.esm.js`).toBe(true)
      const bundled = collectLocalJs(entry).join('\n')
      expect(gzipSync(bundled).length).toBeLessThanOrEqual(GZ_BUDGET[name])
    })
  }
})

describe('package.json 元数据', () => {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf-8'))

  it('声明 sideEffects:false（消费者侧才能 tree-shake 未使用的指令）', () => {
    expect(pkg.sideEffects).toBe(false)
  })

  it('myfx 仍是 peerDependency（不内联产物）', () => {
    expect(pkg.peerDependencies?.myfx).toBeTruthy()
  })

  it('ESM-only：不提供 CJS 入口（无 main、无 require 条件）', () => {
    expect(pkg.main).toBeUndefined()
    for (const [name, cond] of Object.entries(pkg.exports)) {
      if (name === './package.json') continue
      expect(Object.keys(cond as object), `${name} must not expose require`).not.toContain('require')
    }
  })
})

describe('子路径类型解析', () => {
  const work = join(tmpdir(), 'compelem-types-resolution')
  const bin = join(root, 'node_modules', 'typescript', 'bin', 'tsc')
  const junction = process.platform === 'win32' ? 'junction' : 'dir'

  function check(mode: 'node16' | 'bundler') {
    rmSync(work, { recursive: true, force: true })
    mkdirSync(join(work, 'node_modules'), { recursive: true })
    symlinkSync(root, join(work, 'node_modules', 'compelem'), junction)
    symlinkSync(join(root, 'node_modules', 'myfx'), join(work, 'node_modules', 'myfx'), junction)
    // 发布物 ESM-only：消费者须是 ESM，否则 Node16 解析会走 require 条件而失败
    writeFileSync(join(work, 'package.json'), JSON.stringify({ type: 'module' }))
    writeFileSync(join(work, 'consumer.ts'), [
      "import { signal } from 'compelem/signal'",
      "import { createResource } from 'compelem/resource'",
      'const s = signal(0)',
      'const r = createResource(async () => 1)',
      'void [s, r]',
      '',
    ].join('\n'))
    writeFileSync(join(work, 'tsconfig.json'), JSON.stringify({
      compilerOptions: {
        target: 'ESNext',
        module: mode === 'node16' ? 'Node16' : 'ESNext',
        moduleResolution: mode,
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        types: [],
      },
      files: ['consumer.ts'],
    }))
    return spawnSync(process.execPath, [bin, '-p', join(work, 'tsconfig.json')], { cwd: work, encoding: 'utf8' })
  }

  for (const mode of ['node16', 'bundler'] as const) {
    it(`${mode} 下 signal/resource 的类型可解析`, () => {
      const result = check(mode)
      expect(result.error ?? null, String(result.error)).toBe(null)
      expect(result.status, result.stdout + result.stderr).toBe(0)
    })
  }
})
