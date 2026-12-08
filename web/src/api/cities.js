import { api } from './client.js'

export function listCities() {
  return api.get('/cities')
}

export function createCity(payload) {
  return api.post('/cities', payload)
}

export function updateCity(id, payload) {
  return api.put(`/cities/${id}`, payload)
}

export function deleteCity(id) {
  return api.delete(`/cities/${id}`)
}
