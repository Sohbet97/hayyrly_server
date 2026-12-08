import { api, getToken, setToken } from './client.js'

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

// PATCH /api/orders/:id/status — outside /api/admin, but admin-only: the server
// requires the panel's admin token (mobile apps change status over the socket).
export async function updateOrderStatus(id, status, extra = {}) {
  const token = getToken()
  const res = await fetch(`${API_BASE}/api/orders/${id}/status`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ status, ...extra }),
  })
  if (res.status === 401) {
    setToken(null)
    window.dispatchEvent(new Event('hayyrly:unauthorized'))
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.status === false) {
    throw new Error(data.message || `Request failed (${res.status})`)
  }
  return data
}

// Assigning a driver from the admin panel is accepting the order on their behalf
// (same guarded accept as the driver app's order:accept).
export function assignDriver(id, taxiId) {
  return updateOrderStatus(id, 'accepted', { taxiId })
}

// Admin declines a still-unassigned order (before any driver has accepted it).
export function rejectOrder(id) {
  return updateOrderStatus(id, 'rejected')
}
