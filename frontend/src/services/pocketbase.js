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
