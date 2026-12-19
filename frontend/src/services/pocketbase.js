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

export async function getSessionAttendance(sessionId) {
  return pb.send(`/api/presenceqr/seances/${encodeURIComponent(sessionId)}/attendance`)
}

export async function updateManualPresence(sessionId, studentId, action) {
  return pb.send(`/api/presenceqr/seances/${encodeURIComponent(sessionId)}/presences/manual`, {
    method: 'POST',
    body: { etudiant: studentId, action },
  })
}

export async function getModuleSummary(moduleId) {
  return pb.send(`/api/presenceqr/modules/${encodeURIComponent(moduleId)}/summary`)
}

export async function getSessionWatchlist(sessionId) {
  return pb.send(`/api/presenceqr/seances/${encodeURIComponent(sessionId)}/watchlist`)
}

export async function getEligibleJustifications() {
  return pb.send('/api/presenceqr/justifications/eligible')
}

export async function getMyJustifications() {
  return pb.send('/api/presenceqr/student/justifications')
}

export async function submitJustification(seance, motif) {
  return pb.send('/api/presenceqr/justifications', {
    method: 'POST',
    body: { seance, motif },
  })
}

export async function getPendingJustifications() {
  return pb.send('/api/presenceqr/teacher/justifications')
}

export async function decideJustification(id, statut, commentaire) {
  return pb.send(`/api/presenceqr/justifications/${encodeURIComponent(id)}/decision`, {
    method: 'POST',
    body: { statut, commentaire },
  })
}
