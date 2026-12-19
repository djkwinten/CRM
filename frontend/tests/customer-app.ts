import assert from 'node:assert/strict'
import { mobilePlatform, invitePreference, rememberInvite } from '../src/lib/customerApp'

assert.equal(mobilePlatform('Mozilla iPhone'), 'ios')
assert.equal(mobilePlatform('Mozilla Macintosh', 'MacIntel', 5), 'ios')
assert.equal(mobilePlatform('Mozilla Android'), 'android')
assert.equal(mobilePlatform('Mozilla Macintosh', 'MacIntel', 0), null)
assert.equal(mobilePlatform('Mozilla Windows'), null)
const store = new Map<string,string>()
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key:string) => store.get(key) ?? null,
  setItem: (key:string, value:string) => store.set(key,value),
}})
assert.equal(invitePreference('/event/first'), null)
rememberInvite('/event/first', 'later')
assert.equal(invitePreference('/event/first'), 'later')
assert.equal(invitePreference('/event/second'), null)
rememberInvite('/event/second', 'installed')
assert.equal(invitePreference('/event/first'), 'later')
assert.equal(invitePreference('/event/second'), 'installed')
console.log('Customer web-app platform and invitation checks passed')
