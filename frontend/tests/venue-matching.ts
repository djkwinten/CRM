import assert from 'node:assert/strict'
import { matchVenue, venueQuestionnaireDefaults, venueEnrichment, rankVenueSuggestions } from '../../shared/venueMatching'
const venue = { id: 1, naam: 'De Linde', adres: 'Kerkstraat 1, Deinze', contact_naam: 'Zaalbeheer', contact_email: 'zaal@example.invalid', geluidsbeperking_db: 95, gelijkvloers: 0, parkeren_info: 'Aan de achterkant', notities: 'Privénotitie', speakers_aanwezig: 1 }
assert.equal(matchVenue({ locatie_naam: ' de LINDE ', locatie_adres: 'Kerkstraat 1 Deinze' }, [venue]), venue)
assert.equal(matchVenue({ locatie_naam: 'De Linde', locatie_adres: 'Andere straat' }, [venue]), undefined)
assert.equal(matchVenue({ locatie_naam: 'De Linde' }, [venue, { ...venue, id: 2 }]), undefined)
assert.equal(matchVenue({ locatie_naam: 'De Linde', locatie_adres: venue.adres }, [venue, { ...venue, id: 2, adres: 'Andere straat' }]), venue)
assert.deepEqual(venueQuestionnaireDefaults({ locatie_adres: 'Eigen adres', gelijkvloers: 1, zaal_contact: 'Eigen contact' }, venue), { geluidsbeperking_info: 'Geluidslimiet: 95 dB', parkeren_info: 'Aan de achterkant' })
assert.equal(venueQuestionnaireDefaults({}, venue).gelijkvloers, 0)
assert.equal(venueQuestionnaireDefaults({}, venue).notities, undefined)
assert.equal(venueQuestionnaireDefaults({}, venue).speakers_aanwezig, undefined)
assert.deepEqual(venueEnrichment(venue, { locatie_adres: 'Overschrijven', zaal_contact: 'Andere', parkeren_info: 'Andere', wifi_code: 'gast', geluidsbeperking_info: '100 dB', speakers_aanwezig: 0 }), { wifi_code: 'gast' })
assert.deepEqual(venueEnrichment({}, { zaal_contact: 'Zaalbeheer', geluidsbeperking_info: 'max. 95 dB', parkeren_info: 'achteraan', opmerkingen: 'Privé' }), { parkeren_info: 'achteraan', contact_naam: 'Zaalbeheer', geluidsbeperking_db: 95, geluidsbeperking: 1 })
console.log('Venue matching, prefill and non-destructive enrichment: OK')

const catalog = [{ id: 1, naam: 'Feestzaal De Linde', adres: 'Deinze' }, { id: 2, naam: 'Kasteel Te Lake', adres: 'Zulte' }, { id: 3, naam: 'De Sterre', adres: 'Deinze' }]
assert.equal(rankVenueSuggestions('De Lindde', catalog)[0]?.id, 1)
assert.equal(rankVenueSuggestions('Linde', catalog)[0]?.id, 1)
assert.equal(rankVenueSuggestions('Zaal De Linde feestlocatie', catalog)[0]?.id, 1)
assert.equal(rankVenueSuggestions('Kastel te Lake', catalog)[0]?.id, 2)
assert.equal(rankVenueSuggestions('Brugge', catalog).length, 0)
assert.equal(matchVenue({ locatie_naam: 'De Lindde' }, catalog), undefined)
console.log('Fuzzy venue suggestions: OK')
