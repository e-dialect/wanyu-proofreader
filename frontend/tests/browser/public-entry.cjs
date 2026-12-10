const assert = require('node:assert/strict')
const { mkdir } = require('node:fs/promises')
const path = require('node:path')
const { chromium } = require('playwright')

const base = process.env.REVIEW_BASE_URL || 'http://127.0.0.1:5173'
const output = process.env.PUBLIC_ENTRY_SCREENSHOTS || 'output/playwright/public-entry'

async function checkGuest(browser, width, colorScheme) {
  const page = await browser.newPage({
    viewport: { width, height: 844 },
    colorScheme,
    reducedMotion: 'reduce'
  })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  let providerReads = 0,
    capabilityReads = 0
  await page.route('**/api/fangji/auth/providers', (route) => {
    if (++providerReads === 1) return route.fulfill({ status: 503, json: {} })
    return route.fulfill({ json: { providers: [{ id: 'example', name: '示例平台' }] } })
  })
  await page.route('**/api/fangji/auth/capabilities', (route) => {
    if (++capabilityReads === 1) return route.fulfill({ status: 503, json: {} })
    return route.fulfill({ json: { emailActionsEnabled: capabilityReads === 2 } })
  })

  await page.goto(base + '/outdated-link?fixture=1#section')
  await page.getByRole('heading', { name: '找不到这个页面' }).waitFor()
  assert.equal(await page.title(), '找不到这个页面 — 万语校坊')
  assert.equal(new URL(page.url()).pathname, '/outdated-link')
  const loginLink = page.getByRole('link', { name: '前往登录' })
  await loginLink.focus()
  await page.screenshot({ path: path.join(output, 'entry-' + width + '.png') })
  await page.keyboard.press('Enter')
  const account = page.getByLabel('昵称或邮箱')
  const password = page.getByLabel('密码', { exact: true })
  const retry = page.getByRole('button', { name: '重新加载登录方式' })
  await retry.waitFor()
  await account.fill('合成校对员')
  await password.fill('fixture-only')
  assert.ok(await page.getByRole('button', { name: '登录', exact: true }).isEnabled())
  await retry.focus()
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: '示例平台', exact: true }).waitFor()
  assert.equal(providerReads, 2)
  assert.equal(await account.inputValue(), '合成校对员')
  assert.equal(await password.inputValue(), 'fixture-only')

  await page.getByRole('link', { name: '忘记密码／恢复账号' }).click()
  const retryService = page.getByRole('button', { name: '重新检查' })
  await retryService.waitFor()
  assert.equal(await page.getByRole('button', { name: '发送恢复邮件' }).count(), 0)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await retryService.focus()
  await page.screenshot({ path: path.join(output, 'account-' + width + '.png') })
  await page.keyboard.press('Enter')
  await page.getByRole('textbox', { name: '邮箱', exact: true }).waitFor()
  assert.equal(capabilityReads, 2)
  await page.reload()
  await page.getByText(/本站尚未启用邮箱恢复/).waitFor()
  assert.equal(await retryService.count(), 0)
  assert.deepEqual(errors, [])
  await page.close()
}

async function checkSignedIn(browser) {
  const page = await browser.newPage()
  const record = { id: 'synthetic-user', collectionName: 'users', role: 'user', name: '入口测试' }
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const token = encode({ alg: 'HS256' }) + '.' + encode({ exp: 4102444800 }) + '.synthetic'
  await page.addInitScript(
    (auth) => localStorage.setItem('pocketbase_auth', JSON.stringify(auth)),
    { record, token }
  )
  await page.route('**/api/collections/users/auth-refresh', (route) =>
    route.fulfill({ json: { record, token } })
  )
  await page.goto(base + '/outdated-link')
  const link = page.getByRole('link', { name: '返回工作台' })
  await link.waitFor()
  assert.equal(await link.getAttribute('href'), '/workspace')
  assert.equal(await page.getByRole('link', { name: '前往登录' }).count(), 0)
  await page.close()
}

async function main() {
  await mkdir(output, { recursive: true })
  const browser = await chromium.launch({
    headless: true,
    channel: process.env.BROWSER_CHANNEL || 'chrome'
  })
  try {
    await checkGuest(browser, 390, 'light')
    await checkGuest(browser, 320, 'dark')
    await checkGuest(browser, 1440, 'light')
    await checkSignedIn(browser)
    console.log(
      'PASS: unknown routes, role-appropriate return links, provider retry with retained input, and recoverable versus disabled email service'
    )
  } finally {
    await browser.close()
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
