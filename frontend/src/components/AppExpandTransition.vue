<template>
  <Transition
    :css="false"
    @enter="enter"
    @leave="leave"
    @enter-cancelled="interrupt"
    @leave-cancelled="interrupt"
    ><slot
  /></Transition>
</template>

<script setup>
// Keep the caller's v-if/v-show lifecycle, form nodes and natural height at rest.
const flights = new WeakMap()
const interrupted = new WeakMap()
function interrupt(el) {
  const animation = flights.get(el)
  if (!animation) return
  const style = getComputedStyle(el)
  interrupted.set(el, {
    height: style.height,
    opacity: style.opacity,
    translate: style.translate
  })
  animation.onfinish = null
  animation.cancel()
  flights.delete(el)
}
function toggle(el, done, open) {
  el.inert = !open
  const start = interrupted.get(el)
  interrupted.delete(el)
  if (!el.animate || !matchMedia('(prefers-reduced-motion: no-preference)').matches) {
    done()
    return
  }
  const style = getComputedStyle(el)
  const closed = {
    height: '0px',
    opacity: 0,
    translate: style.getPropertyValue('--disclosure-offset').trim()
  }
  const expanded = { height: style.height, opacity: 1, translate: 'none' }
  const animation = el.animate(
    [start || (open ? closed : expanded), open ? expanded : closed].map((frame) => ({
      ...frame,
      overflow: 'clip'
    })),
    {
      duration: parseFloat(style.getPropertyValue(open ? '--motion-normal' : '--motion-fast')),
      easing: style.getPropertyValue(open ? '--ease-out' : '--ease-in').trim()
    }
  )
  flights.set(el, animation)
  animation.onfinish = () => {
    flights.delete(el)
    done()
  }
}
const enter = (el, done) => toggle(el, done, true)
const leave = (el, done) => toggle(el, done, false)
</script>
