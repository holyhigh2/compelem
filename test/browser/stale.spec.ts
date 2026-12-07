import { expect, test } from '@playwright/test'
import { click, open, watchErrors } from './helpers'

/** 行结构：id / ifTrue 分支里的名字 / 内层 forEach 的单元格文本 */
const nested = (page: any) =>
  page.evaluate(() => {
    const sr = document.querySelector('stale-nested')!.shadowRoot!
    return [...sr.querySelectorAll('.row')].map((row) => ({
      id: row.getAttribute('data-id'),
      nm: row.querySelector('.nm')?.textContent ?? null,
      cls: [...row.querySelectorAll('.cl')].map((i) => i.textContent)
    }))
  })

const prelude = (page: any) =>
  page.evaluate(() => {
    const sr = document.querySelector('stale-prelude')!.shadowRoot!
    return {
      lb: sr.querySelector('.lb')?.textContent ?? null,
      sh: getComputedStyle(sr.querySelector('#sh')!).display
    }
  })

test('跨层子模板：行对象替换但 key / 条件不变时数据仍刷新', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'stale')

  expect(await nested(page)).toEqual([
    { id: '1', nm: 'n1', cls: ['a', 'b'] },
    { id: '2', nm: 'n2', cls: ['c'] }
  ])

  await click(page, 'stale-nested', '#rep')
  await expect
    .poll(() => nested(page))
    .toEqual([
      { id: '1', nm: 'n1X', cls: ['aX', 'bX'] },
      { id: '2', nm: 'n2X', cls: ['cX'] }
    ])

  await click(page, 'stale-nested', '#rep')
  await expect
    .poll(() => nested(page))
    .toEqual([
      { id: '1', nm: 'n1XX', cls: ['aXX', 'bXX'] },
      { id: '2', nm: 'n2XX', cls: ['cXX'] }
    ])

  // 新增项：新 item 的 getter 必须生效
  await click(page, 'stale-nested', '#add')
  await expect
    .poll(() => nested(page))
    .toEqual([
      { id: '1', nm: 'n1XX', cls: ['aXX', 'bXX'] },
      { id: '2', nm: 'n2XX', cls: ['cXX'] },
      { id: '3', nm: 'n3', cls: ['z'] }
    ])

  // 新增项也要能跟着刷新
  await click(page, 'stale-nested', '#rep')
  await expect
    .poll(() => nested(page))
    .toEqual([
      { id: '1', nm: 'n1XXX', cls: ['aXXX', 'bXXX'] },
      { id: '2', nm: 'n2XXX', cls: ['cXXX'] },
      { id: '3', nm: 'n3X', cls: ['zX'] }
    ])

  expect(errors).toEqual([])
})

test('行对象替换但 cells 引用不变：内层 forEach 捕获的外层字段仍刷新', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'stale')

  const cells = () =>
    page.evaluate(() =>
      [...document.querySelector('stale-ref')!.shadowRoot!.querySelectorAll('.cl')].map((i) => i.textContent)
    )

  expect(await cells()).toEqual(['n1-a', 'n1-b'])

  await click(page, 'stale-ref', '#rk')
  await expect.poll(cells).toEqual(['n1X-a', 'n1X-b'])

  await click(page, 'stale-ref', '#rk')
  await expect.poll(cells).toEqual(['n1XX-a', 'n1XX-b'])

  expect(errors).toEqual([])
})

test('主模板结构指令：condition 不变时分支刷新，REMOVE / REPLACE 与 show 守卫正常', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'stale')

  expect(await prelude(page)).toEqual({ lb: 'ALPHA', sh: 'block' })

  await click(page, 'stale-prelude', '#rn')
  await expect.poll(() => prelude(page)).toEqual({ lb: 'BETA', sh: 'block' })
  await click(page, 'stale-prelude', '#rn')
  await expect.poll(() => prelude(page)).toEqual({ lb: 'ALPHA', sh: 'block' })

  await click(page, 'stale-prelude', '#tg')
  await expect.poll(() => prelude(page)).toEqual({ lb: null, sh: 'none' })
  await click(page, 'stale-prelude', '#tg')
  await expect.poll(() => prelude(page)).toEqual({ lb: 'ALPHA', sh: 'block' })

  // 重插之后分支里的依赖仍然活着
  await click(page, 'stale-prelude', '#rn')
  await expect.poll(() => prelude(page)).toEqual({ lb: 'BETA', sh: 'block' })

  expect(errors).toEqual([])
})
