<template>
  <span
    v-if="fontState === 'loading'"
    class="field-font-status"
    role="status"
    data-font-state="loading"
    >字形正在加载，请稍候核对。</span
  >
  <span
    v-else-if="fontState === 'error'"
    class="field-font-status alert-error"
    role="alert"
    data-font-state="error"
    >补充字体未加载：{{ unavailable.map(codePointLabel).join('、') }}；原字符已保留。<button
      type="button"
      class="btn btn-quiet btn-sm"
      @click="retry"
    >
      重试字体
    </button></span
  >
</template>

<script setup>
import { computed } from 'vue'
import { codePointLabel } from '@/lib/rareCharacters'
import { useFontAvailability } from '@/composables/useFontAvailability'

const props = defineProps({ text: { type: String, required: true } })
const { state: fontState, unavailable, retry } = useFontAvailability(computed(() => [props.text]))
</script>

<style scoped>
.field-font-status {
  display: block;
  font-size: var(--text-xs);
  user-select: none;
}
</style>
