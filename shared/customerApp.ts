// A web-app shortcut must always open the individual event, never the CRM dashboard.
export function customerAppPath(pathname: string): string | null {
  const match = /^\/event\/([a-z0-9_-]+)\/?$/i.exec(pathname)
  return match ? '/event/' + match[1] : null
}

export function customerAppManifest(slug: string) {
  const start = customerAppPath('/event/' + slug)
  if (!start || start !== '/event/' + slug) return null
  return {
    id: start,
    name: 'DJ Kwinten - Klantenpagina',
    short_name: 'DJ Kwinten',
    start_url: start,
    scope: '/',
    display: 'standalone',
    theme_color: '#064C3D',
    background_color: '#F8F7F2',
    icons: [192, 512].map(size => ({
      src: '/customer-app-' + size + '.png',
      sizes: size + 'x' + size,
      type: 'image/png',
      purpose: 'any',
    })),
  }
}
