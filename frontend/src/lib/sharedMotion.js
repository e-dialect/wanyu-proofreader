// Capture geometry only. The destination supplies its own authorized content,
// even when the project heading arrives in a later render.
const origins = new Map()
const flights = new Map()
const motionQuery = '(prefers-reduced-motion: no-preference)'

export function visibleBox(element) {
  if (!element || !window.matchMedia(motionQuery).matches) return null
  const box = element.getBoundingClientRect()
  return box.width &&
    box.height &&
    box.bottom > 0 &&
    box.right > 0 &&
    box.top < innerHeight &&
    box.left < innerWidth
    ? box
    : null
}

// Animate the decorative face beneath the labels, inside its own tab strip.
export function slideSelection(origin, target) {
  if (!origin || !target.animate) return
  const end = visibleBox(target)
  if (!end) return
  const styles = getComputedStyle(target)
  target.animate(
    [
      {
        transform: `translate(${origin.left - end.left}px, ${origin.top - end.top}px) scale(${origin.width / end.width}, ${origin.height / end.height})`
      },
      { transform: 'none' }
    ],
    {
      id: 'switch-selection',
      duration: parseFloat(styles.getPropertyValue('--motion-normal')),
      easing: styles.getPropertyValue('--ease-travel').trim()
    }
  )
}

export function moveSharedElement(origin, target) {
  flights.get(target)?.()
  const end = visibleBox(target)
  if (!origin || !end || !target.animate) return
  const dx = origin.left - end.left,
    dy = origin.top - end.top
  if (Math.abs(dx) + Math.abs(dy) + Math.abs(origin.width - end.width) < 2) return

  // The destination stays in layout and keeps its focus and hit target. A
  // presentation-only twin can cross scrolling tables or a native dialog rim.
  const styles = getComputedStyle(target)
  const twin = target.cloneNode(true)
  twin.removeAttribute('data-motion-key')
  twin.setAttribute('aria-hidden', 'true')
  twin.setAttribute('inert', '')
  Object.assign(twin.style, {
    position: 'fixed',
    inset: 'auto',
    top: end.top + 'px',
    left: end.left + 'px',
    width: end.width + 'px',
    height: end.height + 'px',
    margin: '0',
    pointerEvents: 'none',
    zIndex: 'var(--z-modal)',
    color: styles.color,
    backgroundColor: styles.backgroundColor,
    borderRadius: styles.borderRadius,
    font: styles.font,
    lineHeight: styles.lineHeight,
    letterSpacing: styles.letterSpacing,
    transformOrigin: 'top left',
    display: 'block'
  })
  const layer = target.closest('dialog[open]') || document.body
  layer.append(twin)
  const timing = {
    duration: parseFloat(styles.getPropertyValue('--motion-shared')),
    easing: styles.getPropertyValue('--ease-travel').trim()
  }
  const travel = twin.animate(
    [
      {
        transform: `translate(${dx}px, ${dy}px) scale(${origin.width / end.width}, ${origin.height / end.height})`
      },
      { transform: 'none' }
    ],
    { ...timing, id: 'shared-travel' }
  )
  const hidden = target.animate([{ opacity: 0 }, { opacity: 0 }], { ...timing, fill: 'both' })
  const preference = window.matchMedia(motionQuery)
  const finish = () => {
    travel.onfinish = travel.oncancel = null
    hidden.cancel()
    travel.cancel()
    twin.remove()
    flights.delete(target)
    window.removeEventListener('scroll', finish, true)
    window.removeEventListener('resize', finish)
    preference.removeEventListener('change', finish)
  }
  flights.set(target, finish)
  travel.onfinish = travel.oncancel = finish
  window.addEventListener('scroll', finish, true)
  window.addEventListener('resize', finish)
  preference.addEventListener('change', finish)
}

export function captureSharedRoute(to, from, motion) {
  origins.clear()
  for (const finish of flights.values()) finish()
  if (!motion || !window.matchMedia(motionQuery).matches) return
  const detail = [to, from].find((route) => route.name === 'ProjectDetail')
  function remember(element) {
    const box = visibleBox(element)
    if (box) origins.set(element.dataset.motionKey, { box, at: performance.now() })
  }
  if (detail && to.path !== from.path) {
    remember(
      document.querySelector(
        '[data-motion-key="' + CSS.escape('project-' + detail.params.id) + '"]'
      )
    )
  }
  for (const marker of document.querySelectorAll('.switch-face[data-choice-key]')) {
    const box = visibleBox(marker)
    if (box)
      origins.set(marker.dataset.choiceKey, {
        box,
        index: Number(marker.dataset.choiceIndex),
        at: performance.now()
      })
  }
}

export function takeMotionOrigin(key) {
  const origin = origins.get(key)
  origins.delete(key)
  // A slow response should reveal content in its final reading position.
  return origin && performance.now() - origin.at < 750 ? origin : null
}

function arrive(element, { value }) {
  if (!value) {
    delete element.dataset.motionKey
    return
  }
  element.dataset.motionKey = value
  const origin = takeMotionOrigin(value)
  if (origin) moveSharedElement(origin.box, element)
}

export const vSharedElement = {
  mounted: arrive,
  updated: arrive,
  beforeUnmount(element) {
    flights.get(element)?.()
  }
}
