export type TemplateKey = 'vragenlijst_reminder' | 'feest_nadert' | 'review_request' | 'aanvraag_followup' | 'afwijzing' | 'voorschot_reminder' | 'dansfeest_je' | 'dansfeest_jullie' | 'trouwfeest_jullie'

export interface EmailTemplate {
  id: number
  key: TemplateKey | string
  name: string
  category?: string
  subject: string
  body: string
  created_at?: string
  updated_at: string
}

type CloudEnv = {
  STORAGE?: R2Bucket
}

const TEMPLATES_KEY = 'data/email-templates.json'

export const DEFAULT_EMAIL_TEMPLATES: Record<TemplateKey, { name: string; subject: string; body: string }> = {
  vragenlijst_reminder: {
    name: 'Vragenlijst herinnering',
    subject: 'Herinnering: vragenlijst voor jullie feest op {{feest_datum}}',
    body: `Dag {{naam}},

Jullie feest op {{feest_datum}} komt dichterbij.
Ik heb de vragenlijst nog niet ontvangen.

Willen jullie die nog even invullen via:
{{vragenlijst_link}}

Zo kan ik alles goed voorbereiden.

Groetjes,
DJ Kwinten`
  },
  feest_nadert: {
    name: 'Feest nadert',
    subject: 'Jullie feest op {{feest_datum}} komt eraan!',
    body: `Dag {{naam}},

Jullie feest op {{feest_datum}} komt steeds dichterbij — en ik kijk er al enorm naar uit!

Neem gerust nog eens de tijd om jullie vragenlijst te controleren of aan te vullen:
{{vragenlijst_link}}

Heb je ondertussen nog vragen of wil je iets aanpassen? Laat het gerust weten.

Groetjes,
DJ Kwinten`
  },
  review_request: {
    name: 'Review vragen',
    subject: 'Bedankt voor het fijne feest, {{naam}}!',
    body: `Dag {{naam}},

Nog eens bedankt voor het fijne feest op {{feest_datum}}.
Ik hoop dat jullie en jullie gasten een fantastische avond hebben gehad.

Als jullie tevreden waren, zouden jullie dan een korte Google review willen achterlaten?
{{review_link}}

Dat helpt mij enorm.

Groetjes,
DJ Kwinten`
  },
  aanvraag_followup: {
    name: 'Aanvraag follow-up',
    subject: 'Even opvolgen over jouw aanvraag bij DJ Kwinten',
    body: `Dag {{naam}},

Ik wilde even jouw aanvraag voor {{feest_datum}} opvolgen.

Heb je nog vragen, twijfel je nog ergens over of wil je graag bevestigen? Laat gerust iets weten.

Ik help je graag verder.

Groetjes,
DJ Kwinten`
  },
  voorschot_reminder: {
    name: 'Voorschot herinnering',
    subject: 'Automatische herinnering – voorschotfactuur DJ Kwinten',
    body: `Hey,

Dit is een automatisch berichtje van DJ Kwinten.

Enkele dagen geleden bezorgde ik jullie de overeenkomst en voorschotfactuur. Deze documenten kunnen jullie ook steeds terugvinden op jullie persoonlijke klantenpagina, onder 'Bestanden'.

{{klantenpagina_link}}

Via deze weg wil ik jullie er graag aan herinneren dat het voorschot nog niet ontvangen werd.

De betaling van het voorschot bevestigt de overeenkomst en zorgt ervoor dat jullie datum definitief wordt vastgehouden. Zolang het voorschot niet ontvangen is, kan ik de datum helaas nog niet definitief garanderen.

Is het voorschot ondertussen betaald? Dan mogen jullie dit bericht uiteraard negeren.

Alvast bedankt om dit even in orde te brengen!

Groetjes,
DJ Kwinten`
  },
  afwijzing: {
    name: 'Afwijzing / doorgeven',
    subject: 'Jouw aanvraag voor {{feest_datum}}',
    body: `Dag {{naam}},

Bedankt voor je aanvraag voor {{feest_datum}}.

Helaas kan ik deze aanvraag niet verder opnemen.
Reden: {{afgewezen_reden}}

Indien gewenst kan ik je eventueel doorverwijzen naar een collega-DJ.

Groetjes,
DJ Kwinten`
  },
  dansfeest_je: {
    name: 'Dansfeest – JE',
    subject: 'DJ voor jouw feest',
    body: `Dag {{voornaam}},

Bedankt voor je interesse in mijn DJ-diensten! 🎶

Mijn all-in prijs bedraagt €700, inclusief professionele licht- en geluidsinstallatie, sfeerverlichting, opbouw en afbraak. Vier je binnen een straal van 20 km rond Deinze? Dan zijn ook de vervoerskosten inbegrepen.

Mijn installatie wordt vooraf opgebouwd en vanaf de start van het feest zorg ik voor gezellige achtergrondmuziek, zodat iedereen rustig kan aankomen, bijpraten en genieten van een hapje en een drankje. Zelf ben ik aanwezig vanaf de start van het dansfeest en zorg ik ervoor dat de muziek en sfeer helemaal goed zitten. 🕺💃

Ik werk bovendien niet met een vast einduur. Zolang de sfeer goed zit en iedereen nog graag verder feest, gaan we gewoon door! 🎉

Wil je graag dat ik al tijdens de receptie aanwezig ben? Geen probleem! Hiervoor reken ik een vaste meerprijs van €75.

Als all-round DJ met meer dan 20 jaar ervaring speel ik graag in op de sfeer en de wensen van jou en je gasten. Je mag rekenen op een gevarieerde, commerciële muziekmix met zowel herkenbare meezingers als dansplaten voor verschillende generaties.

Twijfel je nog of ik de juiste DJ ben voor jouw feest? Dan kunnen we gerust even videobellen. Zo kunnen we alvast kennismaken en bespreken wat je precies voor ogen hebt.

Extra feestplezier met mijn nieuwe photobooth! 📸

Wil je jouw feest nog onvergetelijker maken? Ontdek dan zeker mijn nieuwe professionele photobooth met direct afgedrukte foto's. Een leuke activiteit voor jong en oud én een tastbare herinnering om mee naar huis te nemen.

De combinatie van DJ en photobooth biedt heel wat voordelen:

- Een voordelige combinatieprijs ten opzichte van afzonderlijke verhuur.
- Beschikbaar van het begin tot het einde van je feest, zonder beperkt aantal huururen.
- Geen zorgen over een tussentijds afhaalmoment.
- Persoonlijke ondersteuning bij eventuele problemen wanneer ik aanwezig ben.

Doordat ik als DJ doorgaans als eerste opbouw en als laatste vertrek, kan je optimaal genieten van de photobooth gedurende het volledige feest!

Daarnaast kan je bij mij ook terecht voor een karaokeset. 🎤

Hoe verloopt een boeking?

Ik hou de datum gedurende 14 dagen vrijblijvend voor je vrij in mijn agenda.

Ben je overtuigd? Dan maak ik een persoonlijke klantenpagina voor je aan. Hier kan je alle nodige gegevens bezorgen voor het contract. Samen met het contract ontvang je een voorschotfactuur van €100 om de datum definitief vast te leggen.

Via deze klantenpagina krijg je ook toegang tot een uitgebreide vragenlijst die je op je eigen tempo kan invullen.

Ongeveer twee weken voor het feest nemen we alles nog eens samen door, zodat ik goed weet wat je verwacht en jij zorgeloos kan genieten van je feest.

Heb je tussendoor vragen of opmerkingen? Dan ben ik uiteraard steeds bereikbaar via mail of WhatsApp.

Neem zeker ook eens een kijkje op www.djkwinten.be. Daar vind je recente reviews, foto's en filmpjes van mijn feesten en meer informatie over mijn photobooths en karaokeset.

Ik kijk er alvast naar uit om van je te horen en er samen een onvergetelijk feest van te maken! 🥳

Met vriendelijke groet,

Den Tandt Kwinten (DJ Kwinten)`
  },
  dansfeest_jullie: {
    name: 'Dansfeest – JULLIE',
    subject: 'DJ voor jullie feest',
    body: `Dag {{naam}},

Bedankt voor jullie interesse in mijn DJ-diensten! 🎶

Mijn all-in prijs bedraagt €700, inclusief professionele licht- en geluidsinstallatie, sfeerverlichting, opbouw en afbraak. Vieren jullie binnen een straal van 20 km rond Deinze? Dan zijn ook de vervoerskosten inbegrepen.

Mijn installatie wordt vooraf opgebouwd en vanaf de start van het feest zorg ik voor gezellige achtergrondmuziek, zodat iedereen rustig kan aankomen, bijpraten en genieten van een hapje en een drankje. Zelf ben ik aanwezig vanaf de start van het dansfeest en zorg ik ervoor dat de muziek en sfeer helemaal goed zitten. 🕺💃

Ik werk bovendien niet met een vast einduur. Zolang de sfeer goed zit en jullie nog graag verder feesten, gaan we gewoon door! 🎉

Willen jullie graag dat ik al tijdens de receptie aanwezig ben? Geen probleem! Hiervoor reken ik een vaste meerprijs van €75.

Als all-round DJ met meer dan 20 jaar ervaring speel ik graag in op de sfeer en de wensen van jullie en jullie gasten. Jullie mogen rekenen op een gevarieerde, commerciële muziekmix met zowel herkenbare meezingers als dansplaten voor verschillende generaties.

Twijfelen jullie nog of ik de juiste DJ ben voor jullie feest? Dan kunnen we gerust even videobellen. Zo kunnen we alvast kennismaken en bespreken wat jullie precies voor ogen hebben.

Extra feestplezier met mijn nieuwe photobooth! 📸

Willen jullie het feest nog onvergetelijker maken? Ontdek dan zeker mijn nieuwe professionele photobooth met direct afgedrukte foto's. Een leuke activiteit voor jong en oud én een tastbare herinnering om mee naar huis te nemen.

De combinatie van DJ en photobooth biedt heel wat voordelen:

- Een voordelige combinatieprijs ten opzichte van afzonderlijke verhuur.
- Beschikbaar van het begin tot het einde van jullie feest, zonder beperkt aantal huururen.
- Geen zorgen over een tussentijds afhaalmoment.
- Persoonlijke ondersteuning bij eventuele problemen wanneer ik aanwezig ben.

Doordat ik als DJ doorgaans als eerste opbouw en als laatste vertrek, kunnen jullie optimaal genieten van de photobooth gedurende het volledige feest!

Daarnaast kunnen jullie bij mij ook terecht voor een karaokeset. 🎤

Hoe verloopt een boeking?

Ik hou de datum gedurende 14 dagen vrijblijvend voor jullie vrij in mijn agenda.

Zijn jullie overtuigd? Dan maak ik een persoonlijke klantenpagina voor jullie aan. Hier kunnen jullie alle nodige gegevens bezorgen voor het contract. Samen met het contract ontvangen jullie een voorschotfactuur van €100 om de datum definitief vast te leggen.

Via deze klantenpagina krijgen jullie ook toegang tot een uitgebreide vragenlijst die jullie op eigen tempo kunnen invullen.

Ongeveer twee weken voor het feest nemen we alles nog eens samen door, zodat ik goed weet wat jullie verwachten en jullie zorgeloos kunnen genieten van het feest.

Hebben jullie tussendoor vragen of opmerkingen? Dan ben ik uiteraard steeds bereikbaar via mail of WhatsApp.

Neem zeker ook eens een kijkje op www.djkwinten.be. Daar vinden jullie recente reviews, foto's en filmpjes van mijn feesten en meer informatie over mijn photobooths en karaokeset.

Ik kijk er alvast naar uit om van jullie te horen en er samen een onvergetelijk feest van te maken! 🥳

Met vriendelijke groet,

Den Tandt Kwinten (DJ Kwinten)`
  },
  trouwfeest_jullie: {
    name: 'Trouwfeest',
    subject: 'DJ voor jullie trouwfeest',
    body: `Beste {{naam}},

Goed nieuws: ik ben nog beschikbaar op jullie trouwdag, {{feest_datum}}! 🎉

Binnenkort beleven jullie een van de mooiste dagen van jullie leven. Dat jullie mij overwegen om daar muzikaal deel van uit te maken, waardeer ik enorm.

Als all-round DJ met meer dan 20 jaar ervaring vind ik het belangrijk dat jullie zorgeloos kunnen genieten van jullie trouwfeest. Van sfeervolle achtergrondmuziek tijdens de receptie tot een volle dansvloer tijdens het avondfeest: ik stem de muziek af op jullie wensen en de sfeer van het moment.

Samen zorgen we voor een trouwfeest waar jullie en jullie gasten nog lang met plezier op terugkijken!

Mijn trouwformules

🎉 Avondfeest – €850

✔ Professionele geluids- en lichtinstallatie
✔ Sfeerverlichting (uplights)
✔ Opbouw en afbraak
✔ DJ zonder vaste eindtijd
✔ Verplaatsing inbegrepen binnen een straal van 20 km rond Deinze

🥂 Receptie + avondfeest – €950

✔ Alles uit de formule Avondfeest
✔ Achtergrondmuziek tijdens de receptie
✔ Muzikale begeleiding van jullie intrede in de feestzaal
✔ Draadloze microfoon voor speeches en aankondigingen
✔ Begeleiding van speeches en andere geplande muziekfragmenten

💒 Ceremonie + receptie + avondfeest – €1.200

✔ Alles uit de formule Receptie + avondfeest
✔ Extra geluidsinstallatie voor de ceremonie
✔ Draadloze microfoons
✔ Muzikale begeleiding van de ceremonie
✔ Volledige technische ondersteuning

Bij alle formules werk ik zonder vast einduur. Zolang de sfeer goed zit en jullie gasten nog graag verder feesten, gaan we gewoon door! 🥳

Extra mooie herinneringen met mijn nieuwe photobooth! 📸

Willen jullie naast een onvergetelijk dansfeest ook spontane, grappige en mooie herinneringen vastleggen? Ontdek dan zeker mijn nieuwe professionele photobooth met direct afgedrukte foto's.

De combinatie van DJ en photobooth biedt jullie heel wat voordelen:

- Een voordelige combinatieprijs ten opzichte van afzonderlijke verhuur.
- Beschikbaar van het begin tot het einde van jullie trouwfeest, zonder beperkt aantal huururen.
- Geen zorgen over een tussentijds afhaalmoment.
- Persoonlijke ondersteuning bij eventuele technische problemen wanneer ik aanwezig ben.
- Een leuke activiteit voor jong en oud én een tastbare herinnering voor jullie gasten.

Doordat ik als DJ doorgaans als eerste opbouw en als laatste vertrek, kunnen jullie gedurende het volledige feest optimaal genieten van de photobooth.

Vrijblijvend kennismaken

Een trouwfeest draait niet alleen om de juiste muziek, maar ook om een goed gevoel bij de persoon achter de DJ-booth.

Daarom maak ik graag vrijblijvend tijd voor een videogesprek. Zo leren we elkaar beter kennen, kunnen jullie al jullie vragen stellen en bekijken we samen of ik de juiste DJ ben voor jullie trouwfeest.

Hoe verloopt een boeking?

Om jullie de tijd te geven alles rustig te bekijken, hou ik jullie trouwdatum gedurende 14 dagen vrijblijvend vrij in mijn agenda. Tijdens deze periode neem ik geen andere reservatie aan voor dezelfde datum.

Zijn jullie overtuigd? Dan maak ik een persoonlijke klantenpagina voor jullie aan. Hier kunnen jullie alle nodige gegevens bezorgen voor het contract. Samen met het contract ontvangen jullie een voorschotfactuur van €100 om de datum definitief vast te leggen.

Via deze klantenpagina krijgen jullie ook toegang tot een uitgebreide vragenlijst die jullie op eigen tempo kunnen invullen.

Ongeveer twee weken voor jullie trouwfeest overlopen we samen alle details, van de muzikale wensen tot de praktische planning. Zo kunnen jullie op de grote dag zorgeloos genieten.

Hebben jullie tussendoor vragen of opmerkingen? Dan ben ik uiteraard steeds bereikbaar via mail of WhatsApp.

Enkele praktische zaken

- Beschikt jullie feestzaal over een professionele geluids- en lichtinstallatie die gebruikt kan worden? Laat het gerust weten. In dat geval maak ik graag een aangepaste offerte.
- Verplaatsing is inbegrepen binnen een straal van 20 km rond Deinze.
- Voor locaties buiten deze straal wordt indien van toepassing een kilometervergoeding aangerekend, die vooraf duidelijk wordt meegedeeld.
- Voor feestlocaties op meer dan 50 km van Deinze kan, in samenspraak en afhankelijk van de praktische planning, een overnachting nodig zijn.

Neem zeker ook eens een kijkje op www.djkwinten.be. Daar vinden jullie recente reviews, foto's, filmpjes en meer informatie over mijn photobooths en andere mogelijkheden.

Ik kijk er alvast naar uit om jullie te leren kennen en er samen een onvergetelijk trouwfeest van te maken! ❤️

Muzikale groetjes,

Kwinten Den Tandt`
  }
}

function hasStorage(env: CloudEnv | null | undefined): env is { STORAGE: R2Bucket } {
  return !!env?.STORAGE
}

export function defaultTemplates(): EmailTemplate[] {
  const now = new Date().toISOString()
  return Object.entries(DEFAULT_EMAIL_TEMPLATES).map(([key, t], index) => ({
    id: index + 1,
    key,
    name: t.name,
    subject: t.subject,
    body: t.body,
    created_at: now,
    updated_at: now,
  }))
}

export async function readCloudTemplates(env: CloudEnv | null | undefined): Promise<EmailTemplate[]> {
  if (!hasStorage(env)) return defaultTemplates()
  const obj = await env.STORAGE.get(TEMPLATES_KEY)
  if (!obj) {
    const templates = defaultTemplates()
    await writeCloudTemplates(env, templates)
    return templates
  }
  try {
    const body = await obj.json() as { templates?: EmailTemplate[] } | EmailTemplate[]
    const templates = Array.isArray(body) ? body : Array.isArray(body.templates) ? body.templates : []
    if (templates.length > 0) {
      // Voeg nieuwe standaardtemplates toe aan bestaande R2-opslag zonder
      // eerder aangepaste templates te overschrijven.
      let renamed = false
      const merged = templates.map(item => {
        if (item.key !== 'trouwfeest_jullie' || item.name !== 'Trouwfeest – JULLIE') return item
        renamed = true
        return { ...item, name: DEFAULT_EMAIL_TEMPLATES.trouwfeest_jullie.name }
      })
      for (const fallback of defaultTemplates()) {
        if (!merged.some(item => item.key === fallback.key)) {
          const id = Math.max(0, ...merged.map(item => Number(item.id) || 0)) + 1
          merged.push({ ...fallback, id })
        }
      }
      if (renamed || merged.length !== templates.length) await writeCloudTemplates(env, merged)
      return merged
    }
  } catch { /* fall through to defaults */ }
  const templates = defaultTemplates()
  await writeCloudTemplates(env, templates)
  return templates
}

export async function writeCloudTemplates(env: CloudEnv | null | undefined, templates: EmailTemplate[]): Promise<void> {
  if (!hasStorage(env)) throw new Error('Cloud storage niet geconfigureerd')
  const body = JSON.stringify({ updated_at: new Date().toISOString(), count: templates.length, templates }, null, 2)
  await env.STORAGE.put(TEMPLATES_KEY, body, { httpMetadata: { contentType: 'application/json; charset=utf-8' } })
}

export async function upsertCloudTemplate(env: CloudEnv, key: string, patch: { name?: string; category?: string; subject: string; body: string }): Promise<EmailTemplate> {
  const templates = await readCloudTemplates(env)
  const now = new Date().toISOString()
  const index = templates.findIndex(t => t.key === key)
  if (index >= 0) {
    templates[index] = {
      ...templates[index],
      name: patch.name || templates[index].name,
      category: patch.category ?? templates[index].category,
      subject: patch.subject,
      body: patch.body,
      updated_at: now,
    }
    await writeCloudTemplates(env, templates)
    return templates[index]
  }
  const template: EmailTemplate = {
    id: Math.max(0, ...templates.map(t => Number(t.id) || 0)) + 1,
    key,
    name: patch.name || key,
    category: patch.category,
    subject: patch.subject,
    body: patch.body,
    created_at: now,
    updated_at: now,
  }
  templates.push(template)
  await writeCloudTemplates(env, templates)
  return template
}

export function extractTemplatesFromBackupBody(body: unknown): unknown[] | null {
  if (!body || typeof body !== 'object') return null
  const obj = body as Record<string, unknown>
  for (const key of ['email_templates', 'templates', 'emailTemplates']) {
    if (Array.isArray(obj[key])) return obj[key] as unknown[]
  }
  for (const key of ['data', 'backup', 'export', 'payload']) {
    const nested = obj[key]
    if (nested && typeof nested === 'object') {
      const nestedObj = nested as Record<string, unknown>
      for (const nestedKey of ['email_templates', 'templates', 'emailTemplates']) {
        if (Array.isArray(nestedObj[nestedKey])) return nestedObj[nestedKey] as unknown[]
      }
    }
  }
  return null
}

export async function importCloudTemplates(env: CloudEnv, rawTemplates: unknown[] | null | undefined): Promise<{ imported: number; skipped: number; total: number; errors: string[] }> {
  if (!rawTemplates?.length) return { imported: 0, skipped: 0, total: 0, errors: [] }
  const existing = await readCloudTemplates(env)
  const now = new Date().toISOString()
  let imported = 0
  let skipped = 0
  const errors: string[] = []

  for (const raw of rawTemplates) {
    if (!raw || typeof raw !== 'object') { skipped++; continue }
    const t = raw as Partial<EmailTemplate>
    if (!t.key || !t.subject || !t.body) { skipped++; continue }
    try {
      const index = existing.findIndex(item => item.key === t.key)
      const next: EmailTemplate = {
        id: Number(t.id) || (index >= 0 ? existing[index].id : Math.max(0, ...existing.map(item => Number(item.id) || 0)) + 1),
        key: String(t.key),
        name: String(t.name || t.key),
        category: t.category,
        subject: String(t.subject),
        body: String(t.body),
        created_at: t.created_at || now,
        updated_at: now,
      }
      if (index >= 0) existing[index] = { ...existing[index], ...next }
      else existing.push(next)
      imported++
    } catch (e) {
      skipped++
      errors.push(`Template ${String(t.key || '?')}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  await writeCloudTemplates(env, existing)
  return { imported, skipped, total: rawTemplates.length, errors: errors.slice(0, 10) }
}
