export const templateCategories = ['Aanvragen', 'Bevestiging & contract', 'Voorbereiding', 'Na het feest', 'Overige'] as const
export const defaultCategories: Record<string, string> = {
  dansfeest_je: 'Aanvragen', dansfeest_jullie: 'Aanvragen', trouwfeest_jullie: 'Aanvragen',
  aanvraag_followup: 'Aanvragen', afwijzing: 'Aanvragen', voorschot_reminder: 'Bevestiging & contract',
  vragenlijst_reminder: 'Voorbereiding', feest_nadert: 'Voorbereiding', review_request: 'Na het feest',
}
export function templateCategory(key: string, category?: string): string {
  return templateCategories.find(item => item === category) || defaultCategories[key] || 'Overige'
}
export const templateVariables = {
  naam: 'Naam / namen', namen: 'Naam / namen', voornaam: 'Voornaam', feest_datum: 'Feestdatum met weekdag',
  feestdatum: 'Feestdatum', weekdag: 'Weekdag', type_feest: 'Soort feest', locatie: 'Zaal / locatie',
  formule: 'Gekozen formule', totaalprijs: 'Totaalprijs', voorschot: 'Voorschot', restbedrag: 'Openstaand bedrag',
  klantenpagina_link: 'Klantenpagina', vragenlijst_link: 'Vragenlijst', review_link: 'Reviewlink',
  afspraakdatum: 'Afspraakdatum en uur', dagen_tot_feest: 'Dagen tot feest', afgewezen_reden: 'Reden afwijzing',
} as const
