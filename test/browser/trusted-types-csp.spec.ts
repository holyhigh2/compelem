import { expect, test } from '@playwright/test'

/**
 * Trusted Types 的端到端验证。
 *
 * 三格 iframe 加载**同一份** `tt-frame.ts`（同一个 `<tt-card>` 组件），只有文档 CSP 不同：
 * A 无 CSP；B `require-trusted-types-for 'script'; trusted-types 'none'`；
 * C 同样的强制 TT，但放行 `compelem`。
 *
 * 单测（happy-dom）只能验证「策略名固定为 compelem」「策略创建失败时退回裸字符串」，
 * 验不了「浏览器真的会拒绝」——这一段只能在真浏览器里跑，且必须由 CSP 文档承载，
 * 所以把它做成 iframe 矩阵而不是三个独立页。
 */
test('Trusted Types：强制 TT 而未放行策略名时首屏建树失败，放行后正常', async ({ page }) => {
  await page.goto('/pages/tt-demo.html')
  await page.waitForFunction(() => (window as any).__ttAllReady === true, null, { timeout: 15_000 })
  const out = await page.evaluate(() => (window as any).__ttReport())

  // A) 基线：没有 CSP，组件照常建树，裸字符串写入不被拦
  expect(out.a.enforced).toBe(false)
  expect(out.a.rendered).toBe(true)
  expect(out.a.text).toContain('首屏建树成功')

  // B) 强制 TT 但白名单里没有 compelem：策略建不出来 → 退回裸字符串 → 被平台拒绝
  expect(out.b.enforced).toBe(true)
  expect(out.b.rendered).toBe(false)
  expect(out.b.policyPath).toBe('blocked')
  expect(out.b.errors.join(' ')).toContain('TrustedHTML')
  // compelem 自己那条告警也要出现（DEV），指引使用者去放行策略名
  expect(out.b.warns.join(' ')).toContain('compelem')

  // C) 只多放行一个策略名：经策略的写入通过，裸字符串仍然被拒
  expect(out.c.enforced).toBe(true)
  expect(out.c.policyPath).toBe('allowed')
  expect(out.c.rendered).toBe(true)
  expect(out.c.text).toContain('首屏建树成功')
  expect(out.c.errors).toEqual([])
})
