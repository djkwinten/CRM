import { customerAppPath } from '../../../shared/customerApp'

type InstallPrompt = Event & {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

type MobilePlatform = 'ios' | 'android' | null
export function mobilePlatform(ua: string, platform = '', touchPoints = 0): MobilePlatform {
  if (/iPad|iPhone|iPod/i.test(ua) || (/Mac/i.test(platform) && touchPoints > 1)) return 'ios'
  if (/Android/i.test(ua)) return 'android'
  return null
}

export function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
}

let deferred: { path: string; event: InstallPrompt } | null = null
let initialized = false

// Run before React renders, so the browser can discover the correct manifest
// and we can retain the native Android install request until the customer taps.
export function configureCustomerApp() {
  const path = customerAppPath(window.location.pathname)
  const existing = document.querySelector<HTMLLinkElement>('link[data-customer-app]')
  if (path) {
    const href = '/api/customer-app/' + path.slice('/event/'.length) + '/manifest.webmanifest'
    const link = existing || document.createElement('link')
    link.rel = 'manifest'
    link.dataset.customerApp = 'true'
    if (link.getAttribute('href') !== href) link.setAttribute('href', href)
    if (!existing) document.head.appendChild(link)
    if ('serviceWorker' in navigator) {
      // Only event pages are controlled; nothing is cached for offline use.
      void navigator.serviceWorker.register('/customer-app-worker.js', { scope: '/event/' }).catch(() => {})
    }
  } else {
    existing?.remove()
  }
  if (deferred?.path !== path) deferred = null
  if (initialized) return
  initialized = true
  window.addEventListener('beforeinstallprompt', event => {
    const current = customerAppPath(window.location.pathname)
    if (!current) return
    event.preventDefault()
    deferred = { path: current, event: event as InstallPrompt }
  })
  window.addEventListener('appinstalled', () => { deferred = null })
}

export function takeInstallPrompt(path: string) {
  if (deferred?.path !== path) return null
  const event = deferred.event
  deferred = null
  return event
}

export function invitePreference(path: string): string | null {
  try { return localStorage.getItem('djkwinten-app-invite:' + path) } catch { return null }
}
export function rememberInvite(path: string, value: 'later' | 'installed') {
  try { localStorage.setItem('djkwinten-app-invite:' + path, value) } catch { /* private browsing */ }
}
