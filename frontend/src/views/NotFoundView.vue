<template>
  <AuthLayout title="找不到这个页面" description="请核对链接地址，或从下方入口继续。">
    <RouterLink class="btn btn-primary" :to="auth.isLoggedIn ? '/workspace' : '/login'">
      {{ auth.isLoggedIn ? '返回工作台' : '前往登录' }}
    </RouterLink>
  </AuthLayout>
</template>

<script setup>
import AuthLayout from '@/components/AuthLayout.vue'
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
</script>
