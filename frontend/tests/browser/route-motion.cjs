const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const { chromium } = require('playwright')
const { installReviewRoutes } = require('./reviewFixture.cjs')

async function fillLogin(page) {
  await page.getByLabel('昵称或邮箱', { exact: true }).fill('motion-fixture')
  await page.getByLabel('密码', { exact: true }).fill('MotionFixture123!')
}

async function checkLoginMethods(page) {
  const local = page.getByRole('button', { name: '万语校坊账号', exact: true })
  const external = page.getByRole('button', { name: '外部测试账号', exact: true })
  await fillLogin(page)
  for (const [button, sign] of [
    [external, 1],
    [local, -1]
  ]) {
    await button.click()
    await page.waitForFunction((sign) => {
      const slide = window.routeEntries.at(-1)
      return (
        slide?.effect.target.matches('form') &&
        Math.sign(parseFloat(slide.effect.getKeyframes()[0].translate)) === sign
      )
    }, sign)
    assert.equal(await button.getAttribute('aria-pressed'), 'true')
    assert.equal(await page.locator('#login-account').inputValue(), 'motion-fixture')
    assert.equal(await page.locator('#login-password').inputValue(), '')
  }
  // Reversing part-way through travel should pick up the face where it was painted.
  const delta = await page.locator('.auth-methods').evaluate(async (group) => {
    const [first, second] = group.querySelectorAll('button')
    const marker = group.querySelector('.switch-face')
    for (const animation of marker.getAnimations()) animation.finish()
    async function freeze(button, progress) {
      button.click()
      await Promise.resolve()
      const slide = marker.getAnimations().find((animation) => animation.id === 'switch-selection')
      slide.pause()
      slide.currentTime = slide.effect.getTiming().duration * progress
      return marker.getBoundingClientRect().left
    }
    const midway = await freeze(second, 0.5)
    return Math.abs(midway - (await freeze(first, 0)))
  })
  assert.ok(delta < 1, 'reversing a selection keeps the painted position')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const count = await page.evaluate(() => window.routeEntries.length)
  await external.click()
  assert.equal(await page.evaluate(() => window.routeEntries.length), count)
  assert.deepEqual(
    await page
      .locator('.auth-methods > .switch-face')
      .evaluate((el) =>
        el.getAnimations().map((a) => a.id || a.transitionProperty || a.animationName)
      ),
    []
  )
  await local.click()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
}

async function checkSelectionBounds(page, selector) {
  await page.waitForFunction((selector) => {
    const group = document.querySelector(selector)
    const selected = group.querySelector(
      '[aria-current]:not([aria-current="false"]), [aria-pressed="true"], label:has(> input[type="radio"]:checked)'
    )
    const marker = group.querySelector('.switch-face')
    const control = selected.getBoundingClientRect()
    const face = marker.getBoundingClientRect()
    return (
      !marker.hidden &&
      ['left', 'top', 'width', 'height'].every((key) => Math.abs(control[key] - face[key]) <= 1)
    )
  }, selector)
}

async function checkPracticeChoices(page) {
  const lessons = page.getByRole('navigation', { name: '练习条目' })
  const controls = lessons.getByRole('button')
  const viewport = page.viewportSize()
  const count = await page.evaluate(() => window.routeEntries.length)
  await controls.nth(2).focus()
  await page.keyboard.press('Enter')
  // Reverse while the first slide can still be in flight.
  await controls.nth(1).evaluate((button) => button.click())
  await page.waitForFunction((count) => window.routeEntries.length >= count + 2, count)
  const directions = await page.evaluate(() =>
    window.routeEntries
      .slice(-2)
      .map(
        (animation) =>
          animation.effect.target.matches('.practice-task') &&
          Math.sign(parseFloat(animation.effect.getKeyframes()[0].translate))
      )
  )
  assert.deepEqual(directions, [1, -1])
  await checkSelectionBounds(page, '.practice-lessons')
  await page.setViewportSize({ width: 320, height: 740 })
  await checkSelectionBounds(page, '.practice-lessons')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await page.emulateMedia({ reducedMotion: 'reduce', forcedColors: 'active' })
  const before = await page.evaluate(() => window.routeEntries.length)
  await controls.first().click()
  assert.equal(await page.evaluate(() => window.routeEntries.length), before)
  assert.equal(
    await controls.first().evaluate((el) => getComputedStyle(el).textDecorationLine),
    'underline'
  )
  await checkSelectionBounds(page, '.practice-lessons')
  await page.emulateMedia({ reducedMotion: 'no-preference', forcedColors: 'none' })
  await page.setViewportSize(viewport)
  console.log(
    'PASS: practice choices follow keyboard and rapid changes, reflow at 320px and honor accessibility preferences'
  )
}

async function checkTaskTabs(page) {
  await page.route('**/api/fangji/proofreading-queues?*', (route) =>
    route.fulfill({
      json: {
        items: [],
        page: 1,
        totalPages: 1,
        totalItems: 0,
        summary: { activeProjects: 0, availableProjects: 0, completedItems: 0, totalItems: 0 }
      }
    })
  )
  await page.route('**/api/fangji/my-problems', (route) =>
    route.fulfill({ json: { drafts: [], items: [] } })
  )
  await page.addInitScript(() => {
    const animate = Element.prototype.animate
    window.taskSlides = []
    window.taskSelectionSlides = []
    Element.prototype.animate = function (frames, options) {
      if (this.matches('.task-view-tabs .switch-face'))
        window.taskSelectionSlides.push(frames[0].transform)
      if (options?.id === 'route-entry' && this.matches('[data-route-panel]'))
        window.taskSlides.push(Math.sign(parseFloat(frames[0].translate)))
      return animate.call(this, frames, options)
    }
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(process.env.REVIEW_BASE_URL + '/tasks')
  const tabs = page.getByRole('navigation', { name: '任务视图' })
  for (const label of ['待领取', '问题与草稿', '已提交']) {
    await tabs.getByRole('link', { name: label }).click()
    await tabs.locator('[aria-current="page"]').filter({ hasText: label }).waitFor()
    assert.equal(await tabs.locator('[aria-current="page"]').count(), 1)
    await checkSelectionBounds(page, '.task-view-tabs')
  }
  await page.goBack()
  await page.getByRole('heading', { name: '我的问题与草稿' }).waitFor()
  const empty = page.getByText('还没有服务端草稿或问题报告', { exact: true })
  await empty.waitFor()
  const problems = Promise.withResolvers()
  await page.route(
    '**/api/fangji/my-problems',
    async (request) => {
      await problems.promise
      await request.fulfill({ json: { drafts: [{ id: 'draft1', page_number: 3 }], items: [] } })
    },
    { times: 1 }
  )
  await page.getByRole('button', { name: '刷新问题与草稿' }).click()
  await page.getByText('正在读取问题与草稿…', { exact: true }).waitFor()
  assert.equal(await empty.count(), 0)
  problems.resolve()
  await page.getByRole('button', { name: '恢复任务' }).waitFor()
  assert.equal(await page.getByRole('heading', { name: '我的问题', exact: true }).count(), 0)
  assert.deepEqual(await page.evaluate(() => window.taskSlides), [1, 1, 1, -1])
  assert.equal(await page.evaluate(() => window.taskSelectionSlides.length), 4)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await tabs.getByRole('link', { name: '进行中' }).click()
  await page.getByRole('heading', { name: '继续校对' }).waitFor()
  assert.equal(await page.evaluate(() => window.taskSlides.length), 4)
}

async function checkMeasuredSelection(browser) {
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  await page.addInitScript(() => {
    // Exercise the measured path on a browser with native anchor support.
    const supports = CSS.supports.bind(CSS)
    CSS.supports = (...args) => !String(args[0]).startsWith('anchor-scope:') && supports(...args)
  })
  await page.goto(process.env.REVIEW_BASE_URL + '/learn/first-project')
  const group = page.locator('.practice-lessons')
  await group.getByRole('button').last().click()
  await checkSelectionBounds(page, '.practice-lessons')
  assert.ok(await group.locator('.switch-face').evaluate((el) => el.style.width))
  await page.setViewportSize({ width: 320, height: 740 })
  await checkSelectionBounds(page, '.practice-lessons')
  await page.close()
}

async function checkProjectProblems(page) {
  // Two projects can use the same entry number. Only the selected project's
  // resume actions should be offered, even when the other project has records.
  const records = {
    drafts: ['project1', 'project2'].map((project) => ({
      id: project,
      project,
      page_number: 3,
      stale: project === 'project1'
    })),
    items: ['project1', 'project2'].map((project, i) => ({
      id: project,
      project,
      page_number: 3,
      category: 'source_location',
      description: ['需核对原文页码', '需核对扫描位置'][i],
      issue: { status: project === 'project1' ? 'new' : 'resolved' }
    }))
  }
  records.items.push({
    ...records.items[0],
    id: 'resolved1',
    page_number: 4,
    stale: true,
    description: '扫描页已补正',
    issue: { status: 'resolved', feedback: '已更新页码。' }
  })
  await page.route('**/api/fangji/my-problems', (route) => route.fulfill({ json: records }))
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.addInitScript(() => {
    window.problemFades = []
    const animate = Element.prototype.animate
    Element.prototype.animate = function (frames, options) {
      if (
        options?.id === 'route-entry' &&
        this.parentElement?.closest('[aria-labelledby="problems-title"]')
      ) {
        window.problemFades.push({
          area: this.parentElement.matches('section.card') ? 'reports' : 'lists',
          duration: options.duration,
          fadesIn: frames[0].opacity < frames.at(-1).opacity && frames.at(-1).opacity === 1
        })
      }
      return animate.call(this, frames, options)
    }
  })
  await page.goto(process.env.REVIEW_BASE_URL + '/tasks?project=project1')
  await page
    .getByRole('navigation', { name: '任务视图' })
    .getByRole('link', { name: '问题与草稿' })
    .click()
  const draftActions = page.getByRole('button', { name: '恢复任务', exact: true })
  const all = page.getByRole('link', { name: '查看全部项目', exact: true })
  const firstReport = page.getByText(/需核对原文页码/)
  const secondReport = page.getByText(/需核对扫描位置/)
  await firstReport.waitFor()
  assert.equal(await secondReport.count(), 0)
  assert.equal(await draftActions.count(), 1)
  const status = page.getByRole('combobox', { name: '问题处理状态' })
  const recheck = page.getByRole('switch', { name: '只看需重新核对的记录' })
  const fades = () => page.evaluate(() => window.problemFades)
  const reportFade = { area: 'reports', duration: 120, fadesIn: true }
  const listFade = { ...reportFade, area: 'lists' }
  async function chooseStatus(name) {
    await status.click()
    await page.getByRole('option', { name, exact: true }).click()
  }
  await chooseStatus('处理中')
  await page.getByText('暂无「处理中」的问题报告').waitFor()
  assert.deepEqual(await fades(), [reportFade])
  assert.equal(await draftActions.count(), 1)
  assert.equal(await page.getByRole('button', { name: '回到对应任务' }).count(), 0)
  await chooseStatus('已处理')
  const counts = page.getByText('显示 1 / 2 份问题报告')
  await counts.waitFor()
  await page.reload()
  await counts.waitFor()
  await page.getByText('已更新页码。').waitFor()
  assert.equal(await firstReport.count(), 0)
  assert.equal(await secondReport.count(), 0)
  await recheck.focus()
  await page.keyboard.press('Space')
  const staleCounts = page.getByText('显示 1 / 1 份问题报告')
  await staleCounts.waitFor()
  assert.equal(await recheck.evaluate((el) => el === document.activeElement && el.checked), true)
  assert.equal(await draftActions.count(), 1)
  assert.deepEqual(await fades(), [listFade])
  const thumbTiming = () =>
    recheck.evaluate((el) => getComputedStyle(el, '::before').transitionDuration)
  assert.ok((await thumbTiming()).split(', ').includes('0.18s'))
  await page.screenshot({
    path: path.join(process.env.SCREENSHOT_DIR, 'project-problems.png'),
    animations: 'disabled'
  })
  await all.click()
  await all.waitFor({ state: 'detached' })
  assert.deepEqual(await fades(), [listFade, listFade])
  assert.equal(await draftActions.count(), 1)
  assert.equal(await secondReport.count(), 0)
  await page.goBack()
  await all.waitFor()
  await page.reload()
  await staleCounts.waitFor()
  assert.equal(await recheck.isChecked(), true)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await recheck.uncheck()
  await counts.waitFor()
  assert.ok((await thumbTiming()).split(', ').every((duration) => parseFloat(duration) < 0.001))
  await all.click()
  await secondReport.waitFor()
  await page.getByText('显示 2 / 3 份问题报告').waitFor()
  assert.equal(await draftActions.count(), 2)
  await page.goBack()
  await counts.waitFor()
  await chooseStatus('全部状态')
  await firstReport.waitFor()
  assert.equal(new URL(page.url()).searchParams.has('problemStatus'), false)
  assert.equal(await secondReport.count(), 0)
  assert.equal(await draftActions.count(), 1)

  // Refresh removes the last records in this project while the other still has both types.
  records.items = records.items.filter((item) => item.project !== 'project1')
  records.drafts.shift()
  await page.getByRole('button', { name: '刷新问题与草稿' }).click()
  await page.getByText('这个项目还没有你的草稿或问题报告').waitFor()
  assert.equal(await draftActions.count(), 0)
  assert.equal(await page.getByRole('button', { name: '回到对应任务' }).count(), 0)
  const active = page.getByRole('link', { name: '查看进行中的任务' })
  assert.equal(
    new URL(await active.getAttribute('href'), page.url()).searchParams.get('project'),
    'project1'
  )
  await page.screenshot({
    path: path.join(process.env.SCREENSHOT_DIR, 'project-problems-empty.png')
  })
  await all.click()
  await secondReport.waitFor()
  assert.equal(await draftActions.count(), 1)
  await recheck.check()
  await page.getByText('当前范围没有需要重新核对的记录').waitFor()
  assert.equal(await draftActions.count(), 0)
  assert.equal(await secondReport.count(), 0)
  await recheck.uncheck()
  await secondReport.waitFor()
  assert.deepEqual(
    await fades(),
    [],
    'reduced motion skips project, status and recheck result fades'
  )
  console.log('PASS: project, status and recheck filters preserve scope and honor reduced motion')
}

async function checkAccessModeCards(page) {
  await page.goto(process.env.REVIEW_BASE_URL + '/admin/projects/new')
  const group = page.getByRole('group', { name: '访问方式' })
  const members = group.getByRole('radio', { name: /指定成员/ })
  const open = group.getByRole('radio', { name: /公开加入/ })
  const gated = group.getByRole('radio', { name: /口令加入/ })
  const password = page.locator('#new-project-password')
  await members.focus()
  await page.keyboard.press('ArrowRight')
  assert.equal(await open.isChecked(), true)
  await gated.check()
  await password.fill('example-fixture')
  await checkSelectionBounds(page, '.access-mode-grid')
  await open.check()
  await password.waitFor({ state: 'hidden' })
  assert.equal(await password.isDisabled(), true)
  await gated.check()
  assert.equal(await password.inputValue(), 'example-fixture')
  await checkSelectionBounds(page, '.access-mode-grid')
  console.log('PASS: native radio keyboard navigation, card marker and conditional password field')
}

async function checkProjectPdfFullscreen(page) {
  const pdf = Buffer.from(
    (await fs.readFile(path.join(__dirname, '../fixtures/review-pdf.base64'), 'utf8')).trim(),
    'base64'
  )
  const project = 'project1'
  const auth = {
    token: `fixture.${Buffer.from(JSON.stringify({ exp: 4102444800 })).toString('base64')}.fixture`,
    record: { id: 'frame-fixture', role: 'user', name: '合成管理员' }
  }
  await installReviewRoutes(page)
  await page.addInitScript(
    (auth) => localStorage.setItem('pocketbase_auth', JSON.stringify(auth)),
    auth
  )
  await page.route('**/api/collections/users/auth-refresh', (route) =>
    route.fulfill({ json: auth })
  )
  await page.route('**/api/fangji/access-context', (route) =>
    route.fulfill({
      json: { managedProjectIds: [project], proofreadingProjectIds: [], canCreateProjects: true }
    })
  )
  await page.route(`**/api/fangji/projects/${project}`, (route) =>
    route.fulfill({ json: { id: project, name: '合成项目', capabilities: { canManage: true } } })
  )
  await page.route('**/api/collections/project_files/records?*', (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: 'file1',
            collectionName: 'project_files',
            project,
            file: 'synthetic.pdf',
            page_count: 2,
            status: 'ready',
            is_primary: true
          }
        ]
      }
    })
  )
  await page.route('**/api/files/token', (route) => route.fulfill({ json: { token: 'fixture' } }))
  await page.route('**/api/files/project_files/file1/synthetic.pdf?*', (route) =>
    route.fulfill({ contentType: 'application/pdf', body: pdf })
  )
  await page.goto(
    `${process.env.REVIEW_BASE_URL}/admin/projects/${project}?section=materials&view=import&method=pdf`
  )
  const frame = page.locator('.page-frame')
  await frame.locator('.trail-gold').evaluate(async (el) => {
    const [animation] = el.getAnimations()
    await animation.finished
  })
  const methods = page.getByRole('group', { name: '导入方式' })
  await methods.getByRole('button', { name: /导入结构化文本/ }).click()
  await page.waitForURL('**/*method=csv*')
  await checkSelectionBounds(page, '.project-import-methods')
  await checkSelectionBounds(page, '.project-workspace-nav')
  await methods.getByRole('button', { name: /来源 PDF/ }).click()
  await page.waitForURL('**/*method=pdf*')
  await checkSelectionBounds(page, '.project-import-methods')
  await page.screenshot({
    path: path.join(process.env.SCREENSHOT_DIR, 'project-methods-desktop.png')
  })
  const viewport = page.viewportSize()
  await page.setViewportSize({ width: 320, height: 740 })
  await checkSelectionBounds(page, '.project-import-methods')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await page.screenshot({
    path: path.join(process.env.SCREENSHOT_DIR, 'project-methods-mobile.png')
  })
  await page.setViewportSize(viewport)
  await page.getByRole('button', { name: '预览原文', exact: true }).click()
  const viewer = page.locator('.pdf-viewer')
  await viewer.locator('.pdf-canvas').waitFor()
  await viewer.getByText('显示选项', { exact: true }).click()
  await viewer.getByRole('button', { name: '全屏', exact: true }).click()
  await page.waitForFunction(() =>
    document.fullscreenElement?.matches('.pdf-viewer:has(> .page-frame--fullscreen)')
  )
  assert.equal(await frame.count(), 1, 'one frame in fullscreen')
  assert.equal(
    await frame.evaluate((el) => el.getAnimations({ subtree: true }).length),
    0,
    'the fullscreen frame is static'
  )

  await viewer.getByRole('button', { name: '退出全屏', exact: true }).click()
  await page.waitForFunction(
    () => !document.fullscreenElement && document.querySelector('.framed-page > .page-frame')
  )
  assert.equal(await frame.count(), 1, 'one frame after exiting fullscreen')
  assert.equal(
    await frame.evaluate((el) => el.getAnimations({ subtree: true }).length),
    0,
    'exiting fullscreen stays static'
  )

  await page.getByRole('link', { name: '工作台', exact: true }).click()
  await page.waitForURL('**/workspace')
  assert.equal(await frame.locator('.trail-gold').evaluate((el) => el.getAnimations().length), 1)
  console.log('PASS: project PDF fullscreen preserves one static frame on entry and exit')
  await checkSharedNavigation(page)
  await checkTaskTabs(page)
  await checkProjectProblems(page)
  await checkAccessModeCards(page)
}

async function checkSharedNavigation(page) {
  const sample = {
    id: 'project1',
    name: '闽语田野手记',
    description: '合成练习材料',
    capabilities: { isMember: true, canManage: true }
  }
  await page.route('**/api/fangji/projects?scope=*', (route) => route.fulfill({ json: [sample] }))
  await page.route('**/api/fangji/projects/project1', (route) => route.fulfill({ json: sample }))
  await page.addInitScript(() => {
    window.travels = []
    const animate = Element.prototype.animate
    Element.prototype.animate = function (...args) {
      const animation = animate.apply(this, args)
      if (
        animation.id === 'shared-travel' ||
        (animation.id === 'switch-selection' && this.matches('.project-hub-tabs .switch-face'))
      )
        window.travels.push({
          text: this.textContent.trim(),
          duration: animation.effect.getTiming().duration,
          start: animation.effect.getKeyframes()[0].transform
        })
      return animation
    }
  })
  await page.goto(process.env.REVIEW_BASE_URL + '/projects?view=mine')
  const manage = page.getByRole('link', { name: '管理项目', exact: true })
  await manage.waitFor()
  await manage.click()
  await page.getByRole('heading', { name: sample.name }).waitFor()
  await page.waitForFunction((name) => window.travels.some((t) => t.text === name), sample.name)
  await page.goBack()
  await manage.waitFor()
  await page.waitForFunction(
    (name) => window.travels.filter((t) => t.text === name).length === 2,
    sample.name
  )
  const tab = page.getByRole('navigation', { name: '项目视图' })
  await tab.getByRole('link', { name: '可加入', exact: true }).click()
  await page.waitForFunction(() => window.travels.some((t) => !t.text && t.duration === 180))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await tab.getByRole('link', { name: '我的项目' }).click()
  await manage.click()
  await page.getByRole('heading', { name: sample.name }).waitFor()
  assert.equal(await page.evaluate(() => window.travels.length), 3)
  assert.equal(await page.locator('body > [inert].motion-title').count(), 0)
  await page.goBack()
  await manage.waitFor()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  // A second navigation must discard the old geometry, even if the first
  // destination is still waiting for its own project response.
  let release
  const blocked = new Promise((resolve) => {
    release = resolve
  })
  await page.route('**/api/fangji/projects/project1', async (route) => {
    await blocked
    await route.fulfill({ json: sample })
  })
  const requested = page.waitForRequest('**/api/fangji/projects/project1')
  await manage.click()
  await requested
  await page.goBack()
  release()
  await manage.waitFor()
  const count = await page.evaluate(() => window.travels.length)
  assert.equal(count, 3, 'interrupted project request has no shared title')

  await page.route('**/api/fangji/projects/project1', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 950))
    await route.fulfill({ json: sample })
  })
  await manage.click()
  await page.getByRole('heading', { name: sample.name }).waitFor()
  assert.equal(
    await page.evaluate(() => window.travels.length),
    count,
    'a slow heading appears in place'
  )
  console.log(
    'PASS: project titles travel in both directions, directory tabs slide their selection, reduced motion is immediate'
  )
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
    await page.route('**/api/fangji/auth/providers', (route) =>
      route.fulfill({ json: { providers: [{ id: 'fixture', name: '外部测试账号' }] } })
    )
    await page.goto(process.env.REVIEW_BASE_URL + '/login')
    const frame = page.locator('.page-frame')
    await page.getByRole('heading', { name: '登录', exact: true }).waitFor()
    const loginFrame = await frame.elementHandle()
    const travel = await frame.locator('.trail-gold').evaluate((el) => {
      const [animation] = el.getAnimations()
      animation.pause()
      animation.currentTime = 0
      const start = parseFloat(getComputedStyle(el).strokeDashoffset)
      animation.currentTime = animation.effect.getTiming().duration / 2
      const middle = parseFloat(getComputedStyle(el).strokeDashoffset)
      animation.play()
      return Math.abs(middle - start)
    })
    assert.ok(travel > 40, 'the highlight travels around the frame')
    const login = page.getByRole('button', { name: '登录', exact: true })
    await login.hover()
    assert.ok(await login.isDisabled())
    assert.equal(await login.evaluate((el) => getComputedStyle(el).scale), 'none')
    await checkLoginMethods(page)
    await fillLogin(page)
    const label = login.locator('.app-button__content')
    await login.hover()
    await label.evaluate((el) =>
      Promise.all(el.getAnimations().map((animation) => animation.finished))
    )
    assert.equal(await label.evaluate((el) => getComputedStyle(el).translate), '0px -1px')
    assert.equal(await login.evaluate((el) => getComputedStyle(el).scale), 'none')
    await page.mouse.down()
    await page.waitForFunction(
      () =>
        getComputedStyle(document.querySelector('button[type=submit] .app-button__content'))
          .translate === '0px 1px'
    )
    await page.mouse.move(0, 0)
    await page.mouse.up()
    await page.waitForFunction(
      () =>
        getComputedStyle(document.querySelector('button[type=submit] .app-button__content'))
          .translate === 'none'
    )

    await page.getByRole('link', { name: '立即注册' }).click()
    await page.waitForFunction(() =>
      window.routeEntries.some((a) => a.effect.target.matches('.auth-content'))
    )
    assert.equal(await page.evaluate(() => document.activeElement.id), 'main-content')
    assert.equal(await loginFrame.evaluate((el) => el.isConnected), false)
    assert.equal(await frame.count(), 1)
    await page.evaluate(() => {
      const animation = window.routeEntries.at(-1)
      animation.pause()
      animation.currentTime = animation.effect.getTiming().duration / 3
    })
    await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, 'registration-entry.png') })
    await page.evaluate(() => window.routeEntries.at(-1).play())

    await page.emulateMedia({ reducedMotion: 'reduce' })
    assert.equal(
      await frame.locator('.frame-trail').evaluate((el) => getComputedStyle(el).display),
      'none'
    )
    const before = await page.evaluate(() => window.routeEntries.length)
    await page.getByRole('link', { name: '直接登录' }).click()
    await login.waitFor()
    assert.equal(await page.evaluate(() => document.activeElement.id), 'main-content')
    await fillLogin(page)
    await login.hover()
    assert.equal(await login.evaluate((el) => getComputedStyle(el).scale), 'none')
    assert.equal(await label.evaluate((el) => getComputedStyle(el).translate), 'none')
    assert.equal(await page.evaluate(() => window.routeEntries.length), before)

    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.goto(process.env.REVIEW_BASE_URL + '/learn/first-project')
    await page.getByRole('heading', { name: '校对你的第一条词条' }).waitFor()
    assert.equal(await frame.locator('.frame-trail').count(), 0)
    await checkPracticeChoices(page)
    await page.getByRole('button', { name: '从头重练' }).click()
    await page.getByRole('dialog').waitFor()
    const layerOrder = await frame.evaluate((el) => {
      const box = el.getBoundingClientRect()
      const x = box.left + 3
      const y = Math.min(innerHeight / 2, box.bottom - 16)
      const underneath = document.elementFromPoint(x, y)?.closest('.modal-backdrop')
      // Temporarily include the decorative layer in hit testing to check paint order.
      el.style.pointerEvents = 'auto'
      const onTop = el.contains(document.elementFromPoint(x, y))
      el.style.removeProperty('pointer-events')
      return { passesThrough: Boolean(underneath), onTop }
    })
    assert.deepEqual(layerOrder, { passesThrough: true, onTop: true })
    await page.getByRole('button', { name: '保留进度' }).click()
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    await page.goto(process.env.REVIEW_BASE_URL + '/tests/fixtures/reka-controls.html')
    const compact = page.getByRole('button', { name: '保存', exact: true })
    const compactElement = await compact.elementHandle()
    await compact.hover()
    await page.waitForFunction((el) => Number(getComputedStyle(el).scale) > 1.02, compactElement)
    await page.mouse.down()
    await page.waitForFunction((el) => Number(getComputedStyle(el).scale) < 0.99, compactElement)
    await page.mouse.move(0, 0)
    await page.mouse.up()
    await page.waitForFunction((el) => getComputedStyle(el).scale === 'none', compactElement)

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

    await checkProjectPdfFullscreen(await browser.newPage({ reducedMotion: 'no-preference' }))
    await checkMeasuredSelection(browser)
  } finally {
    await browser.close()
  }
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
