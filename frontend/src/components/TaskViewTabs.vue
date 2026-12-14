<template>
  <AppSwitchGroup
    :active="selected"
    shared-key="tasks"
    panel="[data-route-panel]"
    class="task-view-tabs section-tabs"
    aria-label="任务视图"
  >
    <RouterLink
      v-for="(view, index) in taskViews"
      :key="view.id"
      :to="taskViewLocation(view.id, route.query)"
      :aria-current="selected === index ? 'page' : undefined"
    >
      {{ view.label }}
    </RouterLink>
  </AppSwitchGroup>
</template>
<script setup>
import AppSwitchGroup from '@/components/AppSwitchGroup.vue'
import { computed } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { taskViewIndex, taskViewLocation, taskViews } from '@/lib/taskViews'

const route = useRoute()
const selected = computed(() => taskViewIndex(route))
</script>
