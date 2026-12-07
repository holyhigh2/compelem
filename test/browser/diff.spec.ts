import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { open, watchErrors } from './helpers'

interface Snapshot {
  /** 中段快照：离场节点仍在 DOM 里 */
  mid: Array<{ k: string; leaving: boolean; i: number }>
  end: Array<{ k: string; leaving: boolean; i: number }>
}

async function runCase(page: Page, next: string[]): Promise<Snapshot> {
  return page.evaluate(async (target: string[]) => {
    const host = document.querySelector('#d') as any
    const start: string[] = (window as any).__START
    const rows = () => [...(host.shadowRoot as ShadowRoot).querySelectorAll('.row')] as HTMLElement[]
    const snap = () => rows().map((el, i) => ({ k: el.getAttribute('data-k')!, leaving: el.hasAttribute('data-ce-leaving'), i }))

    host.items = [...start]
    await new Promise((r) => setTimeout(r, 500))

    host.items = target
    await new Promise((r) => setTimeout(r, 120))
    const mid = snap()

    // 等离场全部落定
    const t0 = performance.now()
    while (performance.now() - t0 < 3000) {
      if (!rows().some((el) => el.hasAttribute('data-ce-leaving'))) break
      await new Promise((r) => setTimeout(r, 30))
    }
    return { mid, end: snap() }
  }, next)
}

const CASES: Array<{ name: string; next: string[]; del: string[]; leaveAt?: number[] }> = [
  { name: '删前 2', next: ['c', 'd', 'e', 'f'], del: ['a', 'b'] },
  { name: '删中间 2', next: ['a', 'b', 'e', 'f'], del: ['c', 'd'] },
  { name: '删尾 2', next: ['a', 'b', 'c', 'd'], del: ['e', 'f'] },
  { name: '删前 1 + 追加 2', next: ['b', 'c', 'd', 'e', 'f', 'g', 'h'], del: ['a'] },
  { name: '删中间 1 + 追加 1', next: ['a', 'c', 'd', 'e', 'f', 'g'], del: ['b'] },
  { name: '末 2 项前移', next: ['e', 'f', 'a', 'b', 'c', 'd'], del: [] },
  { name: '反转', next: ['f', 'e', 'd', 'c', 'b', 'a'], del: [] },
  { name: '交换首尾', next: ['f', 'b', 'c', 'd', 'e', 'a'], del: [] },
  { name: '整体后移 1 位', next: ['b', 'c', 'd', 'e', 'f', 'a'], del: [] },
  { name: '删前 2 + 余下反转', next: ['f', 'e', 'd', 'c'], del: ['a', 'b'] },
  { name: '删中 2 + 首项后移', next: ['b', 'd', 'e', 'f', 'a'], del: ['c'] },
  // 删头部同时真有「移到最前」的重排：离场节点必须停在原下标，不能被挤走
  { name: '删前 1 + 末项前移', next: ['f', 'b', 'c', 'd', 'e'], del: ['a'], leaveAt: [0] },
  { name: '删前 2 + 末项前移', next: ['f', 'c', 'd', 'e'], del: ['a', 'b'], leaveAt: [0, 1] }
]

const START = ['a', 'b', 'c', 'd', 'e', 'f']

test('keyed diff：中段存活顺序 = 数据顺序，终态无残留，纯删除时离场项停在原位', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'diff')

  for (const c of CASES) {
    const r = await runCase(page, c.next)

    const midSurvivors = r.mid.filter((b) => !b.leaving).map((b) => b.k)
    expect(midSurvivors, `${c.name}：中段存活顺序`).toEqual(c.next)

    const endOrder = r.end.map((b) => b.k)
    expect(endOrder, `${c.name}：终态顺序`).toEqual(c.next)
    expect(
      r.end.filter((b) => b.leaving).length,
      `${c.name}：终态不应残留离场节点`
    ).toBe(0)

    // 纯删除（无重排、无新增）时，离场节点应停在各自原下标
    const oldSurvivors = START.filter((k) => c.next.includes(k))
    const reordered = c.next.join(',') !== oldSurvivors.join(',')
    const hasAdd = c.next.some((k) => !START.includes(k))
    if (c.del.length > 0 && !reordered && !hasAdd) {
      const expected = c.del.map((k) => `${k}@${START.indexOf(k)}`).sort()
      const actual = r.mid
        .filter((b) => b.leaving)
        .map((b) => `${b.k}@${b.i}`)
        .sort()
      expect(actual, `${c.name}：离场节点原位`).toEqual(expected)
    }
    if (c.leaveAt) {
      const actual = r.mid.filter((b) => b.leaving).map((b) => b.i)
      expect(actual, `${c.name}：离场节点下标`).toEqual(c.leaveAt)
    }
  }

  expect(errors).toEqual([])
})

test('插入 + 重排：参照项是本轮新增项时，旧项也必须移到正确位置', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'diff')

  const results = await page.evaluate(async () => {
    const host = document.querySelector('#d') as any
    const rows = () => [...(host.shadowRoot as ShadowRoot).querySelectorAll('.row')] as HTMLElement[]
    const snap = () =>
      rows()
        .filter((el) => !el.hasAttribute('data-ce-leaving'))
        .map((el) => el.getAttribute('data-k'))
    const settle = async () => {
      const t0 = performance.now()
      while (performance.now() - t0 < 3000) {
        if (!rows().some((el) => el.hasAttribute('data-ce-leaving'))) break
        await new Promise((r) => setTimeout(r, 30))
      }
      await new Promise((r) => setTimeout(r, 80))
    }
    const cases: Array<[string[], string[]]> = [
      [['a', 'b'], ['x', 'b', 'a']],
      [['a', 'b', 'c'], ['x', 'c', 'b', 'a']],
      [['a', 'b', 'c', 'd'], ['a', 'x', 'd', 'c', 'b']],
      [['a', 'b', 'c'], ['c', 'x', 'b', 'a', 'y']],
      // 旧序列相邻、但新序列被不移动项隔开：不能链成一组（实测曾得到 c,d,a,b）
      [['a', 'b', 'c', 'd'], ['c', 'b', 'd', 'a']]
    ]
    const out: string[][] = []
    for (const [from, to] of cases) {
      host.items = [...from]
      await settle()
      host.items = [...to]
      await settle()
      out.push(snap())
    }
    return out
  })

  expect(results).toEqual([
    ['x', 'b', 'a'],
    ['x', 'c', 'b', 'a'],
    ['a', 'x', 'd', 'c', 'b'],
    ['c', 'x', 'b', 'a', 'y'],
    ['c', 'b', 'd', 'a']
  ])
  expect(errors).toEqual([])
})
