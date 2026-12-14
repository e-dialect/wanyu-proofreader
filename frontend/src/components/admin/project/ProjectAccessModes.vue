<template>
  <fieldset class="access-modes">
    <legend class="form-label">{{ label }}</legend>
    <AppSwitchGroup as="div" :active="model" appearance="cards" class="access-mode-grid">
      <label v-for="mode in modes" :key="mode.value" class="access-mode-option">
        <input v-model="model" type="radio" :name="name" :value="mode.value" />
        <span
          ><strong>{{ mode.label }}</strong
          ><small>{{ mode.description }}</small></span
        >
      </label>
    </AppSwitchGroup>
  </fieldset>
</template>

<script setup>
import { useId } from 'vue'
import AppSwitchGroup from '@/components/AppSwitchGroup.vue'
defineProps({ label: { type: String, required: true }, modes: { type: Array, required: true } })
const model = defineModel({ type: String, required: true })
const name = useId()
</script>
