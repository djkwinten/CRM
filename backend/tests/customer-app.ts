import assert from 'node:assert/strict'
import { customerAppManifest, customerAppPath } from '../../shared/customerApp'
import worker from '../src/index'

const first = 'trouw-voorbeeld-2027'
const second = 'feest-voorbeeld-2028'
assert.equal(customerAppPath('/event/' + first + '/'), '/event/' + first)
for (const path of ['/', '/agenda', '/vragenlijst/' + first, '/event/', '/event/../agenda', '/event/a/b', '//event/a']) assert.equal(customerAppPath(path), null)
assert.equal(customerAppManifest('https://example.com'), null)
assert.equal(customerAppManifest('a/b'), null)
assert.notEqual(customerAppManifest(first)?.id, customerAppManifest(second)?.id)
const response = await worker.fetch(new Request('https://example.test/api/customer-app/' + first + '/manifest.webmanifest'), { ENVIRONMENT: 'test' })
assert.equal(response.status, 200)
assert.match(response.headers.get('content-type') || '', /application\/manifest\+json/)
assert.match(response.headers.get('cache-control') || '', /no-store/)
const manifest = await response.json() as NonNullable<ReturnType<typeof customerAppManifest>>
assert.equal(manifest.start_url, '/event/' + first)
assert.equal(manifest.display, 'standalone')
assert.equal(manifest.id, manifest.start_url)
assert.deepEqual(manifest.icons.map(icon => icon.sizes), ['192x192', '512x512'])
const invalid = await worker.fetch(new Request('https://example.test/api/customer-app/invalid%2Fslug/manifest.webmanifest'), { ENVIRONMENT: 'test' })
assert.equal(invalid.status, 404)
console.log('Customer web-app manifest checks passed')
