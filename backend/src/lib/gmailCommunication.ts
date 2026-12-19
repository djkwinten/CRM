// Gmail communication helpers. No mailbox content is persisted by this module.
export type MailPart = { mimeType?: string; filename?: string; headers?: { name?: string; value?: string }[]; body?: { data?: string }; parts?: MailPart[] }
export type GmailMessage = { id: string; threadId?: string; labelIds?: string[]; internalDate?: string; snippet?: string; payload?: MailPart }

const EMAIL = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/i
export function normalizeEmail(value: unknown): string {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : ''
  // Restrict search/operator and header metacharacters, including braces and quotes.
  return email.length <= 254 && EMAIL.test(email) && !/[{}]/.test(email) ? email : ''
}
export function header(message: GmailMessage, name: string): string {
  return message.payload?.headers?.find(h => h.name?.toLowerCase() === name.toLowerCase())?.value || ''
}
function addresses(value: string): string[] {
  return (value.match(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) || []).map(normalizeEmail).filter(Boolean)
}
export function isSent(message: GmailMessage): boolean {
  return !!message.labelIds?.includes('SENT')
}
export function matchesContact(message: GmailMessage, contact: string): boolean {
  if (!contact || message.labelIds?.some(label => ['DRAFT', 'SPAM', 'TRASH'].includes(label))) return false
  return isSent(message)
    ? ['To', 'Cc', 'Bcc'].some(name => addresses(header(message, name)).includes(contact))
    : addresses(header(message, 'From')).includes(contact)
}
export function gmailQuery(contact: string): string {
  if (normalizeEmail(contact) !== contact || !contact) throw new Error('Ongeldig e-mailadres')
  return '{from:"' + contact + '" to:"' + contact + '" cc:"' + contact + '" bcc:"' + contact + '"} -in:drafts -in:trash -in:spam'
}
export function encodeBase64(value: string): string {
  const bytes = new TextEncoder().encode(value)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}
export function encodeBase64Url(value: string): string {
  return encodeBase64(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export function decodeBase64Url(value: string): string {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4)
  return new TextDecoder().decode(Uint8Array.from(atob(padded), c => c.charCodeAt(0)))
}
function collect(part: MailPart | undefined, mime: string): string[] {
  if (!part || part.filename || part.mimeType === 'message/rfc822') return []
  if (part.mimeType === mime && part.body?.data) return [decodeBase64Url(part.body.data)]
  return (part.parts || []).flatMap(p => collect(p, mime))
}
export function messageText(message: GmailMessage): string {
  const plain = collect(message.payload, 'text/plain').join('\n\n').trim()
  const html = collect(message.payload, 'text/html').join('\n\n')
  // Render as text only. Never return HTML to the CRM or load remote images.
  return (plain || html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/?(?:br|p|div|li|tr)\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"')
    .trim() || message.snippet || '').slice(0, 100000)
}
function safeMessageIds(value: string): string[] {
  return value.match(/<[\x21-\x3b\x3d\x3f-\x7e]+>/g) || []
}
function mimeSubject(value: string): string {
  // RFC 2047 encoded words, short enough for header length limits; folds only at word boundaries.
  const chunks: string[] = []
  let current = ''
  for (const char of value.replace(/[\r\n\x00]/g, ' ').slice(0, 250)) {
    if (new TextEncoder().encode(current + char).length > 42) { chunks.push(current); current = '' }
    current += char
  }
  if (current) chunks.push(current)
  return chunks.map(chunk => '=?UTF-8?B?' + encodeBase64(chunk) + '?=').join('\r\n ')
}
export type MailAttachment = {name:string; type:string; base64:string}
export function buildMail(from: string, to: string, subject: string, body: string, original?: GmailMessage, attachments: MailAttachment[] = []): { raw: string; threadId?: string } {
  const targets = to.split(',').map(v => v.trim())
  if (normalizeEmail(from) !== from || !from || targets.length > 2 || targets.some(v => !v || normalizeEmail(v) !== v)) throw new Error('Ongeldig e-mailadres')
  const headers = ['From: ' + from, 'To: ' + to, 'Subject: ' + mimeSubject(subject), 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64']
  if (original) {
    const id = safeMessageIds(header(original, 'Message-ID'))[0]
    if (!id || !original.threadId) throw new Error('Dit bericht kan niet als antwoord worden gekoppeld.')
    const references = [...safeMessageIds(header(original, 'References')).slice(-10), id]
    headers.push('In-Reply-To: ' + id, 'References: ' + references.join(' '))
  }
  const lines = encodeBase64(body).match(/.{1,76}/g) || []
  let content = lines.join('\r\n')
  if (attachments.length) {
    const boundary = 'crm-' + crypto.randomUUID()
    headers.splice(4, 2, 'Content-Type: multipart/mixed; boundary="' + boundary + '"')
    const parts = ['--'+boundary, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', content]
    for (const file of attachments) {
      const mime = /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(file.type) ? file.type : 'application/octet-stream'
      const name = encodeURIComponent(file.name).replace(/['()*]/g, c => '%'+c.charCodeAt(0).toString(16))
      parts.push('--'+boundary, 'Content-Type: '+mime, "Content-Disposition: attachment; filename*=UTF-8''"+name, 'Content-Transfer-Encoding: base64', '', (file.base64.match(/.{1,76}/g)||[]).join('\r\n'))
    }
    parts.push('--'+boundary+'--','')
    content=parts.join('\r\n')
  }
  return { raw: encodeBase64Url(headers.join('\r\n') + '\r\n\r\n' + content), ...(original ? { threadId: original.threadId } : {}) }
}
export async function passwordMatches(input: string, expected: string): Promise<boolean> {
  if (!expected || expected.length < 24 || !input || input.length > 512) return false
  const hash = async (value: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))
  const [a, b] = await Promise.all([hash(input), hash(expected)])
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}
