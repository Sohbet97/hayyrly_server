import { api } from './client.js'

export function listPricing() {
  return api.get('/pricing')
}

export function updatePricing(cityId, payload) {
  return api.put(`/pricing/${cityId}`, payload)
}

// Per-km rates for courier / cargo / intercity (server: pricing_rates, migration 017).
// ride/city stays in updatePricing above.
export function listPricingRates(cityId) {
  return api.get('/pricing/rates', { cityId })
}

// Upsert by (city_id, order_type, service_scope, vehicle_category).
export function savePricingRate(payload) {
  return api.put('/pricing/rates', payload)
}

export function deletePricingRate(id) {
  return api.delete(`/pricing/rates/${id}`)
}
