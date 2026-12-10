<template>
  <Teleport to="body">
    <Transition name="modal" appear @before-leave="deactivate">
      <div
        v-if="open"
        class="modal-backdrop"
        :class="{ 'modal-backdrop--drawer': drawer, 'modal-backdrop--covered': !topmost }"
        :inert="!topmost || undefined"
        :aria-hidden="!topmost || undefined"
        role="presentation"
        @mousedown.self="!closeOnBackdrop && $event.preventDefault()"
        @click.self="onBackdrop"
      >
        <section
          ref="dialogRef"
          class="confirmation-dialog"
          role="dialog"
          :aria-modal="topmost || undefined"
          :aria-labelledby="titleId"
          tabindex="-1"
          @keydown="onKeydown"
        >
          <div v-if="mark" class="confirmation-dialog__mark" aria-hidden="true">{{ mark }}</div>
          <div>
            <slot />
          </div>
          <div class="confirmation-dialog__actions">
            <slot name="actions" />
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<script>
import { shallowReactive } from 'vue'

// Teleported dialogs can belong to different parts of the same workspace.
const layers = shallowReactive([])
</script>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useBodyScrollLock } from 'reka-ui'
import { initialFocusTarget, wrapFocus } from '@/lib/modalFocus'

const props = defineProps({
  drawer: Boolean,
  open: { type: Boolean, default: false },
  titleId: { type: String, required: true },
  mark: { type: String, default: '' },
  closeOnBackdrop: { type: Boolean, default: true },
  closeOnEsc: { type: Boolean, default: true }
})

const emit = defineEmits(['close'])
const dialogRef = ref(null)
const layer = { dialog: dialogRef, trigger: null }
const topmost = computed(() => layers.at(-1) === layer)
const scrollLocked = useBodyScrollLock()

watch(
  () => props.open,
  async (isOpen) => {
    if (typeof document === 'undefined') return
    if (isOpen) {
      layer.trigger = document.activeElement
      layers.push(layer)
      scrollLocked.value = true
      await nextTick()
      if (props.open && topmost.value) initialFocusTarget(dialogRef.value)?.focus()
      return
    }
    restorePage()
  },
  { immediate: true }
)

onBeforeUnmount(restorePage)

function restorePage() {
  const index = layers.indexOf(layer)
  if (index < 0) return
  const previousFocus = layer.trigger
  const nextLayer = layers[index + 1]
  layers.splice(index, 1)
  layer.trigger = null
  if (scrollLocked.value) scrollLocked.value = false
  if (nextLayer) {
    // A route can remove an underlying dialog before its child closes.
    if (dialogRef.value?.contains(nextLayer.trigger)) nextLayer.trigger = previousFocus
    return
  }
  const parent = layers.at(-1)
  if (!parent) {
    if (previousFocus?.isConnected) previousFocus.focus?.()
    return
  }
  // Wait for Vue to uncover the parent and clear inert before restoring focus.
  nextTick(() => {
    if (layers.at(-1) !== parent) return
    const root = parent.dialog.value
    const target = root?.contains(previousFocus) ? previousFocus : initialFocusTarget(root)
    target?.focus?.()
  })
}

function deactivate(backdrop) {
  backdrop.inert = true
  backdrop.setAttribute('aria-hidden', 'true')
  // Closing restores keyboard shortcuts while the visual transition finishes.
  backdrop.querySelector('.confirmation-dialog')?.removeAttribute('aria-modal')
}

function onBackdrop() {
  if (props.closeOnBackdrop) emit('close')
}

function onKeydown(event) {
  if (event.key === 'Escape' && props.closeOnEsc) {
    event.preventDefault()
    emit('close')
    return
  }
  wrapFocus(event, dialogRef.value)
}
</script>
