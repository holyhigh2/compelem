import { expect, test } from '@playwright/test'
import { open, watchErrors } from './helpers'

/**
 * 单实例契约：双运行时副本 = 两个调度岛，
 * `registerRuntime()` 必须检出第二份并**恰好告警一次**。
 *
 * 页面把 `runtime-identity.ts` 以 `?dup=1 / ?dup=2` 加载为两个模块实例
 * （真实浏览器 ESM 双实例，不是 resetModules 模拟），各调一次登记。
 */
test('双运行时副本共存：第二份被检出，duplicate 计数与告警都恰好一次', async ({ page }) => {
  const errors = watchErrors(page)
  const warnings: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'warning') warnings.push(m.text())
  })
  await open(page, 'dual-runtime')

  const result = await page.evaluate(() => (window as any).__dupe)
  expect(result).toEqual({ first: false, second: true, duplicates: 1 })

  const dupeWarnings = warnings.filter((w) => w.includes('multiple runtime instances'))
  expect(dupeWarnings.length).toBe(1)
  expect(dupeWarnings[0]).toContain('Deduplicate compelem')
  expect(errors).toEqual([])
})
