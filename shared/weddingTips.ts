// Curated, editable starter collection. Photo files are bundled locally, not hotlinked.
const rows = [
  [
    "Hou je microfoon dichtbij",
    "Hou de microfoon vlak bij je mond en niet op borsthoogte. Zo kan iedereen verstaan wat je vertelt en vermijden we onnodige geluidsproblemen.",
    8063149
  ],
  [
    "Kort maar krachtig",
    "Een persoonlijke speech van 3 à 5 minuten blijft vaak beter hangen dan een verhaal van twintig minuten. Een vleugje humor doet altijd wonderen!",
    31243106
  ],
  [
    "Spreek de speeches vooraf af",
    "Laat de zaal, catering en DJ weten wie er een speech geeft. Zo kunnen we het ideale moment kiezen en vermijden we dat het eten koud wordt.",
    27743361
  ],
  [
    "Jullie zijn de sfeermakers!",
    "Als jullie op de dansvloer staan, volgen de gasten vaak vanzelf. Een volle dansvloer begint bij het bruidspaar!",
    13434438
  ],
  [
    "Hou de flow erin",
    "Vermijd lange pauzes, spelletjes of andere activiteiten zodra het dansfeest goed op gang is. Een dansvloer vullen is makkelijker dan hem telkens opnieuw vullen.",
    29569636
  ],
  [
    "Dansschoenen aan!",
    "Voorzie een tweede paar comfortabele schoenen. Laat pijnlijke voeten jullie niet tegenhouden om tot in de vroege uurtjes te dansen.",
    27912971
  ],
  [
    "Vertrouw op jullie DJ",
    "Je hoeft niet voor iedere gast een nummer te voorzien. Geef jullie muzikale voorkeuren door en laat de DJ inspelen op de sfeer en het publiek.",
    13121406
  ],
  [
    "The Irish Goodbye",
    "Een uitgebreide afscheidsronde kan een kettingreactie veroorzaken waarbij andere gasten ook naar huis vertrekken. Een discreet afscheid houdt de feestsfeer erin.",
    14872710
  ],
  [
    "Groter is niet altijd beter!",
    "Maak de dansvloer niet onnodig groot. Op een compacte dansvloer voelen gasten zich minder bekeken en durven ze sneller te dansen. Een goed gevulde dansvloer zorgt voor sfeer en gezelligheid. Voorzie wel voldoende ruimte om comfortabel en veilig te dansen.",
    13434450
  ],
  [
    "Een photobooth? Absoluut!",
    "Een photobooth is een echte meerwaarde op jullie trouwfeest en zorgt voor blijvende herinneringen voor jullie én jullie gasten. Plaats hem niet in een vergeten hoek of aparte ruimte, maar liefst zo dicht mogelijk bij de dansvloer. Uiteraard op een veilige plek, zonder de doorgang te hinderen. Zo blijft iedereen betrokken bij het feest!",
    13788485
  ],
  [
    "Groepsfoto's vóór het dansfeest",
    "Plan grote groepsfoto's tijdens de receptie of vóór de openingsdans. Zo hoeven we een goed draaiend dansfeest niet stil te leggen.",
    20874809
  ],
  [
    "Lights down, party up!",
    "Gedimde zaalverlichting zorgt voor meer sfeer. Gasten voelen zich minder bekeken en stappen vaak gemakkelijker de dansvloer op.",
    18519014
  ],
  [
    "Leg spontane momenten vast",
    "Vraag een paar vrienden om af en toe leuke foto's en filmpjes te maken. De spontane momenten zijn achteraf vaak de mooiste herinneringen.",
    18741315
  ],
  [
    "Maak tijd voor jullie gasten",
    "Probeer tijdens de receptie en het diner iedereen even te spreken. Zo hebben jullie tijdens het dansfeest alle tijd om zelf te feesten.",
    13434451
  ],
  [
    "Een slimme tafelindeling",
    "Zet mensen die elkaar kennen of goed kunnen opschieten bij elkaar. Een gezellige sfeer aan tafel is een mooie aanloop naar een geslaagd dansfeest.",
    37302293
  ],
  [
    "Plan wat ademruimte",
    "Jullie trouwdag vliegt voorbij. Plan niet elke minuut vol en neem af en toe bewust een momentje voor jullie twee.",
    30655508
  ],
  [
    "Geef jullie muzikale voorkeuren door",
    "Welke nummers mogen absoluut niet ontbreken? Welke muziek horen jullie liever niet? Hoe beter de DJ jullie kent, hoe persoonlijker het feest wordt.",
    16580465
  ],
  [
    "De perfecte openingsdans bestaat niet",
    "Kies een nummer dat iets voor jullie betekent. Een spontane, liefdevolle dans is minstens even mooi als een perfect ingestudeerde choreografie.",
    29002709
  ],
  [
    "Van openingsdans naar dansfeest",
    "Spreek met jullie DJ af hoe en wanneer de gasten mogen aansluiten bij de openingsdans. Zo maken we samen een vlotte overgang naar het dansfeest.",
    8063137
  ],
  [
    "Een lekkere late-night snack",
    "Een frietje, pizza of broodje na enkele uren dansen? Altijd een goed idee! Stem het moment wel af met de catering en DJ, zodat het dansfeest niet onnodig onderbroken wordt.",
    5407377
  ],
  [
    "Verrassingen? Graag, maar overleg vooraf!",
    "Vraag vrienden en familie om verrassingen zoals filmpjes, speeches, spelletjes en optredens vooraf af te stemmen met de zaal, catering en DJ. Zo kunnen we de timing bespreken, het juiste technische materiaal (microfoon, geluidsversterking, laptop of beamer) voorzien en alles vooraf testen.\n\nEen verrassing mag een verrassing zijn voor het bruidspaar, maar liefst niet voor de DJ!",
    "surprise-projector"
  ],
  [
    "Kies een vertrouwenspersoon",
    "Duid een getuige, vriend of familielid aan die praktische vragen en eventuele problemen opvangt. Jullie zijn die dag het bruidspaar, niet de organisatoren.",
    28861516
  ],
  [
    "Blijf zoveel mogelijk samen",
    "Voor je het weet, zijn jullie de hele avond afzonderlijk met gasten aan het praten. Zoek elkaar regelmatig op en beleef jullie feest samen.",
    13434455
  ],
  [
    "Eindig met een knaller",
    "Denk vooraf na over jullie laatste nummer. Nog één keer samen zingen, dansen of knuffelen met jullie beste vrienden en familie. Een prachtige afsluiter van een onvergetelijke dag.",
    30146380
  ],
  [
    "Geniet en laat de controle los",
    "Jullie hebben maandenlang alles voorbereid. Vertrouw op de mensen die jullie gekozen hebben om deze dag te verzorgen. Het hoeft niet allemaal perfect te verlopen om perfect te zijn.",
    5123325
  ],
  [
    "Iedereen vlot aan tafel!",
    "Voorzie een duidelijk tafelplan met tafelnummers of leuke tafelnamen, bijvoorbeeld jullie favoriete artiesten, vakantiebestemmingen of liedjes. Plaats het tafelplan op een goed zichtbare plek en zorg ook voor een duidelijke aanduiding op de tafels zelf. Zo vinden jullie gasten zelfstandig hun tafel en hoeft het zaalpersoneel niet iedereen één voor één af te roepen. Dat bespaart heel wat kostbare tijd en zorgt voor een vlotte start van het diner.",
    8854154
  ]
] as const
const stableId = (n: number) => '7ed00000-0000-4000-8000-' + String(n).padStart(12, '0')
const images = new Map(rows.map((row, i) => [stableId(1000+i+1), '/wedding-tips/'+row[2]+'.jpg']))
export const starterImagePath = (id: string): string | undefined => images.get(id)
export const surpriseMessage = "Lieve vrienden en familie ❤️\n\nPlannen jullie een leuke verrassing voor ons trouwfeest? Een speech, filmpje, spelletje of optreden? Superleuk!\n\nOm alles vlot te laten verlopen, vragen we jullie om dit ruim op voorhand af te stemmen met onze feestzaal, catering en DJ.\n\nZo kunnen zij rekening houden met de timing, het nodige technische materiaal voorzien en alles vooraf testen.\n\nNeem hiervoor contact op met onze vertrouwenspersoon:\n\n👤 Naam: …\n📞 Telefoonnummer: …\n\nEn verklap ons vooral niets! 🤫\n\nAlvast bedankt om er samen met ons een onvergetelijk feest van te maken!"
// Presentation order follows preparation, reception, dinner, opening dance, party and finale.
const chronologicalIds = [
  22,21,3,17,15,9,10,6,16,
  23,14,13,11,
  26,1,2,
  18,19,12,
  4,7,5,20,8,24,25,
].map(stableId)
const chronologicalRank = new Map(chronologicalIds.map((id,i)=>[id,i]))
export const seatingTipId = stableId(26)
export const WEDDING_STARTER_VERSION = 2
// Reorder only known tips; custom tips keep their existing slots, content and visibility.
export function orderWeddingStarterTips<T extends {id:string}>(tips: T[]): T[] {
  const known=tips.filter(t=>chronologicalRank.has(t.id)).sort((a,b)=>chronologicalRank.get(a.id)!-chronologicalRank.get(b.id)!)
  let i=0
  return tips.map(t=>chronologicalRank.has(t.id)?known[i++]:t)
}
export function weddingStarterTips() {
  // Keep the original stable IDs and image mappings for already saved tips.
  const tips = rows.map(([title, body], i) => ({
    id: stableId(i+1), title, body, image: stableId(1000+i+1), eventType: 'Trouw', formula: '', published: true,
    ...(i===20 ? {shareMessage:surpriseMessage} : {}),
  }))
  return orderWeddingStarterTips(tips)
}
