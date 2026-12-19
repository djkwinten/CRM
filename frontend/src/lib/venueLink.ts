import { getVenue, suggestVenues } from './api'
import { BookingLocation, matchVenue } from '../../../shared/venueMatching'

export async function resolveKnownVenue(location: BookingLocation) {
  if (!location.locatie_naam?.trim()) return null
  const suggestions = await suggestVenues(location.locatie_naam.trim())
  const match = matchVenue(location, suggestions)
  if (!match) return null
  const detail = await getVenue(match.id)
  return detail && matchVenue(location, [detail]) ? detail : null
}
