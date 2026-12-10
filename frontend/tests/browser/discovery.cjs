const assert = require('node:assert/strict')
const { mkdir } = require('node:fs/promises')
const path = require('node:path')
const { chromium } = require('playwright')

const baseUrl = process.env.REVIEW_BASE_URL || 'http://localhost:5173'
const output = path.resolve(__dirname, '../../../output/playwright/discovery')

async function checkPagination(browser) {
  const page = await browser.newPage({ viewport: { width: 320, height: 844 } })
  await page.goto(`${baseUrl}/tests/fixtures/discovery.html`)
  const refresh = page.getByRole('button', { name: '刷新', exact: true })
  const list = page.getByRole('region', { name: '项目列表' })
  await list.waitFor()
  await page.evaluate(() => {
    for (let number = 3; number <= 49; number++) {
      window.discoveryFixture.projects.push({
        id: `page-project-${number}`,
        name: `目录项目 ${number}`,
        access_mode: 'public',
        description: number === 49 ? '唯一的分页样本' : '',
        capabilities: {}
      })
    }
  })
  await refresh.click()
  const pager = page.getByRole('navigation', { name: '项目目录分页' })
  const next = pager.getByRole('button', { name: '下一页' })
  await pager.waitFor()
  const password = page.getByRole('form', { name: '口令体验项目' }).getByLabel('项目口令')
  await password.fill('保留这个口令')
  assert.equal(await list.getByRole('form').count(), 24)
  await next.press('Enter')
  await list.getByRole('heading', { name: '目录项目 25', exact: true }).waitFor()
  assert.equal(await list.evaluate((el) => el === document.activeElement), true)
  await pager.getByRole('button', { name: '上一页' }).press('Enter')
  assert.equal(await password.inputValue(), '保留这个口令')
  await next.click()
  const search = page.getByRole('searchbox', { name: '搜索项目名称或简介' })
  await search.fill('唯一的分页样本')
  const last = list.getByRole('form', { name: '目录项目 49' })
  await last.waitFor()
  assert.equal(await list.getByRole('form').count(), 1)
  assert.equal(await pager.count(), 0)
  await page.getByRole('button', { name: '清除搜索' }).click()
  assert.equal(await password.inputValue(), '保留这个口令')
  await next.click()
  await page.getByRole('link', { name: '我的项目', exact: true }).click()
  await page.getByRole('link', { name: '可加入', exact: true }).click()
  await password.waitFor()
  const jump = pager.getByRole('textbox')
  await jump.fill('3')
  await jump.press('Enter')
  await last.getByRole('button', { name: '加入项目' }).click()
  await page.getByText('已加入 目录项目 49', { exact: true }).waitFor()
  await list.getByRole('heading', { name: '目录项目 25', exact: true }).waitFor()
  assert.match(await pager.innerText(), /第 2 \/ 2 页/)
  await page.evaluate(() => {
    window.discoveryFixture.projects.splice(12)
  })
  await refresh.click()
  await pager.waitFor({ state: 'detached' })
  assert.equal(await list.getByRole('form').count(), 12)
  assert.equal(await password.inputValue(), '保留这个口令')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320)
  await page.close()
}

async function main() {
  await mkdir(output, { recursive: true })
  const browser = await chromium.launch({
    headless: true,
    channel: process.env.BROWSER_CHANNEL || 'chrome'
  })
  try {
    await checkPagination(browser)
    for (const mobile of [false, true]) {
      const page = await browser.newPage({
        viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }
      })
      const errors = []
      const apiRequests = []
      page.on('pageerror', (error) => errors.push(error.message))
      await page.route('**/api/**', (route) => {
        apiRequests.push(route.request().url())
        return route.abort()
      })
      await page.goto(`${baseUrl}/tests/fixtures/discovery.html`)
      const passwordProject = page.getByRole('form', { name: '口令体验项目', exact: true })
      const publicProject = page.getByRole('form', { name: '公开体验项目', exact: true })
      const password = passwordProject.getByLabel('项目口令')
      const requests = page.locator('#requests')
      const pageWidth = mobile ? 390 : 1440
      assert.ok(
        await page
          .locator('.work-catalog')
          .evaluate((element) => element.getBoundingClientRect().width <= 1200)
      )
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true
      )
      assert.ok(
        (await passwordProject.boundingBox()).y < (mobile ? 360 : 300),
        'Projects remain visible without scrolling past a large heading'
      )
      await page.screenshot({
        path: path.join(output, `${mobile ? 'mobile' : 'desktop'}-normal.png`),
        fullPage: true
      })

      const search = page.getByRole('searchbox', { name: '搜索项目名称或简介' })
      await password.fill('input-to-preserve')
      await search.fill('公开')
      await passwordProject.waitFor({ state: 'detached' })
      await publicProject.waitFor()
      await page.getByRole('status').filter({ hasText: '找到 1 个项目' }).waitFor()
      await search.fill('虚构')
      await passwordProject.waitFor()
      await publicProject.waitFor()
      await search.fill('无匹配项目')
      await page.getByText('没有匹配的项目。请更换关键词或清除搜索。').waitFor()
      assert.equal(await page.getByRole('form').count(), 0)
      await page.getByRole('button', { name: '清除搜索' }).press('Enter')
      assert.equal(await search.evaluate((element) => element === document.activeElement), true)
      assert.equal(await password.inputValue(), 'input-to-preserve')

      await password.fill('wrong-passphrase')
      await password.press('Enter')
      await password.press('Enter')
      assert.equal(await requests.innerText(), '加入请求：1', 'Repeated Enter started another join')
      assert.equal(await publicProject.getByRole('button', { name: '加入项目' }).isDisabled(), true)
      await passwordProject.getByRole('alert').waitFor()
      assert.match(await passwordProject.getByRole('alert').innerText(), /项目口令不正确/)
      assert.equal(
        await password.getAttribute('aria-describedby'),
        await passwordProject.getByRole('alert').getAttribute('id')
      )
      assert.equal(await password.inputValue(), 'wrong-passphrase', 'Failure cleared the input')
      assert.equal(
        await passwordProject.getByRole('button', { name: '加入项目', exact: true }).isEnabled(),
        true
      )
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
        `${pageWidth}px error feedback must not widen the page`
      )
      await page.screenshot({
        path: path.join(output, `${mobile ? 'mobile' : 'desktop'}-error.png`),
        fullPage: true
      })

      await page.evaluate(() => {
        window.discoveryFixture.failCatalogRefresh = true
      })
      const joined = page.locator('.project-joined-banner')
      const myProjects = joined.getByRole('link', { name: '查看我的项目', exact: true })
      const start = joined.getByRole('link', { name: '开始校对', exact: true })
      await password.fill('demo-passphrase')
      await password.press('Enter')
      await password.press('Enter')
      assert.equal(await requests.innerText(), '加入请求：2')
      await joined.getByText('已加入 口令体验项目', { exact: true }).waitFor()
      await passwordProject.waitFor({ state: 'detached' })
      assert.equal(
        await joined.getByRole('status').evaluate((node) => node === document.activeElement),
        true
      )
      assert.equal(
        await start.getAttribute('href'),
        '/tasks?project=password-project&view=available'
      )

      const button = publicProject.getByRole('button', { name: '加入项目' })
      await button.click()
      await joined.getByText('已加入 公开体验项目', { exact: true }).waitFor()
      assert.equal(await requests.innerText(), '加入请求：3')
      await publicProject.waitFor({ state: 'detached' })
      await page.getByText('目前没有可加入的项目', { exact: true }).waitFor()
      await page
        .getByRole('alert')
        .getByText('项目目录刷新失败，请重试。', { exact: true })
        .waitFor()
      await page.getByText('项目目录未更新，当前显示上次结果。', { exact: true }).waitFor()
      assert.equal(await start.getAttribute('href'), '/tasks?project=public-project&view=available')
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
        `${pageWidth}px joined feedback must not widen the page`
      )
      await page.screenshot({
        path: path.join(output, `${mobile ? 'mobile' : 'desktop'}-joined.png`),
        fullPage: true
      })
      await myProjects.click()
      for (const project of [passwordProject, publicProject]) {
        const work = project.getByRole('link', { name: '进入校对', exact: true })
        await work.waitFor()
        assert.match(await project.innerText(), /已加入此项目/)
      }
      await page.evaluate(() => {
        window.discoveryFixture.failCatalogRefresh = false
      })
      await page.getByRole('button', { name: '重新加载', exact: true }).click()
      await page.getByRole('alert').waitFor({ state: 'detached' })
      assert.equal(await passwordProject.count(), 1)
      assert.equal(await publicProject.count(), 1)
      await publicProject.getByRole('link', { name: '进入校对', exact: true }).click()
      await page.getByText('合成导航目标', { exact: true }).waitFor()
      assert.deepEqual(errors, [])
      assert.deepEqual(apiRequests, [], 'Fixture made a real API request')
      await page.close()
    }
    console.log(
      `PASS: desktop/mobile join and keyboard flow, two memberships during a refresh failure, retry and task navigation. Screenshots: ${output}`
    )
  } finally {
    await browser.close()
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
