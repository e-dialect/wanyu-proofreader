<template>
  <AuthLayout title="登录">
    <div
      v-if="providerState === 'error' || providerState === 'retrying'"
      class="alert alert-error mb-4"
      :role="providerState === 'error' ? 'alert' : 'status'"
    >
      <p>
        {{
          providerState === 'error'
            ? '其他登录方式暂时无法加载。你仍可使用万语校坊账号登录。'
            : '正在加载其他登录方式…'
        }}
      </p>
      <AppButton
        ref="retryButton"
        class="mt-2"
        size="sm"
        :loading="providerState === 'retrying'"
        @click="loadProviders"
        >重新加载登录方式</AppButton
      >
    </div>
    <div
      v-if="providers.length"
      ref="methods"
      class="auth-methods"
      role="group"
      aria-label="登录方式"
    >
      <button
        type="button"
        class="auth-method"
        :class="{ active: !selectedProviderId }"
        :aria-pressed="!selectedProviderId"
        :disabled="loading"
        @click="selectProvider('')"
      >
        万语校坊账号
      </button>
      <button
        v-for="provider in providers"
        :key="provider.id"
        type="button"
        class="auth-method"
        :class="{ active: selectedProviderId === provider.id }"
        :aria-pressed="selectedProviderId === provider.id"
        :disabled="loading"
        @click="selectProvider(provider.id)"
      >
        {{ provider.name }}
      </button>
    </div>

    <form @submit.prevent="handleLogin">
      <AppField
        for="login-account"
        :label="selectedProvider ? `${selectedProvider.name}账号` : '昵称或邮箱'"
      >
        <input
          ref="accountInput"
          id="login-account"
          v-model.trim="email"
          type="text"
          class="form-control"
          :placeholder="
            selectedProvider ? `请输入${selectedProvider.name}账号` : '请输入昵称或邮箱'
          "
          autocomplete="username"
          :disabled="loading"
          required
        />
      </AppField>

      <AppField for="login-password" label="密码">
        <input
          id="login-password"
          v-model="password"
          type="password"
          class="form-control"
          placeholder="请输入密码"
          autocomplete="current-password"
          :disabled="loading"
          required
        />
      </AppField>

      <div v-if="success" class="alert alert-success" role="status">{{ success }}</div>
      <div v-if="error" class="alert alert-error" role="alert">{{ error }}</div>

      <AppButton
        type="submit"
        variant="primary"
        class="btn-block btn-lg"
        :disabled="!canSubmit"
        :loading="loading"
        loading-label="登录中…"
        >{{ selectedProvider ? `通过 ${selectedProvider.name} 登录` : '登录' }}</AppButton
      >
    </form>

    <p class="text-center mt-4">
      <RouterLink to="/learn/first-project">免登录体验新手校对练习</RouterLink>
    </p>
    <p class="text-center mt-4">
      <RouterLink to="/account/recover">忘记密码／恢复账号</RouterLink>
    </p>
    <p class="text-center mt-4 text-sm text-muted">
      还没有账号？
      <RouterLink :to="registerLocation">立即注册</RouterLink>
    </p>
  </AuthLayout>
</template>

<script setup>
import AppField from '@/components/AppField.vue'
import AuthLayout from '@/components/AuthLayout.vue'
import AppButton from '@/components/AppButton.vue'
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { listExternalProviders } from '@/services/authService'
import { useAuthStore } from '@/stores/auth'
import { getPbMessage } from '@/utils/pbErrors'
import { authPageLocation, authRedirect } from '@/lib/authRedirect'

const emit = defineEmits(['close'])

const router = useRouter()
const route = useRoute()
const auth = useAuthStore()

const email = ref('')
const password = ref('')
const loading = ref(false)
const error = ref(
  route.query.sessionsEnded === 'unknown'
    ? '本机已退出，但网络中断，无法确认其他设备是否已退出。请重新登录后再试。'
    : ''
)
const success = computed(() =>
  route.query.passwordChanged === '1'
    ? '密码已更新，请使用新密码登录。'
    : route.query.sessionsEnded === '1'
      ? '所有设备的现有登录已失效。本机草稿仍保留。'
      : ''
)
const providers = ref([])
const providerState = ref('idle')
const providerRequest = new AbortController()
const methods = ref(null)
const accountInput = ref(null)
const retryButton = ref(null)
onBeforeUnmount(() => providerRequest.abort())

async function loadProviders() {
  if (['loading', 'retrying'].includes(providerState.value)) return
  const retry = providerState.value === 'error'
  providerState.value = retry ? 'retrying' : 'loading'
  try {
    const list = await listExternalProviders({ signal: providerRequest.signal })
    if (providerRequest.signal.aborted) return
    providers.value = list
    providerState.value = 'ready'
  } catch {
    if (providerRequest.signal.aborted) return
    providerState.value = 'error'
  }
  if (retry) {
    await nextTick()
    if (!providerRequest.signal.aborted && document.activeElement === document.body) {
      const target =
        retryButton.value || methods.value?.querySelector('button') || accountInput.value
      target?.focus()
    }
  }
}
const selectedProviderId = ref('')
const registerLocation = computed(() => authPageLocation('/register', route.query.redirect))

const canSubmit = computed(() => email.value.trim() && password.value)
const selectedProvider = computed(
  () => providers.value.find((provider) => provider.id === selectedProviderId.value) || null
)

async function redirectAfterLogin() {
  const target = authRedirect(route.query.redirect) || '/workspace'

  emit('close')

  if (router.currentRoute.value.fullPath !== target) {
    await router.push(target)
  }
}

onMounted(async () => {
  if (auth.isLoggedIn) {
    await redirectAfterLogin()
    return
  }
  await loadProviders()
})

function selectProvider(providerId) {
  selectedProviderId.value = providerId
  password.value = ''
  error.value = ''
}

async function handleLogin() {
  if (loading.value) return

  loading.value = true
  error.value = ''

  try {
    if (selectedProvider.value) {
      await auth.loginExternal(selectedProvider.value.id, email.value.trim(), password.value)
    } else {
      await auth.login(email.value.trim(), password.value)
    }
    password.value = ''
    await redirectAfterLogin()
  } catch (e) {
    error.value = getPbMessage(
      e,
      selectedProvider.value
        ? '外部账号登录失败，请检查账号和密码'
        : '登录失败，请检查昵称、邮箱或密码'
    )
  } finally {
    loading.value = false
  }
}
</script>

<style scoped>
.auth-methods {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
  gap: var(--space-1);
  margin-bottom: var(--space-5);
  padding: 0.3rem;
  border-radius: var(--radius);
  background: var(--primary-light);
}

.auth-method {
  min-height: var(--control-height-touch);
  border: 0;
  border-radius: var(--radius-inset);
  padding: 0.65rem 0.75rem;
  color: var(--gray-600);
  background: transparent;
  cursor: pointer;
  font: inherit;
}

.auth-method.active {
  color: var(--primary);
  background: var(--surface);
  box-shadow: var(--shadow);
  font-weight: 600;
}
</style>
