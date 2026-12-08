import { api } from './client.js'

export function listServices() {
  return api.get('/services')
}

export function createService(payload) {
  return api.post('/services', payload)
}

export function updateService(id, payload) {
  return api.put(`/services/${id}`, payload)
}

export function removeService(id) {
  return api.delete(`/services/${id}`)
}
