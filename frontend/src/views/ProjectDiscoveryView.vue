<template>
  <main class="container page workspace-page project-hub work-catalog">
    <header class="page-heading">
      <div>
        <h1>项目</h1>
        <p>
          {{
            view === 'mine'
              ? '在不同项目承担不同职责，从这里回到具体工作。'
              : '公开项目可直接加入；口令项目验证后会保留你的成员身份。'
          }}
        </p>
      </div>
      <div class="page-heading-actions">
        <AppButton variant="ghost" :loading="loading" @click="loadProjects">
          <AppIcon name="refresh" />刷新</AppButton
        ><RouterLink v-if="auth.canCreateProjects" to="/admin/projects/new" class="btn btn-primary"
          ><AppIcon name="plus" />创建项目</RouterLink
        >
      </div>
    </header>
    <ProjectHubTabs :active="view" />
    <AppStatusPanel
      v-if="loadError"
      state="error"
      :title="hasValue ? '项目目录未更新，当前显示上次结果。' : '暂时无法读取项目目录。'"
      :message="loadError"
      retry-label="重新加载"
      @retry="loadProjects"
    />
    <div v-if="joinedProject && view === 'discover'" class="project-joined-banner">
      <div ref="joinStatus" role="status" tabindex="-1">
        <strong>已加入 {{ joinedProject.name }}</strong>
      </div>
      <div class="project-joined-actions">
        <RouterLink to="/projects?view=mine" class="btn btn-secondary">查看我的项目</RouterLink>
        <RouterLink
          v-if="joinedProject.capabilities.canProofread"
          :to="{ path: '/tasks', query: { project: joinedProject.id, view: 'available' } }"
          class="btn btn-primary"
          >开始校对<AppIcon name="arrow"
        /></RouterLink>
      </div>
    </div>
    <div
      v-if="scopedProjects.length"
      class="directory-filter"
      role="search"
      aria-label="当前项目目录"
    >
      <label class="directory-filter__field">
        <span class="sr-only">搜索项目名称或简介</span>
        <AppIcon name="search" />
        <input
          ref="searchInput"
          v-model="search"
          type="search"
          class="form-control"
          autocomplete="off"
          placeholder="搜索项目名称或简介"
        />
      </label>
      <AppButton v-if="search" size="sm" variant="ghost" @click="clearSearch">清除搜索</AppButton>
      <span v-if="projects.length" class="directory-filter__count" role="status">
        {{ search.trim() ? '找到' : '共' }} {{ projects.length }} 个项目
      </span>
    </div>
    <AppStatusPanel
      v-if="loading && !hasValue"
      data-route-panel
      state="pending"
      message="正在加载项目…"
    />
    <AppStatusPanel
      v-else-if="scopedProjects.length && !projects.length"
      data-route-panel
      state="empty"
      reason="none"
      message="没有匹配的项目。请更换关键词或清除搜索。"
    />
    <div v-else-if="hasValue && !scopedProjects.length" data-route-panel class="empty-state card">
      <img
        class="catalog-illustration"
        src="@/assets/catalog-folio.webp"
        width="144"
        height="96"
        alt=""
      />
      <div class="empty-state-text">
        {{ view === 'mine' ? '还没有参与的项目' : '目前没有可加入的项目' }}
      </div>
      <p>
        {{
          view === 'mine'
            ? '浏览可加入项目，或请项目管理员把你添加为成员。'
            : '指定成员项目不出现在目录中，请联系项目管理员添加。'
        }}
      </p>
      <RouterLink v-if="view === 'mine'" to="/projects?view=discover" class="btn btn-primary"
        >浏览项目</RouterLink
      >
    </div>
    <section
      v-else-if="projects.length"
      ref="projectList"
      class="project-card-grid"
      data-route-panel
      tabindex="-1"
      aria-label="项目列表"
    >
      <form
        v-for="project in pageProjects"
        :key="project.id"
        class="project-work-card"
        :aria-label="project.name"
        :aria-busy="joining === project.id"
        @submit.prevent="join(project, $event.currentTarget)"
      >
        <header class="project-work-card__header">
          <div>
            <span class="work-state">{{
              project.capabilities.isMember
                ? roleLabel(project.capabilities.projectRole)
                : accessLabel(project)
            }}</span>
            <h2>
              <span v-shared-element="'project-' + project.id" class="motion-title">{{
                project.name
              }}</span>
            </h2>
            <ProjectPurposeBadge :purpose="project.purpose" />
          </div>
        </header>
        <p v-if="project.description" class="project-description">{{ project.description }}</p>
        <label
          v-if="
            !project.capabilities.isMember &&
            !project.capabilities.isPlatformAdmin &&
            project.access_mode === 'password'
          "
          class="form-group"
          ><span class="form-label">项目口令</span
          ><input
            v-model="passwords[project.id]"
            type="password"
            class="form-control"
            maxlength="72"
            autocomplete="off"
            placeholder="输入管理员提供的口令"
            :readonly="Boolean(joining)"
            required
            :aria-describedby="
              joinErrorProjectId === project.id ? 'project-join-error' : undefined
            "
        /></label>
        <p
          v-if="joinErrorProjectId === project.id"
          id="project-join-error"
          class="alert alert-error"
          role="alert"
        >
          {{ joinError }}
        </p>
        <footer class="project-work-card__footer">
          <span>{{
            project.capabilities.isMember
              ? '已加入此项目'
              : project.access_mode === 'members_only'
                ? '由管理员指定成员'
                : '加入后成为项目校对员'
          }}</span><RouterLink
            v-if="project.capabilities.canManage"
            :to="`/admin/projects/${project.id}`"
            class="btn btn-secondary"
            >管理项目</RouterLink
          ><RouterLink
            v-else-if="project.capabilities.canProofread"
            :to="`/tasks?project=${project.id}`"
            class="btn btn-primary"
            >进入校对</RouterLink
          ><AppButton
            v-else
            type="submit"
            variant="primary"
            :loading="joining === project.id"
            :disabled="Boolean(joining)"
          >
            {{ joining === project.id ? '正在加入…' : '加入项目' }}
          </AppButton>
        </footer>
      </form>
    </section>
    <AppPagination
      v-if="totalPages > 1"
      label="项目目录分页"
      :page="pageNumber"
      :total-pages="totalPages"
      @change="changePage"
    />
  </main>
</template>
<script setup>
import { vSharedElement } from '@/lib/sharedMotion'
import ProjectPurposeBadge from '@/components/ProjectPurposeBadge.vue'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import ProjectHubTabs from '@/components/ProjectHubTabs.vue'
import AppIcon from '@/components/AppIcon.vue'
import AppButton from '@/components/AppButton.vue'
import AppPagination from '@/components/AppPagination.vue'
import AppStatusPanel from '@/components/AppStatusPanel.vue'
import '@/styles/work-catalog.css'
import { useAsyncResource } from '@/composables/useAsyncResource'
import { joinProject, listProjects } from '@/services/projectsService'
import { useAuthStore } from '@/stores/auth'
import { getPbMessage } from '@/utils/pbErrors'
const auth = useAuthStore(),
  route = useRoute()
const view = computed(() => (route.query.view === 'mine' ? 'mine' : 'discover'))
const passwords = ref({}),
  joining = ref(''),
  joinError = ref(''),
  joinErrorProjectId = ref(''),
  lastJoinedProjectId = ref(''),
  joinStatus = ref(null)
const confirmedJoins = shallowRef(new Map())
const {
  data,
  hasValue,
  pending: loading,
  error: loadError,
  reload
} = useAsyncResource(({ signal }) => listProjects({ scope: 'discoverable', signal }), {
  formatError: (cause) => getPbMessage(cause, '项目目录加载失败。')
})
const directory = computed(() => {
  const latest = new Map((data.value || []).map((project) => [project.id, project]))
  for (const [id, project] of confirmedJoins.value) latest.set(id, project)
  return latest
})
const joinedProject = computed(() => {
  const project = directory.value.get(lastJoinedProjectId.value)
  return project?.capabilities.isMember ? project : null
})
const scopedProjects = computed(() =>
  [...directory.value.values()].filter((project) =>
    view.value === 'mine'
      ? project.capabilities.isMember
      : !project.capabilities.isMember && ['public', 'password'].includes(project.access_mode)
  )
)
const search = ref('')
const searchInput = ref(null)
const projectList = ref(null)
const pageNumber = ref(1)
const pageSize = 24
const projects = computed(() => {
  const term = search.value.trim().toLocaleLowerCase()
  return term
    ? scopedProjects.value.filter((project) =>
        [project.name, project.description].some((field) =>
          field?.toLocaleLowerCase().includes(term)
        )
      )
    : scopedProjects.value
})
const totalPages = computed(() => Math.ceil(projects.value.length / pageSize))
const pageProjects = computed(() => {
  const start = (pageNumber.value - 1) * pageSize
  return projects.value.slice(start, start + pageSize)
})
watch(view, () => {
  search.value = ''
  pageNumber.value = 1
})
watch(search, () => {
  pageNumber.value = 1
})
watch(totalPages, (count) => {
  pageNumber.value = Math.min(pageNumber.value, Math.max(1, count))
})
async function changePage(number) {
  pageNumber.value = number
  await nextTick()
  projectList.value?.focus({ preventScroll: true })
  projectList.value?.scrollIntoView({ block: 'start' })
}
function clearSearch() {
  search.value = ''
  searchInput.value?.focus()
}
async function loadProjects() {
  // Keep successful join responses until a fresh directory snapshot replaces them.
  const knownJoins = confirmedJoins.value
  const result = await reload()
  if (result.ok && knownJoins.size && confirmedJoins.value === knownJoins) {
    confirmedJoins.value = new Map()
  }
}
let active = true
onBeforeUnmount(() => {
  active = false
})
onMounted(loadProjects)
async function join(project, form) {
  if (joining.value) return
  const userId = auth.user?.id
  const hadFocus = form.contains(document.activeElement)
  joining.value = project.id
  joinError.value = ''
  joinErrorProjectId.value = ''
  try {
    const joined = await joinProject(project.id, passwords.value[project.id] || '')
    if (!active || auth.user?.id !== userId) return
    const restoreFocus =
      hadFocus &&
      (form.contains(document.activeElement) || document.activeElement === document.body)
    passwords.value[project.id] = ''
    confirmedJoins.value = new Map(confirmedJoins.value).set(joined.id, joined)
    lastJoinedProjectId.value = joined.id
    void Promise.allSettled([loadProjects(), auth.loadAccessContext({ force: true })])
    if (restoreFocus) {
      await nextTick()
      joinStatus.value?.focus()
    }
  } catch (cause) {
    if (active && auth.user?.id === userId) {
      joinError.value = getPbMessage(cause, '加入项目失败。')
      joinErrorProjectId.value = project.id
    }
  } finally {
    joining.value = ''
  }
}
function accessLabel(project) {
  return (
    { public: '公开加入', password: '口令加入', members_only: '指定成员' }[project.access_mode] ||
    '指定成员'
  )
}
function roleLabel(role) {
  return { owner: '项目所有者', manager: '项目管理员', proofreader: '校对员' }[role] || '平台管理'
}
</script>

<style scoped>
.directory-filter {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-bottom: var(--space-4);
}
.directory-filter__field {
  position: relative;
  flex: 1 1 15rem;
  max-width: 22rem;
  min-width: 0;
}
.directory-filter__field .app-icon {
  position: absolute;
  inset-inline-start: var(--space-3);
  top: 50%;
  transform: translateY(-50%);
  color: var(--ink-muted);
  pointer-events: none;
}
.directory-filter__field input {
  padding-inline-start: calc(var(--space-3) + 20px + var(--space-2));
}
.directory-filter__count {
  color: var(--ink-muted);
  font-size: var(--text-sm);
}
.project-joined-banner [role='status'] {
  min-width: 0;
  overflow-wrap: anywhere;
}
.project-joined-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
</style>
