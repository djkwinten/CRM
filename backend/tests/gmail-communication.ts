import assert from 'node:assert/strict'
import { buildMail, decodeBase64Url, gmailQuery, matchesContact, messageText, normalizeEmail, passwordMatches, type GmailMessage } from '../src/lib/gmailCommunication'

async function run() {
  const contact = 'client@example.com'
  assert.equal(normalizeEmail('  CLIENT@example.com '), contact)
  assert.equal(normalizeEmail('client@example.com\r\nBcc: other@example.com'), '')
  assert.throws(() => gmailQuery('a@example.com" OR in:anywhere'))
  assert.match(gmailQuery(contact), /from:"client@example.com"/)
  const incoming: GmailMessage = { id: 'm1', threadId: 't1', labelIds: ['INBOX'], payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: 'Client <client@example.com>' }, { name: 'Message-ID', value: '<123@example.com>' }, { name: 'Subject', value: 'Feest' }], body: { data: 'SGVsbG8' } } }
  assert.equal(matchesContact(incoming, contact), true)
  assert.equal(matchesContact(incoming, 'other@example.com'), false)
  assert.equal(matchesContact({ ...incoming, labelIds: ['DRAFT'] }, contact), false)
  assert.equal(matchesContact({ ...incoming, payload: { headers: [{ name: 'From', value: 'evilclient@example.com' }] } }, contact), false)
  assert.equal(matchesContact({ id: 'm2', labelIds: ['SENT'], payload: { headers: [{ name: 'To', value: 'Client <client@example.com>' }] } }, contact), true)
  assert.equal(messageText(incoming), 'Hello')
  const mail = buildMail('djkwinten@gmail.com', contact, 'Re: Feest', 'Dag, bedankt! 🎉', incoming)
  const raw = decodeBase64Url(mail.raw)
  assert.equal(mail.threadId, 't1')
  assert.match(raw, /To: client@example.com\r\n/)
  assert.match(raw, /In-Reply-To: <123@example.com>/)
  assert.match(raw, /References: <123@example.com>/)
  assert.equal(Buffer.from(raw.split('\r\n\r\n')[1], 'base64').toString('utf8'), 'Dag, bedankt! 🎉')
  assert.throws(() => buildMail('djkwinten@gmail.com', 'client@example.com\r\nBcc: bad@example.com', 'Feest', 'Hi'))
  assert.throws(() => buildMail('djkwinten@gmail.com', contact, 'Feest', 'Hi', { id: 'missing' }))
  assert.equal(await passwordMatches('short', 'short'), false)
  assert.equal(await passwordMatches('long-unpredictable-password-123', 'long-unpredictable-password-123'), true)
  assert.equal(await passwordMatches('long-unpredictable-password-124', 'long-unpredictable-password-123'), false)
  console.log('Gmail communication helpers passed')
}
run().catch(error => { console.error(error); process.exitCode = 1 })
