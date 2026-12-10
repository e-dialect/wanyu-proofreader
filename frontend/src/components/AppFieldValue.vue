<template>
  <component
    :is="as"
    v-bind="$attrs"
    class="app-field-value"
    :lang="lang || undefined"
    data-field-value-text
  >
    <template v-if="parts"
      ><span
        v-for="(part, index) in parts"
        :key="index"
        :class="{ 'source-value__hit': part.hit }"
        >{{ part.text }}</span
      ></template
    ><template v-else>{{ text || emptyLabel }}</template>
  </component>
  <FieldFontStatus v-if="fontNotice" :text="text" />
</template>

<script setup>
import { computed } from 'vue'
import FieldFontStatus from './FieldFontStatus.vue'
import { exactFieldSegments } from '@/lib/fieldValue'

defineOptions({ inheritAttrs: false })
const props = defineProps({
  value: { type: [String, Number], default: '' },
  lang: { type: String, default: '' },
  segments: { type: Array, default: null },
  as: { type: String, default: 'span' },
  emptyLabel: { type: String, default: '（空白）' },
  fontNotice: { type: Boolean, default: true }
})
const text = computed(() => String(props.value ?? ''))
const parts = computed(() => exactFieldSegments(text.value, props.segments))
</script>

<style scoped>
.app-field-value {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-family: var(--font-rare), var(--font-ui);
}
</style>
