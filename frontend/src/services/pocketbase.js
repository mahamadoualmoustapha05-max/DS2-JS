import PocketBase from 'pocketbase'

export const pb = new PocketBase(
  import.meta.env.VITE_POCKETBASE_URL || 'http://127.0.0.1:8090',
)

export async function login(email, password) {
  return pb.collection('users').authWithPassword(email, password)
}

export function logout() {
  pb.authStore.clear()
}

export function getCurrentUser() {
  return pb.authStore.record
}

export function isAuthenticated() {
  return pb.authStore.isValid
}

export async function importUsers(rows, deactivateMissing) {
  return pb.send('/api/presenceqr/users/import', {
    method: 'POST',
    body: {
      rows,
      deactivateMissing,
    },
  })
}

export async function resetUserPassword(userId) {
  return pb.send(`/api/presenceqr/users/${encodeURIComponent(userId)}/reset-password`, {
    method: 'POST',
  })
}

export async function getAdminUsers() {
  return pb.send('/api/presenceqr/users')
}

export async function createSession(data) {
  return pb.send('/api/presenceqr/seances', { method: 'POST', body: data })
}

export async function openSession(sessionId) {
  return pb.send(`/api/presenceqr/seances/${encodeURIComponent(sessionId)}/open`, {
    method: 'POST',
  })
}

export async function renewSessionQr(sessionId) {
  return pb.send(`/api/presenceqr/seances/${encodeURIComponent(sessionId)}/qr`, {
    method: 'POST',
  })
}

export async function closeSession(sessionId) {
  return pb.send(`/api/presenceqr/seances/${encodeURIComponent(sessionId)}/close`, {
    method: 'POST',
  })
}

export async function checkInWithQr(sessionId, token) {
  return pb.send('/api/presenceqr/attendance/check-in', {
    method: 'POST',
    body: { seance: sessionId, token },
  })
}

export async function checkInWithCode(code) {
  return pb.send('/api/presenceqr/attendance/check-in', {
    method: 'POST',
    body: { code },
  })
}
