/**
 * iPhone home-screen apps (iOS 26) can launch with a web view that is shorter than the
 * screen by the status bar height: viewport 793 on an 852pt iPhone 15. Only that area
 * is drawn, so the app must never be sized taller than the reported viewport (that
 * clips the bottom menu). iOS fixes the web view after the page is scrolled, so at
 * launch we briefly make the document scrollable and scroll it 1px to trigger that.
 *
 * Sets the CSS variable --app-h on <html> to the drawable height.
 */

export function isStandalone() {
  return (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    matchMedia('(display-mode: standalone)').matches
}

const isIPhone = () => /iPhone|iPod/.test(navigator.userAgent)

/** Full screen height for the current orientation (iOS keeps screen size in portrait). */
function screenHeight() {
  const portrait = matchMedia('(orientation: portrait)').matches
  return portrait ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height)
}

/** True when iOS gave the home-screen app less height than the screen. */
export function isShortViewport() {
  return isStandalone() && isIPhone() && window.innerHeight < screenHeight() - 1
}

export const nudgeLog: string[] = []

function update() {
  document.documentElement.style.setProperty('--app-h', `${window.innerHeight}px`)
}

/** Scroll the document by 1px and back, which makes iOS resize the web view to the full screen. */
function nudge(reason: string) {
  if (!isShortViewport()) return
  const root = document.documentElement
  root.classList.add('vp-nudge')
  // A timer, not requestAnimationFrame: rAF is paused while the page is hidden, which
  // would leave the page stuck in the scrollable state.
  setTimeout(() => {
    window.scrollTo(0, 1)
    setTimeout(() => {
      window.scrollTo(0, 0)
      root.classList.remove('vp-nudge')
      update()
      nudgeLog.push(`${reason}: ${window.innerHeight}`)
    }, 120)
  }, 0)
}

export function trackAppHeight() {
  update()
  for (const ev of ['resize', 'orientationchange', 'pageshow']) window.addEventListener(ev, update)
  window.visualViewport?.addEventListener('resize', update)
  document.addEventListener('visibilitychange', () => {
    update()
    if (document.visibilityState === 'visible') nudge('visible')
  })
  // Try at launch, and once more after iOS has settled.
  setTimeout(() => nudge('launch'), 50)
  setTimeout(() => nudge('retry'), 800)
}
