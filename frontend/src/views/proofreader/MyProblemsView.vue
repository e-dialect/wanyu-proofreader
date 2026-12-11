<template>
  <main class="container page workspace-page work-catalog task-catalog">
    <header class="page-heading">
      <div>
        <h1>我的任务</h1>
        <p>继续当前工作，或领取下一条材料。</p>
      </div>
      <AppButton variant="ghost" :loading="loading" loading-label="正在刷新" @click="load">
        <AppIcon name="refresh" />刷新问题与草稿
      </AppButton>
    </header>
    <TaskViewTabs />
    <p v-if="selectedProject" class="task-project-filter">
      仅显示所选项目的问题与草稿。<RouterLink
        :to="{ path: '/tasks/problems', query: { problemStatus: reportStatus || undefined } }"
        >查看全部项目</RouterLink
      >
    </p>
    <section data-route-panel aria-labelledby="problems-title">
      <h2 id="problems-title">我的问题与草稿</h2>
      <p>草稿与问题报告不计入完整校对人数。恢复后继续逐字段对照最新来源。</p>
      <AppStatusPanel v-if="loading && !hasEntries" state="pending" message="正在读取问题与草稿…" />
      <p v-else-if="loading" class="text-sm text-muted" role="status">正在更新问题与草稿…</p>
      <div v-if="error" class="alert alert-error" role="alert">{{ error }}</div>
      <AppStatusPanel v-if="data && !loading && !error && !hasEntries" state="empty" reason="none">
        <div class="empty-state-text">
          {{ selectedProject ? '这个项目还没有你的草稿或问题报告' : '还没有服务端草稿或问题报告' }}
        </div>
        <p>在校对时保存的未完成条目和提交的问题报告会显示在这里。</p>
        <RouterLink :to="taskViewLocation('active', $route.query)" class="btn btn-secondary"
          >查看进行中的任务</RouterLink
        >
      </AppStatusPanel>
      <section v-if="drafts.length" class="card mt-4">
        <h3>未完成草稿</h3>
        <ul>
          <li v-for="draft in drafts" :key="draft.id">
            第 {{ draft.page_number }} 条
            <span v-if="draft.stale">· 来源或约定已变化，恢复时须重新核对</span>
            <button class="btn btn-secondary btn-sm" :disabled="busy" @click="resume(draft.page)">
              恢复任务
            </button>
          </li>
        </ul>
      </section>
      <section v-if="reports.length" class="card mt-4">
        <div class="section-heading">
          <h3>我的问题</h3>
          <AppSelect
            aria-label="问题处理状态"
            :model-value="reportStatus"
            :options="reportStatusOptions"
            @update:model-value="changeReportStatus"
          />
        </div>
        <p v-if="reportStatus && !loading && !error" class="text-sm text-muted" role="status">
          {{
            filteredReports.length
              ? `显示 ${filteredReports.length} / ${reports.length} 份问题报告`
              : `暂无「${PROBLEM_STATES[reportStatus]}」的问题报告`
          }}
        </p>
        <article v-for="report in filteredReports" :key="report.id" class="problem-item">
          <strong
            >第 {{ report.page_number }} 条 · {{ report.field || '整条' }} ·
            {{ PROBLEM_STATES[report.issue.status] }}</strong
          >
          <p>{{ PROBLEM_TYPES[report.category] }}：{{ report.description }}</p>
          <p v-if="report.issue.feedback">{{ report.issue.feedback }}</p>
          <p v-else-if="report.issue.status === 'new'">等待管理员受理。</p>
          <p v-if="report.issue.impact">影响范围：{{ report.issue.impact }}</p>
          <p v-if="report.stale">来源、约定或配置已变更，旧处理意见需确认是否仍适用。</p>
          <button class="btn btn-secondary btn-sm" :disabled="busy" @click="resume(report.page)">
            回到对应任务
          </button>
        </article>
      </section>
    </section>
  </main>
</template>
<script setup>
import { computed, onMounted, ref } from 'vue'
import AppStatusPanel from '@/components/AppStatusPanel.vue'
import AppSelect from '@/components/AppSelect.vue'
import { taskViewLocation } from '@/lib/taskViews'
import TaskViewTabs from '@/components/TaskViewTabs.vue'
import AppButton from '@/components/AppButton.vue'
import AppIcon from '@/components/AppIcon.vue'
import '@/styles/work-catalog.css'
import { useRoute, useRouter } from 'vue-router'
import {
  getMyProblems,
  resumeProblemTask,
  PROBLEM_STATES,
  PROBLEM_TYPES
} from '@/services/verificationService'
import { saveTaskLease } from '@/lib/taskLease'
import { currentUserId } from '@/services/authService'
import { getPbMessage } from '@/utils/pbErrors'
const router = useRouter()
const route = useRoute()
const data = ref(null)
const selectedProject = computed(() => String(route.query.project || ''))
function inSelectedProject(records = []) {
  return selectedProject.value
    ? records.filter((record) => record.project === selectedProject.value)
    : records
}
const drafts = computed(() => inSelectedProject(data.value?.drafts))
const reports = computed(() => inSelectedProject(data.value?.items))
const reportStatusOptions = [
  { value: '', label: '全部状态' },
  ...Object.entries(PROBLEM_STATES).map(([value, label]) => ({ value, label }))
]
const reportStatus = computed(() => {
  const value = route.query.problemStatus
  return typeof value === 'string' && Object.hasOwn(PROBLEM_STATES, value) ? value : ''
})
function changeReportStatus(value) {
  router.replace({ query: { ...route.query, problemStatus: value || undefined }, hash: route.hash })
}
const filteredReports = computed(() =>
  reportStatus.value
    ? reports.value.filter((report) => report.issue.status === reportStatus.value)
    : reports.value
)
const hasEntries = computed(() => Boolean(drafts.value.length || reports.value.length))
const loading = ref(false)
const busy = ref(false)
const error = ref('')
onMounted(load)
async function load() {
  loading.value = true
  error.value = ''
  try {
    data.value = await getMyProblems()
  } catch (e) {
    error.value = getPbMessage(e, '问题加载失败')
  } finally {
    loading.value = false
  }
}
async function resume(pageId) {
  busy.value = true
  error.value = ''
  try {
    const result = await resumeProblemTask(pageId)
    saveTaskLease(window.sessionStorage, {
      userId: currentUserId(),
      pageId,
      token: result.leaseToken,
      expiresAt: result.leaseExpiresAt
    })
    await router.push(`/tasks/${pageId}/edit`)
  } catch (e) {
    error.value = getPbMessage(e, '恢复任务失败，请稍后重试')
  } finally {
    busy.value = false
  }
}
</script>
<style scoped>
.section-heading :deep(.app-select-trigger) {
  width: auto;
}
.problem-item {
  border-top: 1px solid var(--line);
  padding: var(--space-3) 0;
}
</style>
