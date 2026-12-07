// 样式表注入点：建表、文本序列化、合并注入
import { describe, expect, test, vi } from 'vitest'

async function load() {
  vi.resetModules()
  return import('../src/render/style-sheet')
}

describe('style-sheet 注入点', () => {
  test('createSheet 建的是真 CSSStyleSheet，replaceSync 就地更新', async () => {
    const m = await load()
    const sheet = m.createSheet('.a{color:red}')
    expect(sheet).toBeInstanceOf(CSSStyleSheet)
    // 序列化会规范化（`.a { color: red; }`），只断言声明本身
    expect(m.sheetTextOf(sheet)).toContain('color: red')

    // 同一个对象，文本可换代
    sheet.replaceSync('.a{color:blue}')
    expect(m.sheetTextOf(sheet)).toContain('color: blue')
  })

  test('adoptStyleSheets 追加合并：target 原有的表不被覆盖', async () => {
    const m = await load()
    const s1 = m.createSheet('.a{color:red}')
    const s2 = m.createSheet('.b{color:blue}')
    const root = document.createElement('div').attachShadow({ mode: 'open' })
    // 预 attach 的表（用户自己写的，或别处注入的）
    root.adoptedStyleSheets = [s1]

    m.adoptStyleSheets(root, [s2])
    expect(root.adoptedStyleSheets.length).toBe(2)
    expect(root.adoptedStyleSheets[0]).toBe(s1)
    expect(root.adoptedStyleSheets[1]).toBe(s2)
  })

  test('adoptStyleSheets 去重且不产生 <style> 节点', async () => {
    const m = await load()
    const sheet = m.createSheet('.c{color:green}')
    const root = document.createElement('div').attachShadow({ mode: 'open' })

    m.adoptStyleSheets(root, [sheet])
    m.adoptStyleSheets(root, [sheet])
    // 已在表中的不重复占位（`adoptedStyleSheets` 的 getter 每次返回新数组，只能断言长度）
    expect(root.adoptedStyleSheets.length).toBe(1)
    expect(root.querySelectorAll('style').length).toBe(0)
  })

  test('adoptStyleSheets 批内去重：一次赋值装完整批', async () => {
    const m = await load()
    const s1 = m.createSheet('.d{color:red}')
    const s2 = m.createSheet('.e{color:blue}')
    const root = document.createElement('div').attachShadow({ mode: 'open' })

    m.adoptStyleSheets(root, [s1, s1, s2])
    expect(root.adoptedStyleSheets.length).toBe(2)
  })

  test('adoptStyleSheets 空入参直接早退', async () => {
    const m = await load()
    const sheet = m.createSheet('.f{color:red}')
    expect(() => m.adoptStyleSheets(null, [sheet])).not.toThrow()
    expect(() => m.adoptStyleSheets(undefined, [sheet])).not.toThrow()
    const root = document.createElement('div').attachShadow({ mode: 'open' })
    expect(() => m.adoptStyleSheets(root, [])).not.toThrow()
    expect(() => m.adoptStyleSheets(root, undefined)).not.toThrow()
    expect(root.adoptedStyleSheets.length).toBe(0)
  })

  test('GLOBAL 域落到 document.adoptedStyleSheets（@csscope 的注入路径）', async () => {
    const m = await load()
    const sheet = m.createSheet('.g{color:purple}')
    const before = document.adoptedStyleSheets.length
    m.adoptStyleSheets(document, [sheet])
    expect(document.adoptedStyleSheets.length).toBe(before + 1)
    expect(document.adoptedStyleSheets.includes(sheet)).toBe(true)
    // 幂等
    m.adoptStyleSheets(document, [sheet])
    expect(document.adoptedStyleSheets.length).toBe(before + 1)
  })
})
