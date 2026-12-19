import assert from 'node:assert/strict'
import { communicationRoutes } from '../src/routes/communication'
import { decodeBase64Url } from '../src/lib/gmailCommunication'

async function run() {
  const password = 'unpredictable-demo-secret-1234'
  const contact = 'client@example.com'
  const env = {
    DB: { prepare: (sql: string) => ({ bind: (..._args: unknown[]) => ({ run: async () => ({meta:{changes:0}}), first: async () => sql.includes('booking_files') ? (_args[0]===7 && _args[1]==='1' ? {name:'test.pdf',type:'application/pdf',base64:'SGVsbG8='}:null) : sql.includes('booking_contacts') ? ({ second_email: 'partner@example.com' }) : ({ email: contact }) }) }) } as unknown as D1Database,
    GMAIL_CLIENT_ID: 'test-client', GMAIL_CLIENT_SECRET: 'test-secret', GMAIL_COMMUNICATION_REFRESH_TOKEN: 'test-refresh',
    GMAIL_COMMUNICATION_PASSWORD: password, GMAIL_ACCOUNT: 'djkwinten@gmail.com',
  }
  const headers = { Authorization: 'Bearer ' + password }
  const incoming = { id: 'm1', threadId: 't1', labelIds: ['INBOX'], internalDate: '200', payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: 'Client <client@example.com>' }, { name: 'Message-ID', value: '<123@example.com>' }, { name: 'Subject', value: 'Feest' }], body: { data: 'SGVsbG8' } } }
  const unrelated = { ...incoming, id: 'private', payload: { headers: [{ name: 'From', value: 'private@example.com' }] } }
  let providerCalls = 0
  let sentRaw = ''
  let sentThread = ''
  const originalFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    providerCalls++
    const url = new URL(String(input))
    const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })
    if (url.hostname === 'oauth2.googleapis.com') {
      assert.match(String(init?.body), /refresh_token=test-refresh/)
      return json({ access_token: 'provider-access' })
    }
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer provider-access')
    if (url.pathname.endsWith('/profile')) return json({ emailAddress: env.GMAIL_ACCOUNT })
    if (url.pathname.endsWith('/messages/send')) {
      const data = JSON.parse(String(init?.body))
      sentRaw = decodeBase64Url(data.raw)
      sentThread = data.threadId
      return json({ id: 'new-id' })
    }
    if (url.pathname.endsWith('/messages')) {
      assert.match(url.searchParams.get('q') || '', /from:"client@example.com"/)
      assert.match(url.searchParams.get('q') || '', /from:"partner@example.com"/)
      return json({ messages: [{ id: 'm1' }, { id: 'private' }], nextPageToken: 'next-page' })
    }
    if (url.pathname.endsWith('/messages/m1')) return json(incoming)
    if (url.pathname.endsWith('/messages/private')) {
      assert.equal(url.searchParams.get('format'), 'metadata')
      return json(unrelated)
    }
    throw new Error('Unexpected mocked Gmail request')
  }) as typeof fetch
  try {
    let response = await communicationRoutes.request('/1/messages', {}, env)
    assert.equal(response.status, 401); assert.equal(providerCalls, 0)
    response = await communicationRoutes.request('/1/messages', { headers }, { ...env, GMAIL_COMMUNICATION_PASSWORD: undefined })
    assert.equal(response.status, 503); assert.equal(providerCalls, 0)
    response = await communicationRoutes.request('/1/messages', { headers: { ...headers, Origin: 'https://other.invalid' } }, env)
    assert.equal(response.status, 403); assert.equal(providerCalls, 0)
    response = await communicationRoutes.request('/1/messages', { headers }, env)
    assert.equal(response.status, 200); assert.match(response.headers.get('Cache-Control') || '', /no-store/)
    const page = await response.json() as { messages: { id: string; body: string }[]; nextPage: string }
    assert.deepEqual(page.messages.map(m => m.id), ['m1'])
    assert.equal(page.messages[0].body, 'Hello')
    assert.equal(page.nextPage, 'next-page')
    const send = (target: string, replyId: string) => communicationRoutes.request('/1/send', { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ contact: target, body: 'Bedankt!', replyId }) }, env)
    response = await send('wrong@example.com', 'm1')
    assert.equal(response.status, 400); assert.equal(sentRaw, '')
    response = await send(contact, 'private')
    assert.equal(response.status, 400); assert.equal(sentRaw, '')
    response = await send(contact, 'm1')
    assert.equal(response.status, 200)
    assert.equal(sentThread, 't1')
    assert.match(sentRaw, /To: client@example.com\r\n/)
    assert.match(sentRaw, /In-Reply-To: <123@example.com>/)
    response = await send(contact + ', partner@example.com', 'm1')
    assert.equal(response.status, 200)
    assert.match(sentRaw, /To: client@example.com, partner@example.com\r\n/)
    const sendWithFile = (file:string) => communicationRoutes.request('/1/send',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({contact,subject:'Test',body:'Bijlage',attachments:[file]})},env)
    const before = providerCalls
    response = await sendWithFile('file:8')
    assert.equal(response.status,400);assert.equal(providerCalls,before)
    response = await sendWithFile('file:7')
    assert.equal(response.status,200);assert.match(sentRaw,/multipart\/mixed/);assert.match(sentRaw,/test.pdf/)
    console.log('Gmail communication API tests passed (mocked Gmail and D1)')
  } finally { globalThis.fetch = originalFetch }
}
run().catch(error => { console.error(error); process.exitCode = 1 })
