const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const { chromium } = require('playwright')
const { installReviewRoutes } = require('./reviewFixture.cjs')
const base = process.env.REVIEW_BASE_URL || 'http://127.0.0.1:5286'
const baseline = process.env.EVIDENCE_BASELINE === '1'
const output =
  process.env.EDITOR_STATES_OUTPUT ||
  path.resolve(__dirname, '../../../output/playwright/backlog-editor/editor-states')

async function stableFeedback(browser, width) {
  const mobile = width < 768
  const page = await browser.newPage({
    viewport: { width, height: mobile ? 844 : 900 },
    hasTouch: mobile
  })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(() => {
    sessionStorage.setItem('fangji:task-flash:v1', '合成上一条：校对已提交。')
  })
  await installReviewRoutes(page)
  let submissions = 0,
    finishFirst,
    firstStarted,
    finishNext,
    nextStarted
  const started = new Promise((resolve) => {
    firstStarted = resolve
  })
  const held = new Promise((resolve) => {
    finishFirst = resolve
  })
  const claiming = new Promise((resolve) => {
    nextStarted = resolve
  })
  const nextHeld = new Promise((resolve) => {
    finishNext = resolve
  })
  await page.route('**/api/fangji/**', async (route) => {
    const url = new URL(route.request().url()).pathname
    if (url.endsWith('/submit')) {
      assert.equal(JSON.parse(route.request().postDataJSON().rowJson).字词, exact)
      submissions++
      if (submissions === 1) {
        firstStarted()
        await held
        return route.fulfill({ status: 503, json: { message: '合成服务端原错：暂时无法保存' } })
      }
      if (submissions === 2)
        return route.fulfill({ status: 409, json: { message: '合成409：来源已变化，请重新核对' } })
      return route.fulfill({ json: { status: 'approved', message: '合成确认：校对已提交' } })
    }
    if (url.endsWith('/claim') && submissions >= 3) {
      nextStarted()
      await nextHeld
      return route.fulfill({ json: null })
    }
    return route.fallback()
  })
  await page.goto(base + '/tests/fixtures/review.html')
  const feedback = page.locator('.editor-task-feedback')
  await page.waitForFunction(() => {
    const input = document.querySelector('.proofread-textarea')
    return input && !input.readOnly && document.querySelector('[data-task-feedback="editing"]')
  })
  await page.evaluate(() => document.fonts.ready)
  const input = page.locator('.proofread-textarea').first()
  await input.evaluate((element) => {
    window.__feedbackInput = element
  })
  const header = page.locator('.editor-panel-header--task')
  const geometry = async () => ({
    headerHeight: (await header.boundingBox()).height,
    feedbackY: (await feedback.boundingBox()).y,
    feedbackHeight: (await feedback.boundingBox()).height
  })
  const original = await geometry()
  assert.ok(original.feedbackHeight > 0, 'editing state already reserves the status row')
  assert.match(await feedback.innerText(), /当前条目尚未提交/)
  assert.doesNotMatch(await feedback.innerText(), /校对已提交/)
  const plain = ' 𠮷 a̤̍53 @53 ka533 '
  const exact = ' 𠮷 a̤̍⁵³ @53 ka533 '
  await input.fill(plain)
  const convert = page.getByRole('button', { name: '字词 调值转上标', exact: true })
  const activateConversion = async (start) => {
    await input.focus()
    await input.evaluate((element, start) => element.setSelectionRange(start, start + 2), start)
    if (mobile) await convert.tap()
    else {
      await convert.focus()
      await page.keyboard.press('Enter')
    }
  }
  for (const start of [plain.indexOf('@53') + 1, plain.indexOf('533')]) {
    await activateConversion(start)
    assert.equal(await input.inputValue(), plain)
  }
  await activateConversion(plain.indexOf('53'))
  assert.equal(await input.inputValue(), exact)
  await input.press('ControlOrMeta+z')
  assert.equal(await input.inputValue(), plain)
  await input.press('ControlOrMeta+Shift+z')
  assert.equal(await input.inputValue(), exact)
  assert.equal(await input.evaluate((element) => element === document.activeElement), true)
  await page.keyboard.press('ControlOrMeta+s')
  await page.waitForFunction(() =>
    document.querySelector('[data-task-feedback="draft"]')?.textContent.includes('已存本机')
  )
  assert.match(await feedback.innerText(), /尚未提交/)
  assert.equal(
    await page.evaluate(
      (text) => Object.values(localStorage).some((value) => value.includes(text)),
      exact
    ),
    true
  )
  const draft = await geometry()
  assert.deepEqual(draft, original, 'local draft feedback does not move or resize the task head')
  const detailsTrigger = page.getByRole('button', { name: '查看任务状态详情', exact: true })
  await detailsTrigger.click()
  const details = page.getByRole('dialog')
  await details.getByRole('heading', { name: '本机草稿', exact: true }).waitFor()
  assert.match(await details.innerText(), /草稿已保存于|已恢复/)
  const detailsUrl = page.url()
  for (const key of ['ControlOrMeta+Enter', 'Alt+ArrowRight', 'Alt+ArrowLeft']) {
    await page.keyboard.press(key)
    assert.equal(
      await page.getByRole('dialog').count(),
      1,
      'status details never stacks a submission dialog'
    )
    assert.equal(page.url(), detailsUrl, 'editor shortcuts do not navigate behind status details')
  }
  assert.equal(submissions, 0, 'reading status details never submits the task')
  await page.keyboard.press('Escape')
  await details.waitFor({ state: 'hidden' })
  assert.equal(await detailsTrigger.evaluate((element) => element === document.activeElement), true)
  assert.equal(await input.evaluate((element) => element === window.__feedbackInput), true)
  assert.equal(await input.inputValue(), exact)
  assert.deepEqual(await geometry(), original, 'opening details does not resize the task head')
  await input.focus()
  await input.evaluate((element) => element.setSelectionRange(2, 4))
  const selection = await input.evaluate((element) => [
    element.selectionStart,
    element.selectionEnd
  ])
  await page.context().setOffline(true)
  await page.waitForFunction(() => document.querySelector('[data-task-feedback="offline"]'))
  assert.match(await feedback.innerText(), /服务端确认/)
  assert.equal(await input.evaluate((element) => element === window.__feedbackInput), true)
  assert.equal(await input.evaluate((element) => element === document.activeElement), true)
  assert.deepEqual(
    await input.evaluate((element) => [element.selectionStart, element.selectionEnd]),
    selection
  )
  assert.deepEqual(await geometry(), original, 'offline feedback keeps its position and row height')
  await page.screenshot({ path: path.join(output, `feedback-${width}-offline.png`) })
  await page.context().setOffline(false)
  await page.waitForFunction(() => document.querySelector('[data-task-feedback="draft"]'))
  assert.equal(submissions, 0, 'network restoration never submits automatically')

  async function openConfirmation() {
    if (width < 768) {
      const overview = page
        .getByRole('navigation', { name: '字段导航' })
        .getByRole('button', { name: '总览/提交', exact: true })
      if (await overview.count()) await overview.click()
    }
    await page.getByRole('button', { name: '检查并提交', exact: true }).first().click()
    const dialog = page.getByRole('dialog')
    await dialog.waitFor()
    await dialog.getByRole('checkbox').check()
    await dialog.getByRole('button', { name: '确认提交', exact: true }).click()
    return dialog
  }
  let dialog = await openConfirmation()
  await started
  await page.waitForFunction(() => document.querySelector('[data-task-feedback="submitting"]'))
  assert.equal(submissions, 1)
  finishFirst()
  await dialog.locator('[data-submit-error]').waitFor()
  assert.match(await dialog.locator('[data-submit-error]').innerText(), /合成服务端原错/)
  await dialog.getByRole('button', { name: '继续检查', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('[data-task-feedback="error"]'))
  assert.match(await page.locator('.editor-recovery-note').innerText(), /合成服务端原错/)
  assert.equal(await input.inputValue(), exact)
  assert.equal(await input.evaluate((element) => element === window.__feedbackInput), true)
  assert.deepEqual(await geometry(), original, 'failure summary does not resize the task head')
  assert.equal(await page.locator('.alert-success').count(), 0)
  await page.screenshot({ path: path.join(output, `feedback-${width}-failed.png`) })
  dialog = await openConfirmation()
  await dialog.locator('[data-submit-error]').filter({ hasText: '合成409' }).waitFor()
  await dialog.getByRole('button', { name: '继续检查', exact: true }).click()
  assert.match(await page.locator('.editor-recovery-note').innerText(), /来源已变化，请重新核对/)
  assert.equal(await input.inputValue(), exact)
  assert.equal(submissions, 2, 'the 409 is not retried automatically')
  await openConfirmation()
  await claiming
  assert.equal(await convert.count(), 0)
  await page.waitForFunction(() => document.querySelector('[data-task-feedback="submitted"]'))
  assert.match(await feedback.innerText(), /正在领取下一条/)
  assert.doesNotMatch(await feedback.innerText(), /暂无|等待服务端确认/)
  assert.equal(
    await page.getByRole('button', { name: '正在领取…', exact: true }).isDisabled(),
    true
  )
  await page.screenshot({ path: path.join(output, `feedback-${width}-claiming.png`) })
  finishNext()
  const completion = page.locator('.editor-completion-note[role="status"]')
  await completion
    .getByText('当前暂时没有下一条可由你处理；这不表示项目全部完成。', { exact: true })
    .waitFor()
  assert.match(await feedback.innerText(), /已提交/)
  assert.equal(
    await page.getByRole('button', { name: '本条已提交', exact: true }).isDisabled(),
    true
  )
  assert.equal(submissions, 3)
  await completion.getByText(/合成确认：校对已提交/).waitFor()
  await completion.getByRole('link', { name: '查看本人本项目提交', exact: true }).waitFor()
  await completion.getByRole('link', { name: '查看本项目可领取任务', exact: true }).waitFor()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const motion = await feedback.locator('.editor-feedback-copy').evaluate((element) => ({
    animation: getComputedStyle(element).animationName,
    transition: getComputedStyle(element.previousElementSibling).transitionDuration
  }))
  assert.equal(motion.animation, 'none')
  assert.ok(
    parseFloat(motion.transition) <= 0.00001,
    'reduced motion has no perceptible transition'
  )
  assert.equal(await input.inputValue(), exact)
  assert.deepEqual(errors, [])
  await page.screenshot({ path: path.join(output, `feedback-${width}-submitted.png`) })
  await page.close()
  return {
    width,
    original,
    draft,
    editingDraftOfflineFailureStable: true,
    offlineNoAutomaticSubmit: true,
    server503And409Preserved: true,
    onlyServerSuccessIsSubmitted: true,
    submittedBeforeClaimResult: true,
    previousSubmissionFlashDoesNotMarkCurrentSubmitted: true,
    inputSelectionAndElementPreserved: true,
    reducedMotion: motion,
    submissions,
    pageErrors: errors
  }
}
async function draftRecovery(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  const key = 'fangji:task-draft:v1:fixture-user:page1'
  const value = '  方言𠮷  a̤̍⁵³\n词条第二行  '
  const errors = []
  const confirmations = []
  const mutations = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('dialog', async (dialog) => {
    confirmations.push(dialog.message())
    await dialog.accept()
  })
  const { state } = await installReviewRoutes(page)
  let claims = 0
  page.on('request', (request) => {
    if (/\/(release|return-to-source)$/.test(request.url())) mutations.push(request.url())
    if (request.url().endsWith('/claim')) claims++
  })
  await page.goto(base + '/tests/fixtures/review.html')
  const input = page.getByRole('textbox', { name: '字词 校对结果' })
  await page.waitForFunction(
    () => document.querySelector('.proofread-textarea')?.readOnly === false
  )
  await page.evaluate((key) => {
    const setItem = Storage.prototype.setItem
    Storage.prototype.setItem = function (k, v) {
      if (k === key && !window.__restoreDraftWrites) {
        throw new DOMException('Synthetic storage limit', 'QuotaExceededError')
      }
      return setItem.call(this, k, v)
    }
  }, key)
  await input.fill(value)
  await input.press('ControlOrMeta+s')
  await page.getByText('本机保存失败', { exact: true }).waitFor()
  await page.evaluate(() => document.fonts.ready)
  await page.locator('.pdf-canvas-stage canvas').waitFor()
  await page.screenshot({ path: path.join(output, 'editor-recovery.png') })
  const menu = page.locator('.task-actions-menu summary')
  await menu.click()
  const leave = page.getByRole('link', { name: '返回任务', exact: true })
  if (baseline) {
    await leave.click()
    await input.waitFor({ state: 'detached' })
    assert.match(confirmations[0], /本地草稿会保留/)
    assert.equal(await page.evaluate((key) => localStorage.getItem(key), key), null)
  } else {
    const retry = page.getByRole('button', { name: '重新保存草稿' })
    await retry.waitFor()
    await page.getByRole('button', { name: '释放任务', exact: true }).click()
    await leave.click()
    assert.deepEqual(confirmations, [], 'no confirmation promises that a failed draft survived')
    assert.equal(await input.inputValue(), value)
    await page.getByRole('button', { name: '退回', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('combobox').selectOption('text_mismatch')
    await dialog.getByRole('textbox').fill('合成退回依据')
    await dialog.getByRole('button', { name: '立即退回', exact: true }).click()
    await dialog.getByRole('alert').filter({ hasText: '草稿保存失败' }).waitFor()
    const queueKey = 'fangji:return-queue:v1:fixture-user'
    const checkbox = dialog.getByRole('checkbox')
    await checkbox.check()
    await page.evaluate((queueKey) => {
      const previous = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, item) {
        if (key === queueKey && !window.__allowQueueWrite)
          throw new DOMException('Synthetic queue write failure', 'QuotaExceededError')
        return previous.call(this, key, item)
      }
    }, queueKey)
    const enqueue = dialog.getByRole('button', { name: '加入退回队列' })
    await enqueue.click()
    await dialog.getByText(/未能加入本机退回队列/).waitFor()
    assert.equal(await dialog.getByRole('textbox').inputValue(), '合成退回依据')
    assert.equal(await dialog.getByRole('button', { name: '全部退回' }).count(), 0)
    await page.evaluate(() => {
      window.__allowQueueWrite = true
    })
    await enqueue.click()
    await dialog.waitFor({ state: 'hidden' })
    await page.getByRole('button', { name: '退回', exact: true }).click()
    await dialog.getByRole('button', { name: '全部退回' }).click()
    await dialog.getByText(/队列包含当前条目，本机草稿保存失败/).waitFor()
    await dialog.getByRole('button', { name: '取消', exact: true }).click()
    await dialog.waitFor({ state: 'hidden' })
    await menu.click()
    assert.deepEqual(mutations, [], 'neither release nor return changed the task')
    // An authoritative lease loss still takes effect when disk writes fail.
    state.failLease = true
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    const reclaim = page.getByRole('button', { name: '重新领取任务', exact: true })
    await reclaim.waitFor()
    const initialClaims = claims
    await reclaim.click()
    assert.equal(claims, initialClaims)
    assert.equal(await input.inputValue(), value)
    await page.evaluate(() => {
      window.__restoreDraftWrites = true
    })
    await retry.click()
    assert.equal(await input.evaluate((el) => el === document.activeElement), true)
    assert.equal(
      await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).row.字词, key),
      value
    )
    await reclaim.click()
    await page.waitForFunction(() => !document.querySelector('.proofread-textarea').readOnly)
    assert.equal(claims, initialClaims + 1)
    // Server results are final even if writing the pruned queue to disk fails.
    await menu.click()
    await page.getByRole('button', { name: '退回', exact: true }).click()
    await page.evaluate(() => {
      window.__allowQueueWrite = false
    })
    await dialog.getByRole('button', { name: '全部退回' }).click()
    const retryQueue = dialog.getByRole('button', { name: '重试保存队列' })
    await retryQueue.waitFor()
    assert.equal(await input.evaluate((element) => element.readOnly), true)
    assert.equal(mutations.filter((url) => url.endsWith('/return-to-source')).length, 1)
    await retryQueue.click()
    assert.equal(await retryQueue.isVisible(), true)
    await dialog.getByRole('button', { name: '取消', exact: true }).click()
    await dialog.waitFor({ state: 'hidden' })
    const recoverQueue = page.getByRole('alert').filter({ hasText: '退回队列尚未保存' })
    const retryFromEditor = recoverQueue.getByRole('button', { name: '重试保存队列' })
    await retryFromEditor.click()
    assert.equal(await retryFromEditor.isVisible(), true)
    await page.evaluate(() => {
      window.__allowQueueWrite = true
    })
    await retryFromEditor.focus()
    await retryFromEditor.press('Enter')
    await recoverQueue.waitFor({ state: 'hidden' })
    assert.equal(
      await page
        .locator('.proofread-field--active')
        .evaluate((field) => document.activeElement === field),
      true
    )
    assert.equal(mutations.filter((url) => url.endsWith('/return-to-source')).length, 1)
    assert.equal(
      await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).length, queueKey),
      0
    )
  }
  assert.deepEqual(errors, [])
  await page.close()
}

async function retryRemainingReturnsAfterClose(browser) {
  const page = await browser.newPage()
  await installReviewRoutes(page)
  const queueKey = 'fangji:return-queue:v1:fixture-user'
  const items = ['page1', 'page2'].map((pageId) => ({
    pageId,
    reason: 'text_mismatch',
    basis: '合成退回依据'
  }))
  await page.addInitScript(
    ([key, queue]) => localStorage.setItem(key, JSON.stringify(queue)),
    [queueKey, items]
  )
  const attempts = []
  await page.route('**/pages/*/return-to-source', (route) => {
    const pageId = new URL(route.request().url()).pathname.split('/').at(-2)
    attempts.push(pageId)
    if (attempts.length === 2)
      return route.fulfill({ status: 503, json: { message: '合成测试：退回暂时不可用' } })
    return route.fulfill({ json: { saved: true } })
  })
  await page.goto(base + '/tests/fixtures/review.html')
  await page.waitForFunction(
    () => document.querySelector('.proofread-textarea')?.readOnly === false
  )
  await page.locator('.task-actions-menu summary').click()
  await page.getByRole('button', { name: '退回', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: /退回第/ })
  await dialog.getByRole('button', { name: '全部退回' }).click()
  await dialog.getByText(/1 条退回失败/).waitFor()
  const storedQueue = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), queueKey)
  assert.deepEqual(await storedQueue(), [items[1]])
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })

  const retry = page.getByRole('button', { name: '重试剩余条目' })
  await retry.press('Enter')
  await retry.waitFor({ state: 'hidden' })
  assert.deepEqual(attempts, ['page1', 'page2', 'page2'])
  assert.deepEqual(await storedQueue(), [])
  assert.equal(
    await page
      .locator('.proofread-textarea')
      .first()
      .evaluate((el) => el.readOnly),
    true
  )
  await page.close()
}

async function discardFailedDraft(browser) {
  const page = await browser.newPage()
  const { state } = await installReviewRoutes(page)
  const key = 'fangji:task-draft:v1:fixture-user:page1'
  await page.goto(base + '/tests/fixtures/review.html')
  const input = page.getByRole('textbox', { name: '字词 校对结果' })
  await page.waitForFunction(
    () => document.querySelector('.proofread-textarea')?.readOnly === false
  )
  await input.fill('上次成功保存的草稿')
  await input.press('ControlOrMeta+s')
  const previous = await page.evaluate((key) => localStorage.getItem(key), key)
  assert.equal(JSON.parse(previous).row.字词, '上次成功保存的草稿')
  await page.evaluate((draftKey) => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === draftKey && !window.__storageRestored) throw new Error('synthetic quota failure')
      return write.call(this, key, value)
    }
  }, key)
  await input.fill('本次尚未落盘的修改')
  await input.press('ControlOrMeta+s')
  state.failLease = true
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.getByRole('button', { name: '重新领取任务' }).waitFor()
  const discard = page.getByRole('button', { name: '放弃未保存的修改并返回' })
  let answers = 0
  page.on('dialog', async (d) => {
    assert.match(d.message(), /此前已保存的草稿将保留/)
    if (++answers === 1) await d.dismiss()
    else await d.accept()
  })
  await discard.click()
  assert.equal(await input.inputValue(), '本次尚未落盘的修改')
  await page.evaluate(() => {
    window.__storageRestored = true
  })
  await discard.click()
  await input.waitFor({ state: 'detached' })
  assert.equal(answers, 2)
  assert.equal(await page.evaluate((key) => localStorage.getItem(key), key), previous)
  await page.close()
}

;(async () => {
  await fs.mkdir(output, { recursive: true })
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.BROWSER_CHANNEL ? { channel: process.env.BROWSER_CHANNEL } : {})
  })
  const logs = {}
  try {
    for (const state of ['normal', 'empty', 'error', 'disabled']) {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
      await installReviewRoutes(page)
      const requests = []
      let taskLoads = 0
      page.on('request', (request) => {
        const url = new URL(request.url())
        if (url.pathname.startsWith('/api/fangji'))
          requests.push({ method: request.method(), path: url.pathname })
      })
      await page.route('**/api/fangji/**', async (route) => {
        const url = new URL(route.request().url()).pathname
        if (url.endsWith('/task') && state === 'empty') return route.fulfill({ json: null })
        if (url.endsWith('/task') && state === 'error' && ++taskLoads === 1)
          return route.fulfill({ status: 503, json: { message: '合成测试：任务加载失败' } })
        if (url.endsWith('/claim') && state === 'disabled')
          return route.fulfill({
            status: 409,
            json: { message: '合成测试：租约不属于你，请重新领取' }
          })
        return route.fallback()
      })
      await page.goto(base + '/tests/fixtures/review.html')
      if (state === 'normal')
        await page.waitForFunction(() => {
          const input = document.querySelector('.proofread-textarea')
          return input && !input.readOnly
        })
      if (state === 'empty') await page.getByText('页面不存在', { exact: true }).waitFor()
      if (state === 'error') {
        await page.locator('.empty-state').waitFor()
        if (!baseline) {
          await page.getByRole('button', { name: '重试加载任务', exact: true }).waitFor()
          await page.getByRole('alert').filter({ hasText: '合成测试：任务加载失败' }).waitFor()
        }
      }
      if (state === 'disabled') {
        await page.locator('.lease-lost-alert').waitFor()
        assert.equal(
          await page
            .locator('.proofread-textarea')
            .evaluateAll((inputs) => inputs.length > 0 && inputs.every((input) => input.readOnly)),
          true
        )
      }
      await page.evaluate(() => document.fonts.ready)
      await page.screenshot({ path: path.join(output, `${state}.png`) })
      if (state === 'empty')
        assert.equal(
          requests.some((request) => request.path.endsWith('/claim')),
          false
        )
      if (state === 'error' && !baseline) {
        await page.getByRole('button', { name: '重试加载任务', exact: true }).click()
        await page.waitForFunction(() => {
          const input = document.querySelector('.proofread-textarea')
          return input && !input.readOnly
        })
      }
      logs[state] = requests
      await page.close()
    }
    await draftRecovery(browser)
    if (!baseline) {
      await retryRemainingReturnsAfterClose(browser)
      await discardFailedDraft(browser)
    }
    const feedback = []
    if (!baseline)
      for (const width of [1440, 390]) feedback.push(await stableFeedback(browser, width))
    await fs.writeFile(
      path.join(output, 'requests.json'),
      JSON.stringify({ baseline, synthetic: true, requests: logs, feedback }, null, 2)
    )
    console.log(`${baseline ? 'Before' : 'After'} normal/empty/error/disabled states captured`)
  } finally {
    await browser.close()
  }
})().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
