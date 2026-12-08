const assert = require('node:assert/strict')
const path = require('node:path')
const { chromium } = require('playwright')

async function fillLogin(page) {
  await page.getByLabel('昵称或邮箱', { exact: true }).fill('motion-fixture')
  await page.getByLabel('密码', { exact: true }).fill('MotionFixture123!')
}

async function main() {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL })
  try {
    const page = await browser.newPage({ reducedMotion: 'no-preference' })
    await page.addInitScript(() => {
      // Keep the actual browser animations observable even on a slow CI runner.
      window.routeEntries = []
      const animate = Element.prototype.animate
      Element.prototype.animate = function (...args) {
        const entry = animate.apply(this, args)
        if (entry.id === 'route-entry') window.routeEntries.push(entry)
        return entry
      }
    })
    await page.goto(process.env.REVIEW_BASE_URL + '/login')
    const login = page.getByRole('button', { name: '登录', exact: true })
    await login.hover()
    assert.ok(await login.isDisabled())
    assert.equal(await login.evaluate((el) => getComputedStyle(el).scale), 'none')
    await fillLogin(page)
    await login.hover()
    await page.waitForFunction(
      () => Number(getComputedStyle(document.querySelector('button[type=submit]')).scale) > 1.02
    )
    await page.mouse.down()
    await page.waitForFunction(
      () => Number(getComputedStyle(document.querySelector('button[type=submit]')).scale) < 0.99
    )
    await page.mouse.move(0, 0)
    await page.mouse.up()
    await page.waitForFunction(
      () => getComputedStyle(document.querySelector('button[type=submit]')).scale === 'none'
    )

    await page.getByRole('link', { name: '立即注册' }).click()
    await page.waitForFunction(() =>
      window.routeEntries.some((a) => a.effect.target.matches('.auth-content'))
    )
    assert.equal(await page.evaluate(() => document.activeElement.id), 'main-content')
    await page.evaluate(() => {
      const animation = window.routeEntries.at(-1)
      animation.pause()
      animation.currentTime = animation.effect.getTiming().duration / 3
    })
    await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, 'registration-entry.png') })
    await page.evaluate(() => window.routeEntries.at(-1).play())

    await page.emulateMedia({ reducedMotion: 'reduce' })
    const before = await page.evaluate(() => window.routeEntries.length)
    await page.getByRole('link', { name: '直接登录' }).click()
    await login.waitFor()
    assert.equal(await page.evaluate(() => document.activeElement.id), 'main-content')
    await fillLogin(page)
    await login.hover()
    assert.equal(await login.evaluate((el) => getComputedStyle(el).scale), 'none')
    assert.equal(await page.evaluate(() => window.routeEntries.length), before)

    const touch = await browser.newPage({
      isMobile: true,
      hasTouch: true,
      viewport: { width: 390, height: 844 }
    })
    await touch.goto(process.env.REVIEW_BASE_URL + '/register')
    const register = touch.getByRole('button', { name: '注册', exact: true })
    await register.tap()
    assert.equal(await register.evaluate((el) => getComputedStyle(el).scale), 'none')
    console.log('PASS: route entry, landmark focus, mouse hover/reset, reduced motion and touch')
  } finally {
    await browser.close()
  }
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
