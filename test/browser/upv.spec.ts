import { expect, test } from '@playwright/test'
import { click, open, watchErrors } from './helpers'

const rows = (page: any) =>
  page.evaluate(() => {
    const sr = document.querySelector('upv-probe')!.shadowRoot!
    return [...sr.querySelectorAll('.row')].map((row) => ({
      id: row.getAttribute('data-id'),
      nm: row.querySelector('.nm')?.textContent ?? null,
      cd: row.querySelector('.cd')?.textContent ?? null,
      cls: [...row.querySelectorAll('.cl')].map((i) => i.textContent)
    }))
  })

test('同一子模板内三种取值的更新点都要跟着行对象刷新', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'upv')

  expect(await rows(page)).toEqual([{ id: '1', nm: 'n1', cd: 'n1', cls: ['n1-a', 'n1-b'] }])

  await click(page, 'upv-probe', '#rep')
  await expect
    .poll(() => rows(page))
    .toEqual([{ id: '1', nm: 'n1X', cd: 'n1X', cls: ['n1X-aX', 'n1X-bX'] }])

  expect(errors).toEqual([])
})
