<template>
  <component
    :is="as"
    ref="group"
    class="switch-group"
    :class="'switch-group--' + appearance"
    :role="as === 'div' ? 'group' : undefined"
  >
    <span
      ref="face"
      class="switch-face"
      :data-choice-key="sharedKey"
      aria-hidden="true"
      hidden
    ></span>
    <slot />
  </component>
</template>

<script setup>
import { inject, onBeforeUnmount, onMounted, onUpdated, ref } from 'vue'
import { routerKey } from 'vue-router'
import { slidePanel } from '@/lib/routeMotion'
import { slideSelection, takeMotionOrigin, visibleBox } from '@/lib/sharedMotion'

const props = defineProps({
  as: { type: String, default: 'nav' },
  active: { type: [String, Number, Boolean], required: true },
  appearance: { type: String, default: 'rail' },
  sharedKey: String,
  panel: String
})
const router = inject(routerKey, null)
const group = ref(null)
const face = ref(null)
let observer
let controls = []
let selected = null
let previousValue

function position() {
  const marker = face.value
  if (!marker) return
  marker.hidden = !selected?.offsetWidth
  if (marker.hidden) return
  Object.assign(marker.style, {
    left: selected.offsetLeft + 'px',
    top: selected.offsetTop + 'px',
    width: selected.offsetWidth + 'px',
    height: selected.offsetHeight + 'px'
  })
}

function sync() {
  const marker = face.value
  const items = Array.from(group.value.children).filter((el) => el !== marker)
  const next = items.find((el) =>
    el.matches(
      '[aria-pressed="true"], [aria-current]:not([aria-current="false"]), label:has(> input[type="radio"]:checked)'
    )
  )
  const sameItems = items.length === controls.length && items.every((el, i) => el === controls[i])
  if (sameItems && previousValue === props.active && selected === next) return
  if (observer && !sameItems) {
    observer.disconnect()
    observer.observe(group.value)
    for (const el of items) observer.observe(el)
  }
  const index = items.indexOf(next)
  const prior = props.sharedKey && takeMotionOrigin(props.sharedKey)
  const previousIndex = prior ? prior.index : controls.indexOf(selected)
  const changed =
    previousIndex >= 0 &&
    index >= 0 &&
    previousIndex !== index &&
    (prior || previousValue !== props.active)
  // Capture the painted face before retargeting the anchor, including mid-slide reversals.
  const origin = changed && (prior?.box || visibleBox(marker))
  if (!observer && selected !== next) {
    selected?.removeAttribute('data-switch-anchor')
    next?.setAttribute('data-switch-anchor', '')
  }
  controls = items
  selected = next
  previousValue = props.active
  marker.dataset.choiceIndex = index
  if (changed) marker.getAnimations().forEach((animation) => animation.cancel())
  if (observer) position()
  else marker.hidden = !selected
  // Reveal the selected control within a narrow strip without moving the document.
  const strip = group.value
  if (selected && strip.scrollWidth > strip.clientWidth) {
    const left = selected.offsetLeft
    if (left < strip.scrollLeft) strip.scrollLeft = left
    else if (left + selected.offsetWidth > strip.scrollLeft + strip.clientWidth)
      strip.scrollLeft = left + selected.offsetWidth - strip.clientWidth
  }
  if (!changed) return
  slideSelection(origin, marker)
  if (props.panel) {
    const scope = group.value.closest('dialog, main') || group.value.parentElement
    const target = Array.from(scope.querySelectorAll(props.panel)).find(
      (el) => el.getClientRects().length
    )
    slidePanel(target, Math.sign(index - previousIndex), router?.currentRoute.value)
  }
}
onMounted(() => {
  if (CSS.supports('anchor-scope: --choice') && CSS.supports('width: anchor-size(width)')) {
    face.value.setAttribute('data-anchored', '')
  } else {
    observer = new ResizeObserver(position)
  }
  sync()
})
onUpdated(sync)
onBeforeUnmount(() => observer?.disconnect())
</script>
