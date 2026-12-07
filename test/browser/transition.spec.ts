import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { click, open, watchErrors } from './helpers'

/** 记录 `#b` shadow 内 class / data-ce-leaving 的每次变化，避免和 rAF 抢时序 */
async function recordClasses(page: Page) {
  await page.evaluate(() => {
    const sr = document.querySelector('#b')!.shadowRoot!
    const log: Array<{ cls: string; leaving: boolean }> = []
    ;(window as any).__clsLog = log
    const push = () => {
      const el = sr.querySelector('.stage-open .box')
      if (el) log.push({ cls: el.className, leaving: el.hasAttribute('data-ce-leaving') })
    }
    new MutationObserver(push).observe(sr, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class', 'data-ce-leaving']
    })
  })
}

const clsLog = (page: Page) => page.evaluate(() => (window as any).__clsLog as Array<{ cls: string; leaving: boolean }>)

const openBox = (page: Page) =>
  page.evaluate(() => {
    const sr = document.querySelector('#b')!.shadowRoot!
    const el = sr.querySelector('.stage-open .box') as HTMLElement | null
    if (!el) return null
    return {
      cls: el.className,
      leaving: el.hasAttribute('data-ce-leaving'),
      anims: el.getAnimations().length
    }
  })

test('ifTrue enter：挂 enter-from/active 类、真的产生动画，落定后类被摘掉且节点留下', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'transition')
  await recordClasses(page)

  await click(page, '#b', '#tg-open')
  // 动画进行中：类与动画对象都在
  await page.waitForTimeout(60)
  const during = await openBox(page)
  expect(during).not.toBeNull()
  expect(during!.cls).toContain('ce-fade-enter-active')
  expect(during!.anims).toBeGreaterThan(0)

  // 落定：类摘掉，节点留下
  await expect
    .poll(async () => (await openBox(page))?.cls.includes('-active') ?? null, { timeout: 3000 })
    .toBe(false)
  expect(await openBox(page)).not.toBeNull()

  const log = await clsLog(page)
  expect(log.some((e) => e.cls.includes('ce-fade-enter-from'))).toBe(true)

  expect(errors).toEqual([])
})

test('ifTrue leave：离场期间节点带 data-ce-leaving 仍占位，动画结束后才移除', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'transition')

  await click(page, '#b', '#tg-open')
  await expect.poll(async () => (await openBox(page))?.cls.includes('-active') ?? null).toBe(false)

  await click(page, '#b', '#tg-open')
  await page.waitForTimeout(60)
  const leaving = await openBox(page)
  expect(leaving).not.toBeNull()
  expect(leaving!.leaving).toBe(true)
  expect(leaving!.cls).toContain('ce-fade-leave-active')
  expect(leaving!.anims).toBeGreaterThan(0)

  await expect.poll(() => openBox(page), { timeout: 3000 }).toBeNull()

  expect(errors).toEqual([])
})

test('delay：内联 transition-delay 真的写上去，落定后还原', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'transition')

  const delayOf = () =>
    page.evaluate(() => {
      const el = document.querySelector('#b')!.shadowRoot!.querySelector('.delayed-box') as HTMLElement | null
      return el ? el.style.transitionDelay : null
    })

  await click(page, '#b', '#tg-delay')
  await page.waitForTimeout(40)
  expect(await delayOf()).toBe('80ms')

  await expect.poll(delayOf, { timeout: 3000 }).not.toBe('80ms')

  expect(errors).toEqual([])
})

test('ifElse 换分支：新旧短暂并存，旧分支带 data-ce-leaving，落定后只剩新分支', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'transition')

  const branchState = () =>
    page.evaluate(() => {
      const sr = document.querySelector('#b')!.shadowRoot!
      const t = sr.querySelector('.branch-true')
      const f = sr.querySelector('.branch-false')
      return { t: !!t, f: !!f, tLeaving: t?.hasAttribute('data-ce-leaving') ?? false }
    })

  await click(page, '#b', '#tg-branch')
  await page.waitForTimeout(60)
  expect(await branchState()).toMatchObject({ t: true, f: true, tLeaving: true })

  await expect.poll(() => branchState(), { timeout: 3000 }).toMatchObject({ t: false, f: true })

  // 再切回来
  await click(page, '#b', '#tg-branch')
  await expect.poll(() => branchState(), { timeout: 3000 }).toMatchObject({ t: true, f: false })

  expect(errors).toEqual([])
})

test('show：淡出结束后才 display:none；初始内联 display:none 的元素恢复成块级', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'transition')

  const displays = () =>
    page.evaluate(() => {
      const sr = document.querySelector('#b')!.shadowRoot!
      const box = sr.querySelector('.show-box') as HTMLElement
      const none = sr.querySelector('.show-none') as HTMLElement
      return {
        box: getComputedStyle(box).display,
        boxLeaving: box.classList.contains('ce-fade-leave-active'),
        none: getComputedStyle(none).display
      }
    })

  // 首屏：show(false) 直切 display:none，不入场
  expect(await displays()).toMatchObject({ box: 'none', none: 'none' })

  await click(page, '#b', '#tg-show')
  await page.waitForTimeout(60)
  // 显示时先恢复 display 再淡入；初始内联 none 的 div 必须回到 block（不能降成 inline）
  expect(await displays()).toMatchObject({ box: 'block', none: 'block' })

  await click(page, '#b', '#tg-show')
  await page.waitForTimeout(60)
  // 隐藏：淡出期间仍占位（display 不是 none），类为 leave-active
  expect(await displays()).toMatchObject({ box: 'block', boxLeaving: true })

  await expect.poll(async () => (await displays()).box, { timeout: 3000 }).toBe('none')

  expect(errors).toEqual([])
})

test('forEach 批量插入：--ce-i 按批内下标分配，落定后移除', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'transition')

  const stagger = () =>
    page.evaluate(() =>
      [...document.querySelector('#b')!.shadowRoot!.querySelectorAll('.list .li')].map((el) =>
        (el as HTMLElement).style.getPropertyValue('--ce-i')
      )
    )

  await click(page, '#b', '#add-items')
  await page.waitForTimeout(40)
  expect(await stagger()).toEqual(['0', '1', '2'])

  await expect.poll(stagger, { timeout: 3000 }).toEqual(['', '', ''])

  expect(errors).toEqual([])
})

test('函数型插槽换内容：旧节点先离场（data-ce-leaving）、新旧短暂并存，落定收敛为 1 个', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'transition')

  const slotState = () =>
    page.evaluate(() => {
      const host = document.querySelector('#s')!.shadowRoot!.querySelector('t-slot-host')!
      const boxes = [...host.querySelectorAll(':scope > .sbox')]
      return {
        count: boxes.length,
        leaving: boxes.some((b) => b.hasAttribute('data-ce-leaving')),
        text: boxes.find((b) => !b.hasAttribute('data-ce-leaving'))?.textContent?.trim() ?? null
      }
    })

  expect(await slotState()).toMatchObject({ count: 1, text: 'v1' })

  await click(page, '#s', '#swap')
  await page.waitForTimeout(60)
  expect(await slotState()).toMatchObject({ count: 2, leaving: true, text: 'v2' })

  await expect.poll(() => slotState(), { timeout: 3000 }).toMatchObject({ count: 1, text: 'v2' })

  expect(errors).toEqual([])
})

test('withViewTransition：data-ce-vt 只在过渡期间存在，内容同步更新', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'transition')

  // 属性一闪而过，用 MutationObserver 记账
  await page.evaluate(() => {
    const log: Array<string | null> = []
    ;(window as any).__vtLog = log
    log.push(document.documentElement.getAttribute('data-ce-vt'))
    new MutationObserver(() => log.push(document.documentElement.getAttribute('data-ce-vt'))).observe(
      document.documentElement,
      { attributes: true, attributeFilter: ['data-ce-vt'] }
    )
  })

  await page.evaluate(() => (document.querySelector('#v')!.shadowRoot!.querySelector('#vt') as HTMLElement).click())
  await expect
    .poll(() => page.evaluate(() => document.querySelector('#v')!.shadowRoot!.querySelector('.vt-stage')!.textContent))
    .toBe('b')

  const log = await page.evaluate(() => (window as any).__vtLog as Array<string | null>)
  expect(log[0]).toBeNull()
  expect(log).toContain('fade')
  // 收尾必须把标记摘干净
  await expect
    .poll(() => page.evaluate(() => document.documentElement.getAttribute('data-ce-vt')), { timeout: 3000 })
    .toBeNull()

  expect(errors).toEqual([])
})

test('元素自带无限动画时，离场不等它：按自有过渡时长落定', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'transition')

  const spinBox = () =>
    page.evaluate(() => {
      const el = document.querySelector('#b')!.shadowRoot!.querySelector('.stage-spin .box') as HTMLElement | null
      return el ? { cls: el.className, anims: el.getAnimations().length } : null
    })

  await click(page, '#b', '#tg-spin')
  // 入场阶段：元素上确实挂着动画（含无限 spin）
  await expect.poll(async () => (await spinBox())?.anims ?? 0).toBeGreaterThan(0)

  await click(page, '#b', '#tg-spin')
  // fade 只有 180ms：无限动画若被算成「等它结束」，会拖到超时兜底（≥1s）
  await page.waitForTimeout(600)
  expect(await spinBox()).toBeNull()
  expect(errors).toEqual([])
})

test('入场未落定就删：先取消入场，节点按离场路径移除且不留过渡类', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'transition')

  await click(page, '#b', '#tg-open')
  // 入场 180ms，这里在它中途删掉
  await page.waitForTimeout(40)
  const during = await openBox(page)
  expect(during).not.toBeNull()
  expect(during!.cls).toContain('ce-fade-enter-active')

  await click(page, '#b', '#tg-open')
  // 离场正常起步（旧的入场被取消，不是被忽略）
  const leaving = await page.evaluate(() => {
    const el = document.querySelector('#b')!.shadowRoot!.querySelector('.stage-open .box') as HTMLElement | null
    return el ? { cls: el.className, leaving: el.hasAttribute('data-ce-leaving') } : null
  })
  expect(leaving).not.toBeNull()
  expect(leaving!.leaving).toBe(true)
  // 入场类必须已被摘掉，不能与离场类并存
  expect(leaving!.cls).not.toContain('enter-active')

  await expect.poll(async () => openBox(page), { timeout: 3000 }).toBeNull()
  expect(errors).toEqual([])
})

test.describe('prefers-reduced-motion: reduce', () => {
  test.use({ reducedMotion: 'reduce' })

  test('降级为同步路径：不挂过渡类、不留动画、离场立即移除', async ({ page }) => {
    const errors = watchErrors(page)
    await open(page, 'transition')

    await click(page, '#b', '#tg-open')
    const info = await openBox(page)
    expect(info).not.toBeNull()
    expect(info!.cls.includes('-enter-active')).toBe(false)
    expect(info!.anims).toBe(0)

    await click(page, '#b', '#tg-open')
    // 同步落定：点击返回时节点已经不在了
    expect(await openBox(page)).toBeNull()

    expect(errors).toEqual([])
  })
})
