import { computed, nextTick, ref, unref } from 'vue'
import { claimNextProjectPage, returnToSource } from '../../services/pagesService.js'
import {
  flushReturnQueue,
  loadQueueMode,
  loadReturnQueue,
  saveQueueMode,
  saveReturnQueue
} from '../../lib/returnQueue.js'
import { getPbMessage, getPbStatus } from '../../utils/pbErrors.js'

export function useProofreadReturn({
  readOnly,
  taskActionBusy,
  page,
  currentUserId,
  returnReason,
  returnBasis,
  queueMode,
  returnQueue,
  returnModalOpen,
  returning,
  flushDraftForDeparture,
  markLeaseLost,
  saveError,
  saveClaimedLease,
  glyphQueueFor,
  clearGlyphQueue,
  router,
  returnTarget,
  taskEditTarget,
  captureCase,
  isCurrentCase,
  leaseNavigationAllowed
}) {
  const returnConfirmButton = ref(null)
  // A completed server return must not be sent again just to repair local storage.
  const queueNeedsSave = ref(false)
  const queueUnavailable = ref(false)
  const queueError = ref('')
  const queueWriteFailure = '本机退回队列尚未更新。请重试保存队列，刷新可能显示旧记录。'
  const returnedCurrentTask = ref(false)
  const canRetryReturnQueue = computed(
    () => returnedCurrentTask.value && returnQueue.value.length > 0
  )
  function persistRemainingQueue() {
    try {
      saveReturnQueue(window.localStorage, returnQueue.value, currentUserId.value)
      queueNeedsSave.value = false
      queueError.value = ''
      return true
    } catch {
      queueError.value = queueWriteFailure
      return false
    }
  }

  async function retryQueueSave() {
    if (!queueNeedsSave.value || !persistRemainingQueue()) return
    if (!returnModalOpen.value) return
    if (!returnQueue.value.length) closeReturnModal()
    else {
      await nextTick()
      returnConfirmButton.value?.focusBatch()
    }
  }

  function openReturnModal() {
    if (readOnly.value) return
    saveError.value = ''
    returnedCurrentTask.value = false
    returnReason.value = ''
    returnBasis.value = ''
    queueError.value = queueNeedsSave.value ? queueWriteFailure : ''
    queueUnavailable.value = false
    try {
      queueMode.value = loadQueueMode(window.localStorage, currentUserId.value)
      if (!queueNeedsSave.value)
        returnQueue.value = loadReturnQueue(window.localStorage, currentUserId.value)
    } catch {
      queueMode.value = false
      queueUnavailable.value = true
      if (!queueNeedsSave.value) returnQueue.value = []
      queueError.value = '本机退回队列暂时无法读取。可取消后重试，或直接退回当前条目。'
    }
    returnModalOpen.value = true
  }

  function closeReturnModal() {
    if (!returning.value) returnModalOpen.value = false
  }

  function resetReturnDialog() {
    returning.value = false
    returnModalOpen.value = false
    returnReason.value = ''
    returnBasis.value = ''
    queueError.value = ''
    returnedCurrentTask.value = false
  }

  function persistQueueMode() {
    try {
      saveQueueMode(window.localStorage, queueMode.value, currentUserId.value)
      queueError.value = ''
    } catch {
      queueError.value = '队列模式偏好仅在本次操作生效，浏览器未能记住选择。'
    }
  }

  async function confirmReturn() {
    if (
      readOnly.value ||
      !page.value?.id ||
      !currentUserId.value ||
      queueNeedsSave.value ||
      !returnReason.value ||
      !returnBasis.value.trim()
    )
      return
    const item = {
      pageId: page.value.id,
      reason: returnReason.value,
      basis: returnBasis.value.trim()
    }
    if (queueMode.value) {
      // 队列模式：只暂存，不真退。
      if (!returnQueue.value.some((q) => q.pageId === item.pageId)) {
        const next = [...returnQueue.value, item]
        try {
          saveReturnQueue(window.localStorage, next, currentUserId.value)
        } catch {
          queueError.value = '未能加入本机退回队列。请检查浏览器存储空间后重试。'
          return
        }
        returnQueue.value = next
      }
      closeReturnModal()
      return
    }
    queueError.value = ''
    if (!flushDraftForDeparture().ok) return
    const scope = captureCase()
    saveError.value = ''
    returning.value = true
    try {
      await returnToSource(item.pageId, { reason: item.reason, basis: item.basis })
      if (!isCurrentCase(scope)) return
      returnModalOpen.value = false
      // 退回后这条任务退出，尝试领下一条（沿用缺字队列选择）。
      await claimNextAfterReturn(scope)
    } catch (e) {
      if (!isCurrentCase(scope)) return
      saveError.value = getPbMessage(e, '退回失败，请重试')
    } finally {
      if (isCurrentCase(scope)) {
        returning.value = false
        if (saveError.value && returnModalOpen.value) {
          await nextTick()
          if (isCurrentCase(scope)) returnConfirmButton.value?.focus()
        }
      }
    }
  }

  async function batchReturn() {
    if (
      taskActionBusy.value ||
      (readOnly.value && !canRetryReturnQueue.value) ||
      !returnQueue.value.length ||
      queueNeedsSave.value ||
      queueUnavailable.value
    )
      return
    if (
      returnQueue.value.some((item) => item.pageId === page.value?.id) &&
      !flushDraftForDeparture().ok
    ) {
      queueError.value = '队列包含当前条目，本机草稿保存失败。请检查浏览器存储空间后重新退回。'
      return
    }
    queueError.value = ''
    const scope = captureCase()
    saveError.value = ''
    returning.value = true
    try {
      const { remaining, failedCount } = await flushReturnQueue(
        returnQueue.value,
        async (item) => {
          if (!isCurrentCase(scope)) return
          await returnToSource(item.pageId, { reason: item.reason, basis: item.basis })
          if (isCurrentCase(scope) && item.pageId === page.value?.id) {
            returnedCurrentTask.value = true
            markLeaseLost('当前条目已退回资料接入，可返回任务列表或重新领取。')
          }
        },
        getPbStatus
      )
      if (!isCurrentCase(scope)) return
      returnQueue.value = remaining
      queueNeedsSave.value = true
      const persisted = persistRemainingQueue()
      if (failedCount) saveError.value = `${failedCount} 条退回失败，仍在本页队列中，可稍后重试。`
      else if (persisted) returnModalOpen.value = false
    } finally {
      if (isCurrentCase(scope)) {
        returning.value = false
        if ((saveError.value || queueError.value) && returnModalOpen.value) {
          await nextTick()
          if (isCurrentCase(scope)) returnConfirmButton.value?.focusBatch()
        }
      }
    }
  }

  async function claimNextAfterReturn(scope) {
    const projectId = page.value?.project
    if (!projectId || !currentUserId.value) return
    try {
      const next = await claimNextProjectPage(
        projectId,
        currentUserId.value,
        '',
        '',
        glyphQueueFor(projectId)
      )
      if (!isCurrentCase(scope)) return
      leaseNavigationAllowed.value = true
      if (next?.id) {
        saveClaimedLease(next)
        await router.push(taskEditTarget(next.id))
        return
      }
      clearGlyphQueue(projectId)
      await router.push(unref(returnTarget) || '/tasks')
    } catch {
      if (!isCurrentCase(scope)) return
      leaseNavigationAllowed.value = true
      await router.push(unref(returnTarget) || '/tasks')
    }
  }

  return {
    openReturnModal,
    closeReturnModal,
    resetReturnDialog,
    retryQueueSave,
    canRetryReturnQueue,
    queueError,
    queueNeedsSave,
    queueUnavailable,
    persistQueueMode,
    confirmReturn,
    batchReturn,
    returnConfirmButton
  }
}
