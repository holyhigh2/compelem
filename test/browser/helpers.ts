import type { Page } from '@playwright/test'

/**
 * 浏览器端用例的公共工具。
 *
 * 页面在模块末尾置 `window.__ready = true`（组件已在模块求值时注册），
 * `open()` 等它出现再断言，避免读到首帧之前的空树。
 */
export function watchErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`)
  })
  return errors
}

export async function open(page: Page, name: string): Promise<void> {
  await page.goto(`/pages/${name}.html`)
  await page.waitForFunction(() => (window as any).__ready === true)
}

/** 点击某个 shadow root 内的元素：path 为宿主选择器 + 内部选择器 */
export async function click(page: Page, host: string, inner: string): Promise<void> {
  await page.evaluate(
    ([h, i]: [string, string]) => {
      const root = (document.querySelector(h) as any)?.shadowRoot
      const el = root?.querySelector(i) as HTMLElement | null
      if (!el) throw new Error(`no element ${h} >>> ${i}`)
      el.click()
    },
    [host, inner] as [string, string]
  )
}

/**
 * 某个节点上注册的原生监听类型（走 CDP `DOMDebugger.getEventListeners`）。
 * 委托机制只能这样验证：行为一致但监听器挂在 shadowRoot 而非每个元素上。
 */
export async function listenerTypes(page: Page, expression: string): Promise<string[]> {
  const cdp = await page.context().newCDPSession(page)
  try {
    const { result } = await cdp.send('Runtime.evaluate', { expression })
    if (!result.objectId) return []
    const { listeners } = await cdp.send('DOMDebugger.getEventListeners', {
      objectId: result.objectId,
      depth: 0,
      pierce: false
    })
    return [...new Set((listeners || []).map((l: any) => l.type as string))]
  } finally {
    await cdp.detach()
  }
}
