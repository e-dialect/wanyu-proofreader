<template>
  <!-- Import ledger -->
  <section id="project-ledger" class="card project-section mb-6">
    <div class="card-title">批次台账</div>
    <p class="text-sm text-muted mb-3">
      本项目的导入批次汇总：入册行数、来源覆盖与未知来源计数均由系统对账给出。「跳过」列为 Review
      Bundle 复用自然键的条数；CSV 预检被跳过的无效行计入「失败」列。OCR
      输入与失败按物理页计，入册仍按条目行计。
    </p>
    <div v-if="loadingLedger" class="text-muted">加载中...</div>
    <div v-else-if="ledgerError" class="alert alert-error" role="alert">{{ ledgerError }}</div>
    <template v-else-if="ledger">
      <div class="ledger-summary text-sm">
        <span
          ><strong>{{ ledger.summary.total_batches }}</strong> 批</span
        >
        <span
          ><strong>{{ ledger.summary.total_rows }}</strong> 行输入</span
        >
        <span
          ><strong>{{ ledger.summary.ocr_pages || 0 }}</strong> OCR 页输入</span
        >
        <span
          ><strong>{{ ledger.summary.imported_rows }}</strong> 行入册</span
        >
        <span
          ><strong>{{ ledger.summary.unknown_source_rows }}</strong> 行未知来源</span
        >
        <span v-if="ledger.summary.sources.length">
          来源覆盖：
          <template
            v-for="(source, index) in ledger.summary.sources"
            :key="source.logical_id || index"
          >
            {{ source.logical_id || '未登记来源' }}（{{ source.rows }} 行）<span
              v-if="index < ledger.summary.sources.length - 1"
              >、</span
            >
          </template>
        </span>
      </div>
      <AppDataTable label="项目导入批次台账" table-class="ledger-table"
        ><template #head>
          <tr>
            <th>批次文件</th>
            <th>时间</th>
            <th>状态</th>
            <th>输入</th>
            <th>入库</th>
            <th>跳过</th>
            <th>失败</th>
            <th>对账</th>
            <th>来源</th>
          </tr>
        </template>
        <tr v-for="batch in ledger.batches" :id="`import-batch-${batch.id}`" :key="batch.id">
          <td>
            <strong class="batch-file">{{ batch.original_filename || '文件名未记录' }}</strong>
            <RouterLink
              :to="{
                name: 'ProjectBatchReport',
                params: { id: props.projectId, batchId: batch.id }
              }"
              :aria-label="`质量与交付报告 · ${batch.original_filename || batch.id}`"
              class="batch-report-link"
              >质量与交付报告</RouterLink
            >
            <div v-if="csvJobAction(batch)">
              <RouterLink
                :to="csvJobTarget(batch.id)"
                :aria-label="`${csvJobAction(batch)} · ${batch.original_filename || 'CSV 批次'}`"
                class="back-link"
                >{{ csvJobAction(batch) }}</RouterLink
              >
            </div>
            <details class="text-sm text-muted">
              <summary>批次编号</summary>
              <code>{{ batch.id }}</code>
            </details>
          </td>
          <td>{{ batch.finished_at || batch.created || '—' }}</td>
          <td>{{ batchImportStatus(batch) }}</td>
          <td>{{ batch.total_count }} {{ batch.count_unit === 'pages' ? '页' : '行' }}</td>
          <td>{{ batch.inserted_count }} 行</td>
          <td>{{ batch.skipped_count }} {{ batch.count_unit === 'pages' ? '页' : '行' }}</td>
          <td>
            {{ batch.failed_count }} {{ batch.count_unit === 'pages' ? '页' : '行' }}
            <AppButton
              v-if="batch.failed_count > 0 || ['failed', 'error'].includes(batch.status)"
              size="sm"
              variant="ghost"
              :aria-label="`查看 ${batch.original_filename || batch.id} 的错误记录`"
              @click="selectedErrorJob = selectedErrorJob === batch.id ? '' : batch.id"
              >{{ selectedErrorJob === batch.id ? '收起错误' : '查看错误' }}</AppButton
            >
          </td>
          <td>
            {{ batch.counts_label
            }}<span v-if="batch.counts_note" class="text-muted">（{{ batch.counts_note }}）</span>
          </td>
          <td>
            {{
              batch.source_link === 'unknown'
                ? '尚未关联来源'
                : batch.source_hint || batch.source_logical_id || '—'
            }}
          </td>
        </tr>
        <tr v-if="!ledger.batches.length">
          <td colspan="9" class="text-muted">还没有导入批次。</td>
        </tr>
      </AppDataTable>
      <AppExpandTransition>
        <ImportErrorsPanel
          v-if="selectedErrorJob"
          :key="`${props.projectId}:${selectedErrorJob}`"
          :project-id="props.projectId"
          :job-id="selectedErrorJob"
        />
      </AppExpandTransition>
      <ul v-if="ledger.errors && ledger.errors.length" class="text-sm mt-3">
        <li
          v-for="item in ledger.errors"
          :key="`${item.job}-${item.error_code}-${item.column_name}`"
        >
          作业 <code>{{ item.job }}</code> · {{ item.error_code }} · 字段
          {{ item.column_name || '—' }} · {{ item.count }} 条 · 首行 {{ item.first_row }} ·
          {{ item.message }}
        </li>
      </ul>
      <p v-if="ledger.errors_omitted" class="text-sm text-muted mt-2">
        另有 {{ ledger.errors_omitted }} 组未列出。
      </p>
    </template>
  </section>
</template>

<script setup>
import AppExpandTransition from '@/components/AppExpandTransition.vue'
import AppDataTable from '@/components/AppDataTable.vue'
import AppButton from '@/components/AppButton.vue'
import ImportErrorsPanel from '@/components/admin/project/ImportErrorsPanel.vue'
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { projectWorkspaceTarget } from '@/lib/projectWorkspace'
import { normalizeJob } from '@/lib/jobObserver'
import { listImportLedger } from '@/services/importJobsService'
import { getPbMessage } from '@/utils/pbErrors'
const props = defineProps({ projectId: { type: String, required: true } })
const route = useRoute()
const csvJobTarget = (id) =>
  projectWorkspaceTarget(props.projectId, 'materials', 'import', { method: 'csv', csvJob: id })
function csvJobAction(batch) {
  if (batch.mode === 'skip_invalid') {
    if (batch.status === 'validated') return '继续确认导入'
    if (['inspecting', 'queued', 'processing'].includes(batch.status)) return '查看导入进度'
  }
  if (
    ['skip_invalid', 'strict'].includes(batch.mode) &&
    ['completed', 'completed_with_errors', 'failed', 'cancelled'].includes(batch.status)
  )
    return '查看导入结果'
  return ''
}
function batchImportStatus(batch) {
  if (batch.status === 'inspecting') return '正在检查'
  if (batch.status === 'importing') return '正在导入'
  if (batch.status === 'error') return '导入失败'
  const kind = batch.mode === 'ocr' ? 'ocr' : 'csv'
  const labels = {
    queued: '等待处理',
    awaiting_confirmation: '检查完成，待确认',
    processing: kind === 'ocr' ? '正在提取' : '正在导入',
    completed: '导入完成',
    completed_with_errors: '导入完成，部分失败',
    failed: '导入失败',
    cancelled: '已取消'
  }
  return labels[normalizeJob(kind, batch).state] || '导入状态未记录'
}
const ledger = ref(null)
const selectedErrorJob = ref('')
let generation = 0,
  disposed = false

const ledgerError = ref('')

const loadingLedger = ref(false)

async function loadLedger() {
  const version = ++generation
  loadingLedger.value = true
  ledgerError.value = ''
  try {
    const value = await listImportLedger(props.projectId)
    if (disposed || version !== generation) return
    ledger.value = value
    await nextTick()
    if (!disposed && version === generation && /^#import-batch-[a-z0-9]{15}$/.test(route.hash)) {
      document.getElementById(route.hash.slice(1))?.scrollIntoView({ block: 'center' })
    }
  } catch (e) {
    if (disposed || version !== generation) return
    ledger.value = null
    ledgerError.value = getPbMessage(e, '批次台账加载失败。')
  } finally {
    if (!disposed && version === generation) loadingLedger.value = false
  }
}
watch(
  () => props.projectId,
  () => {
    ledger.value = null
    selectedErrorJob.value = ''
    loadLedger()
  },
  { immediate: true }
)
onBeforeUnmount(() => {
  disposed = true
  generation++
})
defineExpose({ loadLedger })
</script>

<style scoped>
.ledger-summary {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-4);
  margin-block: var(--space-3);
}
:deep(.ledger-table th),
:deep(.ledger-table td:nth-child(n + 2):nth-child(-n + 7)) {
  white-space: nowrap;
}
:deep(.ledger-table td:nth-child(8)) {
  min-width: 12rem;
}
:deep(.ledger-table td:last-child) {
  min-width: 7rem;
}
.batch-report-link {
  display: flex;
  align-items: center;
  font-size: var(--text-sm);
  min-height: var(--control-height);
  white-space: nowrap;
}
@media (max-width: 768px) {
  .batch-report-link {
    min-height: var(--control-height-touch);
  }
}
.batch-file {
  display: block;
  min-width: 8rem;
  max-width: 20rem;
  overflow-wrap: anywhere;
}
</style>
