<template>
  <main class="container page page-form">
    <div class="flex items-center gap-3 mb-6">
      <RouterLink :to="backTarget" class="btn btn-secondary btn-sm">← 返回</RouterLink>
      <h1 class="compact-page-title">{{ isPractice ? '创建练习项目' : '创建新项目' }}</h1>
    </div>

    <div v-if="isPractice" class="alert mb-4" role="note">
      <strong>用虚构材料练习</strong>
      <p class="text-sm mt-2">
        创建后回到练习步骤。请在这里使用练习包与配套原文，正式资料请另选项目。
      </p>
    </div>

    <div class="card">
      <AppStatusPanel v-if="checkingPermission" state="pending" message="正在检查创建权限…" />
      <AppStatusPanel
        v-else-if="permissionError"
        state="error"
        title="暂时无法确认项目创建权限"
        :message="permissionError"
        retry-label="重新检查权限"
        @retry="checkPermission"
      />
      <div
        v-else-if="!auth.canCreateProjects && !createdProject"
        class="alert alert-error"
        role="alert"
      >
        你当前没有可用的项目创建额度。请联系平台管理员授权或调整额度。
      </div>
      <form v-else @submit.prevent="handleSubmit">
        <fieldset :disabled="loading || Boolean(createdProject)" class="creation-fields">
          <div v-if="auth.accessContext?.projectLimit != null" class="alert mb-4" role="status">
            当前拥有 {{ auth.accessContext.ownedProjectCount }} 个项目，还可创建
            {{ auth.accessContext.remainingProjects }} 个。
          </div>
          <AppField
            ><template #label
              >项目名称 <span class="required-mark" aria-hidden="true">*</span></template
            >
            <input
              id="new-project-name"
              v-model="form.name"
              type="text"
              class="form-control"
              maxlength="500"
              :placeholder="isPractice ? '如：我的校对练习' : '如：《莆田方言词典》校对项目'"
              required
            />
          </AppField>
          <fieldset class="access-mode-grid mb-4">
            <legend class="form-label">访问方式</legend>
            <label
              v-for="mode in accessModes"
              :key="mode.value"
              class="access-mode-option"
              :class="{ 'is-selected': form.accessMode === mode.value }"
            >
              <input
                v-model="form.accessMode"
                type="radio"
                name="project-access-mode"
                :value="mode.value"
              />
              <span
                ><strong>{{ mode.label }}</strong
                ><small>{{ mode.description }}</small></span
              >
            </label>
          </fieldset>
          <div v-if="form.accessMode === 'password'" class="form-group">
            <label for="new-project-password" class="form-label">项目口令</label>
            <input
              id="new-project-password"
              v-model="form.password"
              type="password"
              class="form-control"
              minlength="8"
              maxlength="72"
              required
              autocomplete="new-password"
              placeholder="至少 8 个字符，UTF-8 编码最多 72 字节"
            />
          </div>
          <AppField
            ><template #label>项目简介</template>
            <textarea
              id="new-project-description"
              v-model="form.description"
              class="form-control"
              placeholder="简要介绍本项目的背景、目标等（可选）"
            ></textarea>
          </AppField>
        </fieldset>
        <div v-if="error" class="alert alert-error" role="alert">{{ error }}</div>
        <div v-if="success && !error" class="alert alert-success" role="status">
          {{
            isPractice ? '练习项目已创建，正在返回练习步骤。' : '项目已创建，正在打开材料工作区。'
          }}
        </div>

        <div class="flex gap-3">
          <AppButton
            type="submit"
            variant="primary"
            :loading="loading"
            :loading-label="createdProject ? '正在打开…' : '创建中…'"
          >
            {{
              createdProject
                ? isPractice
                  ? '返回练习步骤'
                  : '打开材料工作区'
                : isPractice
                  ? '创建练习项目'
                  : '创建项目'
            }}
          </AppButton>
          <RouterLink :to="backTarget" class="btn btn-secondary">取消</RouterLink>
        </div>
      </form>
    </div>
    <AppDisclosure v-if="!isPractice" class="mt-4" label="创建后如何准备文件？">
      <p>
        有原文和条目时，先上传 PDF，再预检 CSV。条目会关联到预检时的原文。 仅导入 CSV
        也能开始校对。仅上传 PDF 时可以预览原文，启用文字层提取后还可提取非扫描页。
      </p>
      <RouterLink to="/admin/guide/project-files">查看 PDF、CSV 和校对页面说明</RouterLink>
    </AppDisclosure>
  </main>
</template>

<script setup>
import AppField from '@/components/AppField.vue'
import AppButton from '@/components/AppButton.vue'
import AppDisclosure from '@/components/AppDisclosure.vue'
import AppStatusPanel from '@/components/AppStatusPanel.vue'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter, RouterLink } from 'vue-router'
import { createProject } from '@/services/projectsService'
import { practiceGuideTarget, practiceStep } from '@/lib/practiceContext'
import { getPbMessage } from '@/utils/pbErrors'
import { useAuthStore } from '@/stores/auth'

const router = useRouter()
const route = useRoute()
const auth = useAuthStore()
const isPractice = computed(() => route.query.purpose === 'practice')
const currentPractice = (projectId) => ({
  projectId,
  role: 'manager',
  step: practiceStep('manager', route.query.practiceStep)
})
const backTarget = computed(() =>
  isPractice.value ? practiceGuideTarget(currentPractice(''), route.query) : '/admin'
)
const loading = ref(false)
const checkingPermission = ref(false)
const permissionError = ref('')
const error = ref('')
const success = ref(false)
const createdProject = ref(null)
const createdOwnerId = ref('')
let active = true
let submission = 0
const permissionController = new AbortController()
function currentSession() {
  const id = auth.user?.id
  const token = auth.token
  const path = route.fullPath
  return () => active && auth.user?.id === id && auth.token === token && route.fullPath === path
}
onBeforeUnmount(() => {
  active = false
  submission++
  permissionController.abort()
})

const form = ref({ name: '', description: '', accessMode: 'members_only', password: '' })
const accessModes = [
  {
    value: 'members_only',
    label: '指定成员',
    description: '默认选项，只有管理员指定的成员可以进入。'
  },
  { value: 'public', label: '公开加入', description: '任意已登录用户可以加入并成为校对员。' },
  { value: 'password', label: '口令加入', description: '输入正确项目口令后成为持久成员。' }
]

async function checkPermission() {
  if (checkingPermission.value) return
  checkingPermission.value = true
  permissionError.value = ''
  const isCurrent = currentSession()
  try {
    await auth.loadAccessContext({ force: true, signal: permissionController.signal })
  } catch (e) {
    if (isCurrent()) permissionError.value = getPbMessage(e, '请稍后重新检查。')
  } finally {
    if (isCurrent()) checkingPermission.value = false
  }
}
onMounted(checkPermission)

async function handleSubmit() {
  if (
    loading.value ||
    checkingPermission.value ||
    permissionError.value ||
    (!createdProject.value && !auth.canCreateProjects)
  )
    return
  if (createdProject.value && createdOwnerId.value !== auth.user?.id) return
  const generation = ++submission
  const sessionCurrent = currentSession()
  const isCurrent = () => generation === submission && sessionCurrent()
  loading.value = true
  error.value = ''
  try {
    if (!createdProject.value) {
      const project = await createProject({
        ...form.value,
        ...(isPractice.value ? { purpose: 'practice' } : {})
      })
      if (!isCurrent()) return
      createdProject.value = project
      createdOwnerId.value = auth.user?.id
      success.value = true
      // Store-owned publication already checks the originating session. A
      // failed permission refresh must not turn a created project into a
      // failed creation or delay entry to its material workspace.
      void auth.loadAccessContext({ force: true }).catch(() => {})
    }
    if (!isCurrent()) return
    const navigationFailure = await router.replace(
      isPractice.value
        ? practiceGuideTarget(currentPractice(createdProject.value.id), route.query)
        : {
            path: `/admin/projects/${createdProject.value.id}`,
            query: { section: 'materials', view: 'import' }
          }
    )
    if (navigationFailure) throw navigationFailure
  } catch (e) {
    if (!isCurrent()) return
    error.value = createdProject.value
      ? isPractice.value
        ? '练习项目已创建，但未能打开练习步骤。请重试返回，无需重新创建。'
        : '项目已创建，但材料工作区尚未打开。请重试打开，无需重新创建。'
      : getPbMessage(e, '创建失败，请重试')
  } finally {
    if (isCurrent()) loading.value = false
  }
}
</script>

<style scoped>
.creation-fields {
  border: 0;
  margin: 0;
  padding: 0;
  min-width: 0;
}
</style>
