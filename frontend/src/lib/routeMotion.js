// These query fields select a screen within an existing route. Search, paging
// and return context can change while someone is typing in that same screen.
const screenFields = [
  'section',
  'view',
  'tab',
  'method',
  'schemeView',
  'membersView',
  'practiceStep',
  'editor',
  'batch',
  'package',
  'mode'
]

export function routeMotionKind(to, from) {
  if (!from.matched.length) return null
  if (to.path !== from.path) return 'page'
  return screenFields.some((key) => to.query[key] !== from.query[key]) ? 'panel' : null
}

// The switch already presented this navigation within its content panel.
let presentedRoute
export function slidePanel(target, direction, route) {
  if (!target?.animate || !window.matchMedia('(prefers-reduced-motion: no-preference)').matches)
    return
  presentedRoute = route
  for (const animation of target.getAnimations()) {
    if (animation.id === 'route-entry') animation.cancel()
  }
  const tokens = getComputedStyle(target)
  target.animate(
    [
      { translate: `${direction * 20}px 0`, opacity: 0.65 },
      { translate: 'none', opacity: 1 }
    ],
    {
      id: 'route-entry',
      duration: parseFloat(tokens.getPropertyValue('--motion-normal')),
      easing: tokens.getPropertyValue('--ease-travel').trim()
    }
  )
}

export function animateRouteEntry(landmark, kind, route) {
  if (!landmark?.animate || !window.matchMedia('(prefers-reduced-motion: no-preference)').matches)
    return

  if (route && route === presentedRoute) return

  // Keep the shell and fixed editor tools in place. Only the new heading
  // travels, and an account form can slide in within its stationary card.
  const form = kind === 'page' && landmark.querySelector('.auth-content')
  const panel = kind === 'panel' && landmark.querySelector('[data-route-panel]')
  const target = form || panel || landmark
  const tokens = getComputedStyle(target)
  const timing = {
    id: 'route-entry',
    duration: parseFloat(
      tokens.getPropertyValue(kind === 'panel' ? '--motion-fast' : '--motion-normal')
    ),
    easing: tokens.getPropertyValue('--ease-out').trim()
  }
  for (const animation of target.getAnimations()) {
    if (animation.id === timing.id) animation.cancel()
  }
  if (form) {
    form.animate(
      [
        { opacity: 0.5, translate: '0 6px' },
        { opacity: 1, translate: 'none' }
      ],
      timing
    )
    return
  }
  target.animate([{ opacity: kind === 'panel' ? 0.78 : 0.55 }, { opacity: 1 }], timing)
  if (kind === 'page')
    target
      .querySelector('h1:not(.sr-only):not(:has(.motion-title))')
      ?.animate([{ translate: '0 6px' }, { translate: 'none' }], timing)
}
