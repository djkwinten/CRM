import { useEffect, useState } from 'react'
import { Check, Copy, EllipsisVertical, Share, Smartphone, SquarePlus } from 'lucide-react'
import { customerAppPath } from '../../../shared/customerApp'
import { invitePreference, isStandalone, mobilePlatform, rememberInvite, takeInstallPrompt } from '../lib/customerApp'

export function CustomerAppInstall({ canInvite, slug }: { canInvite: boolean; slug: string }) {
  const path = customerAppPath('/event/' + slug)
  const platform = mobilePlatform(navigator.userAgent, navigator.platform, navigator.maxTouchPoints)
  const [standalone, setStandalone] = useState(isStandalone)
  const [preference, setPreference] = useState(() => path ? invitePreference(path) : null)
  const [help, setHelp] = useState(false)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [copyFailed, setCopyFailed] = useState(false)
  const iosSafari = /Safari/i.test(navigator.userAgent) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA|Instagram|FBAN|FBAV|MicroMessenger/i.test(navigator.userAgent)
  const inAppBrowser = /Instagram|FBAN|FBAV|MicroMessenger|WhatsApp|GSA|; wv\)/i.test(navigator.userAgent)

  useEffect(() => {
    const media = window.matchMedia('(display-mode: standalone)')
    const update = () => setStandalone(isStandalone())
    const installed = () => {
      if (path) rememberInvite(path, 'installed')
      setPreference('installed')
      setHelp(false)
    }
    media.addEventListener('change', update)
    window.addEventListener('appinstalled', installed)
    return () => {
      media.removeEventListener('change', update)
      window.removeEventListener('appinstalled', installed)
    }
  }, [path])

  if (!platform || !path || standalone || preference === 'installed' || !canInvite) return null
  const personalLink = window.location.origin + path

  function later() {
    if (path) rememberInvite(path, 'later')
    setPreference('later')
    setHelp(false)
  }

  async function install() {
    if (!path || busy) return
    const prompt = platform === 'android' ? takeInstallPrompt(path) : null
    if (!prompt) {
      setHelp(true)
      return
    }
    setBusy(true)
    try {
      await prompt.prompt()
      const choice = await prompt.userChoice
      if (choice.outcome === 'accepted') {
        rememberInvite(path, 'installed')
        setPreference('installed')
      } else later()
    } catch { setHelp(true) }
    finally { setBusy(false) }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(personalLink)
      setCopied(true)
      setCopyFailed(false)
    } catch { setCopyFailed(true) }
  }

  const buttonClass = 'w-full min-h-12 flex items-center justify-center gap-2 rounded-xl bg-[#064C3D] hover:bg-[#126C59] text-white text-sm font-bold px-4 py-3'
  if (preference === 'later' && !help) return (
    <button type="button" onClick={install} disabled={busy} className="w-full min-h-12 flex items-center justify-center gap-2 rounded-xl border border-[#D8E5DF] text-[#064C3D] bg-white px-4 py-3 text-sm font-semibold">
      <Smartphone size={19} /> {busy ? 'Even geduld…' : 'Zet jullie klantenpagina op je smartphone'}
    </button>
  )

  return (
    <section className="bg-white rounded-2xl shadow-sm border border-[#D8E5DF] p-5 space-y-4" aria-label="Klantenpagina op smartphone">
      <div className="flex items-center gap-3">
        <img src="/apple-touch-icon.png" alt="" className="w-14 h-14 rounded-xl border border-gray-200 shrink-0" />
        <div>
          <h2 className="font-bold text-gray-900">Jullie klantenpagina altijd bij de hand?</h2>
          <p className="text-sm text-gray-600 mt-1">Zet het DJ Kwinten-icoontje op je startscherm. Zo vind je alles terug met één tik.</p>
        </div>
      </div>
      {!help ? <>
        <button type="button" onClick={install} disabled={busy} className={buttonClass}><Smartphone size={19} /> {busy ? 'Even geduld…' : 'Ja, zet op mijn smartphone'}</button>
        <button type="button" onClick={later} className="w-full min-h-11 rounded-xl text-sm font-semibold text-gray-600 hover:bg-gray-50">Niet nu</button>
      </> : <>
        {(inAppBrowser || (platform === 'ios' && !iosSafari)) && (
          <div className="rounded-xl bg-[#F8F7F2] p-3 space-y-2 text-sm text-gray-700">
            <p>Open deze pagina eerst in {platform === 'ios' ? 'Safari' : 'Chrome'}. Kopieer eventueel jullie link en plak die in de adresbalk.</p>
            <button type="button" onClick={copyLink} className="min-h-11 flex items-center gap-2 font-semibold text-[#064C3D]">
              {copied ? <Check size={18} /> : <Copy size={18} />} {copied ? 'Link gekopieerd!' : 'Kopieer jullie link'}
            </button>
            {copyFailed && <input aria-label="Jullie persoonlijke link" readOnly value={personalLink} onFocus={event => event.currentTarget.select()} className="w-full text-xs bg-white border border-gray-300 rounded-lg p-2" />}
          </div>
        )}
        <ol className="space-y-3 text-sm text-gray-700">
          {platform === 'ios' ? <>
            <li className="flex items-center gap-3"><Share size={27} className="shrink-0 text-[#064C3D]" /><span><b>1.</b> Tik in Safari op <b>Deel</b> (pijltje omhoog). Soms zit dit onder het menu.</span></li>
            <li className="flex items-center gap-3"><SquarePlus size={27} className="shrink-0 text-[#064C3D]" /><span><b>2.</b> Kies <b>Zet op beginscherm</b>. Scrol eventueel naar beneden.</span></li>
            <li className="flex items-center gap-3"><Check size={27} className="shrink-0 text-[#064C3D]" /><span><b>3.</b> Zet <b>Open als webapp</b> aan als je dit ziet en tik op <b>Voeg toe</b>.</span></li>
          </> : <>
            <li className="flex items-center gap-3"><EllipsisVertical size={27} className="shrink-0 text-[#064C3D]" /><span><b>1.</b> Tik in Chrome rechtsboven op de drie puntjes.</span></li>
            <li className="flex items-center gap-3"><SquarePlus size={27} className="shrink-0 text-[#064C3D]" /><span><b>2.</b> Kies <b>App installeren</b> of <b>Toevoegen aan startscherm</b>.</span></li>
            <li className="flex items-center gap-3"><Check size={27} className="shrink-0 text-[#064C3D]" /><span><b>3.</b> Tik op <b>Installeren</b> of <b>Toevoegen</b>.</span></li>
          </>}
        </ol>
        <p className="text-sm text-gray-600">Klaar? Het DJ Kwinten-icoontje staat tussen je andere apps.</p>
        <button type="button" onClick={later} className={buttonClass}>Begrepen, terug naar jullie pagina</button>
      </>}
      <p className="text-xs text-gray-500 text-center">Gratis en volledig vrijblijvend. Alleen op je eigen toestel.</p>
    </section>
  )
}
