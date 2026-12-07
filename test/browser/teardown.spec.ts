import { expect, test } from '@playwright/test'
import { open, watchErrors } from './helpers'

/**
 * 销毁路径的残留检查：
 * `__dirNodeMap` 是 React 节点 → 更新点的强 Map，只在 `__finalize()` 定点清空。
 * 这里覆盖三条会绕过「整组件销毁」的路径：forEach 删项、html() 覆盖、结构指令收敛。
 */
test('forEach / html / 结构指令删除子树后，子组件与更新点表不残留', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'teardown')

  const result = await page.evaluate(async () => {
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
    const host = document.querySelector('#t') as any
    const sr = host.shadowRoot as ShadowRoot
    await wait(60)

    const rows = [...sr.querySelectorAll('.rows td-cell')] as any[]
    host.list = ['b', 'c']
    await wait(80)
    const removedRow = rows[0]

    const rawOld = sr.querySelector('.raw td-cell') as any
    host.raw = '<td-cell k="y"></td-cell>'
    await wait(80)

    // 文本位 html()：根节点本身就是组件（DomUtil.clear 不覆盖根）
    const rawTextOld = sr.querySelector('.rawtext td-cell') as any
    host.rawText = '<td-cell k="tz"></td-cell>'
    await wait(80)

    const condOld = sr.querySelector('.cond td-cell') as any
    host.cond = false
    await wait(80)

    // 反复增删：宿主自己的更新点表不能留下已销毁节点
    for (let i = 0; i < 20; i++) {
      host.list = ['a', 'b', 'c']
      await wait(10)
      host.list = []
      await wait(10)
    }

    const dirMap: Map<Node, any> | undefined = host.__dirNodeMap
    const values: any[] = []
    if (dirMap) {
      for (const v of dirMap.values()) {
        if (Array.isArray(v)) values.push(...v)
        else values.push(v)
      }
    }

    return {
      removed: { destroyed: removedRow.isDestroyed, map: removedRow.__dirNodeMap?.size ?? 0 },
      raw: { destroyed: rawOld.isDestroyed, map: rawOld.__dirNodeMap?.size ?? 0 },
      rawText: { destroyed: rawTextOld.isDestroyed, map: rawTextOld.__dirNodeMap?.size ?? 0 },
      cond: { destroyed: condOld.isDestroyed, map: condOld.__dirNodeMap?.size ?? 0 },
      hostDestroyedRefs: values.filter((up) => up && up.__destroyed === true).length,
      hostStaleKeys: [...(dirMap?.keys() ?? [])].filter((n) => !n.isConnected).length
    }
  })

  expect(result.removed).toEqual({ destroyed: true, map: 0 })
  expect(result.raw).toEqual({ destroyed: true, map: 0 })
  expect(result.rawText).toEqual({ destroyed: true, map: 0 })
  expect(result.cond).toEqual({ destroyed: true, map: 0 })
  expect(result.hostDestroyedRefs).toBe(0)
  expect(result.hostStaleKeys).toBe(0)
  expect(errors).toEqual([])
})

/**
 * `@computed` 的产物是 `signalComputed(fn.bind(this))`，上游（模块级 signal / context provider）
 * 在 links 里强引用这个订阅者。销毁时不摘链，实例连同已拆的 shadow 树会被长命信号永久钉住。
 * 这里用「上游变化后是否重算」做可观察断言：释放后读缓存值、fn 不再执行。
 */
test('组件销毁时释放自身 computed：上游信号不再触发重算', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'teardown')

  const result = await page.evaluate(async () => {
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
    const dbg = (window as any).__td
    const host = document.querySelector('#t') as any
    await wait(60)

    const comp = (host.shadowRoot as ShadowRoot).querySelector('.cpt') as any
    const before = { runs: dbg.runs, value: comp.doubled, disposed: comp.__s.doubled.disposed === true }

    comp.destroy()
    await wait(30)
    const afterDestroy = { runs: dbg.runs, disposed: comp.__s.doubled.disposed === true }

    dbg.upstream.value = 2
    await wait(30)
    // 释放后读缓存值：既不重算，也不会被上游拉成新值
    const afterBump = { runs: dbg.runs, value: comp.doubled }
    return { before, afterDestroy, afterBump, mounted: comp.isMounted }
  })

  expect(result.before.disposed).toBe(false)
  expect(result.before.value).toBe(2)
  expect(result.afterDestroy.disposed).toBe(true)
  expect(result.afterBump).toEqual({ runs: result.before.runs, value: 2 })
  expect(result.mounted).toBe(false)
  expect(errors).toEqual([])
})
