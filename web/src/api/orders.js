import { api } from './client.js'

const API_BASE = import.meta.env.VITE_API_BASE ?? ''

export function listOrders(params) {
  return api.get('/orders', params)
}

// Operator-initiated order creation (call-center flow) — genuinely new
// admin-only endpoint, so unlike updateOrderStatus below it goes through the
// normal admin-authenticated client.
export function createOrder(payload) {
  return api.post('/orders', payload)
}

export function getOrderPrice(cityId, distanceKm) {
  return fetch(`${API_BASE}/api/orders/price?cityId=${cityId}&distanceKm=${distanceKm}`)
    .then(res => res.json())
}

// Reverse-geocodes a picked map point to a human-readable address label.
// Public endpoint (server/routes/mapRouter.js), not under /api/admin.
export async function reverseGeocode(lat, lng) {
  const res = await fetch(`${API_BASE}/api/map/location/name?lat=${lat}&lng=${lng}`)
  const data = await res.json().catch(() => ({}))
  return data.found ? data : null
}

export function getOrder(id) {
  return api.get(`/orders/${id}`)
}

export function listMessages(orderId) {
  return api.get(`/orders/${orderId}/messages`)
}

export function sendMessage(orderId, body) {
  return api.post(`/orders/${orderId}/messages`, { body })
}

// Reuses the existing (mobile-facing) PATCH /api/orders/:id/status endpoint —
// the admin module doesn't duplicate order-mutation logic.
export async function updateOrderStatus(id, status, extra = {}) {
  const res = await fetch(`${API_BASE}/api/orders/${id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status, ...extra }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.status === false) {
    throw new Error(data.message || `Request failed (${res.status})`)
  }
  return data
}

// Assigning a driver from the admin panel is just accepting the order on
// their behalf — same endpoint the driver app uses when it accepts a ride.
export function assignDriver(id, taxiId) {
  return updateOrderStatus(id, 'accepted', { taxiId })
}

// Admin declines a still-unassigned order (before any driver has accepted it).
export function rejectOrder(id) {
  return updateOrderStatus(id, 'rejected')
}
