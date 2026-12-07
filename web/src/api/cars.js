import { api } from './client.js'

export function listMarkas() {
  return api.get('/cars/markas')
}

export function createMarka(formData) {
  return api.upload('/cars/markas', formData)
}

export function updateMarka(id, formData) {
  return api.putForm(`/cars/markas/${id}`, formData)
}

export function deleteMarka(id) {
  return api.delete(`/cars/markas/${id}`)
}

export function createCarModel(payload) {
  return api.post('/cars/models', payload)
}

export function updateCarModel(id, payload) {
  return api.put(`/cars/models/${id}`, payload)
}

export function deleteCarModel(id) {
  return api.delete(`/cars/models/${id}`)
}
