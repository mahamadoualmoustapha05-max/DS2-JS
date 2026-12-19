<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import QRCode from 'qrcode'
import { getCurrentUser, pb } from '../services/pocketbase'
import {
  closeSession as closeTeacherSession,
  createSession,
  openSession,
  renewSessionQr,
} from '../services/pocketbase'

const user = getCurrentUser()
const modules = ref([])
const groups = ref([])
const sessions = ref([])
const error = ref('')
const notice = ref('')
const saving = ref(false)
const activeSession = ref(null)
const qrImage = ref('')
const qrExpiresAt = ref('')
const form = ref({
  module: '',
  groupe: '',
  date: localDate(),
  heure_debut: localDateTime(0),
  heure_fin: localDateTime(90),
  delai_grace: 10,
  seuil_retard: 15,
})
let refreshTimer

const availableModules = computed(() => modules.value.filter((module) => {
  const assignedTeachers = Array.isArray(module.enseignants)
    ? module.enseignants
    : module.enseignants
      ? [module.enseignants]
      : []
  return assignedTeachers.includes(user?.id)
}))

function localDate(offsetDays = 0) {
  const date = new Date()
  date.setDate(date.getDate() + offsetDays)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function localDateTime(offsetMinutes) {
  const date = new Date(Date.now() + offsetMinutes * 60 * 1000)
  date.setSeconds(0, 0)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

function toIso(localValue) {
  return new Date(localValue).toISOString()
}

function formatDate(value) {
  if (!value) return ''
  return new Date(value).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
}

function displayError(err, fallback) {
  error.value = err?.response?.message || err?.message || fallback
}

async function loadData() {
  error.value = ''
  try {
    const [moduleRecords, groupRecords, sessionRecords] = await Promise.all([
      pb.collection('modules').getFullList({ sort: 'nom' }),
      pb.collection('groupes').getFullList({ sort: 'nom' }),
      pb.collection('seances').getFullList({
        filter: `enseignant = "${user.id}"`,
        sort: '-date',
        expand: 'module,groupe',
      }),
    ])
    modules.value = moduleRecords
    groups.value = groupRecords
    sessions.value = sessionRecords
    if (!form.value.module && availableModules.value.length) {
      form.value.module = availableModules.value[0].id
    }
    if (!form.value.groupe && groupRecords.length) {
      form.value.groupe = groupRecords[0].id
    }
  } catch (err) {
    displayError(err, 'Impossible de charger les séances et le référentiel.')
  }
}

async function submitSession() {
  error.value = ''
  notice.value = ''
  if (!form.value.module || !form.value.groupe) {
    error.value = 'Choisissez un module et un groupe.'
    return
  }
  if (new Date(form.value.heure_fin) <= new Date(form.value.heure_debut)) {
    error.value = 'L’heure de fin doit être après l’heure de début.'
    return
  }

  saving.value = true
  try {
    const session = await createSession({
      module: form.value.module,
      groupe: form.value.groupe,
      date: new Date(`${form.value.date}T00:00:00`).toISOString(),
      heure_debut: toIso(form.value.heure_debut),
      heure_fin: toIso(form.value.heure_fin),
      delai_grace: Number(form.value.delai_grace),
      seuil_retard: Number(form.value.seuil_retard),
    })
    notice.value = `Séance créée avec le code de secours ${session.code_court}.`
    await loadData()
  } catch (err) {
    displayError(err, 'Impossible de créer la séance.')
  } finally {
    saving.value = false
  }
}

async function showQr(session, shouldOpen = false) {
  error.value = ''
  saving.value = true
  try {
    const qr = shouldOpen
      ? await openSession(session.id)
      : await renewSessionQr(session.id)
    activeSession.value = { ...session, statut: qr.statut, code_court: qr.code_court }
    await renderQr(qr)
    notice.value = shouldOpen ? 'Séance ouverte.' : 'QR code renouvelé.'
    scheduleRenewal(qr.ttlSeconds)
    await loadData()
  } catch (err) {
    displayError(err, 'Impossible d’ouvrir la séance ou de renouveler son QR code.')
  } finally {
    saving.value = false
  }
}

async function renderQr(qr) {
  const url = new URL('/pointage', window.location.origin)
  url.searchParams.set('seance', qr.id)
  url.searchParams.set('token', qr.token)
  qrImage.value = await QRCode.toDataURL(url.toString(), {
    errorCorrectionLevel: 'H',
    margin: 2,
    width: 420,
  })
  qrExpiresAt.value = qr.expiresAt
}

function scheduleRenewal(ttlSeconds) {
  clearTimeout(refreshTimer)
  refreshTimer = setTimeout(async () => {
    if (!activeSession.value) return
    try {
      const qr = await renewSessionQr(activeSession.value.id)
      await renderQr(qr)
      scheduleRenewal(qr.ttlSeconds)
    } catch (err) {
      displayError(err, 'Le QR code n’a pas pu être renouvelé.')
      qrImage.value = ''
    }
  }, Math.max(5, ttlSeconds - 5) * 1000)
}

async function closeSession(session) {
  error.value = ''
  saving.value = true
  try {
    await closeTeacherSession(session.id)
    if (activeSession.value?.id === session.id) {
      activeSession.value = null
      qrImage.value = ''
      qrExpiresAt.value = ''
      clearTimeout(refreshTimer)
    }
    notice.value = 'Séance clôturée : aucun nouveau pointage ne pourra être accepté.'
    await loadData()
  } catch (err) {
    displayError(err, 'Impossible de clôturer la séance.')
  } finally {
    saving.value = false
  }
}

onMounted(loadData)
onUnmounted(() => clearTimeout(refreshTimer))
</script>

<template>
  <section class="page teacher-page">
    <h1>Espace enseignant</h1>
    <p>Bienvenue, {{ user?.name }}.</p>

    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="notice" class="success" role="status">{{ notice }}</p>

    <section class="teacher-section">
      <h2>Créer une séance</h2>
      <p v-if="availableModules.length === 0" class="muted">
        Aucun module ne vous est rattaché. Contactez l’administration pour configurer le référentiel.
      </p>
      <form v-else class="session-form" @submit.prevent="submitSession">
        <label>
          Module
          <select v-model="form.module" required>
            <option v-for="module in availableModules" :key="module.id" :value="module.id">
              {{ module.code }} — {{ module.nom }}
            </option>
          </select>
        </label>
        <label>
          Groupe
          <select v-model="form.groupe" required>
            <option v-for="group in groups" :key="group.id" :value="group.id">{{ group.nom }}</option>
          </select>
        </label>
        <label>Date<input v-model="form.date" type="date" required /></label>
        <label>Début<input v-model="form.heure_debut" type="datetime-local" required /></label>
        <label>Fin<input v-model="form.heure_fin" type="datetime-local" required /></label>
        <label>Délai de grâce (min)<input v-model.number="form.delai_grace" type="number" min="0" max="120" required /></label>
        <label>Seuil de retard (min)<input v-model.number="form.seuil_retard" type="number" min="0" max="360" required /></label>
        <button type="submit" :disabled="saving">Créer la séance</button>
      </form>
    </section>

    <section v-if="activeSession && qrImage" class="live-session" aria-live="polite">
      <div>
        <p class="eyebrow">Séance ouverte</p>
        <h2>{{ activeSession.expand?.module?.nom || 'Présence par QR code' }}</h2>
        <p>{{ activeSession.expand?.groupe?.nom || activeSession.groupeNom }}</p>
      </div>
      <img class="qr-code" :src="qrImage" alt="QR code de pointage de la séance" />
      <p class="short-code-label">Code de secours à saisir manuellement</p>
      <p class="short-code">{{ activeSession.code_court }}</p>
      <p class="muted">Le QR code change toutes les 25 secondes. Jeton actuel valide jusqu’à {{ formatDate(qrExpiresAt) }}.</p>
      <button type="button" class="danger" :disabled="saving" @click="closeSession(activeSession)">Clôturer la séance</button>
    </section>

    <section class="teacher-section">
      <h2>Mes séances</h2>
      <p v-if="sessions.length === 0" class="muted">Aucune séance créée.</p>
      <ul class="session-list">
        <li v-for="session in sessions" :key="session.id">
          <div>
            <strong>{{ session.expand?.module?.code }} — {{ session.expand?.module?.nom }}</strong>
            <span>{{ session.expand?.groupe?.nom }} · {{ formatDate(session.heure_debut) }} – {{ formatDate(session.heure_fin) }}</span>
            <span class="status" :class="`status-${session.statut}`">{{ session.statut }}</span>
          </div>
          <div class="actions">
            <button
              v-if="session.statut !== 'cloturee'"
              type="button"
              :disabled="saving"
              @click="showQr(session, session.statut !== 'ouverte')"
            >
              {{ session.statut === 'ouverte' ? 'Afficher / renouveler le QR' : 'Ouvrir la séance' }}
            </button>
            <button
              v-if="session.statut === 'ouverte'"
              type="button"
              class="danger"
              :disabled="saving"
              @click="closeSession(session)"
            >
              Clôturer
            </button>
          </div>
        </li>
      </ul>
    </section>
  </section>
</template>

<style scoped>
.teacher-page { max-width: 1000px; }
.teacher-section { padding: 1rem 0; border-top: 1px solid #dbe4ee; }
.session-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 0.9rem; }
.session-form label { display: grid; gap: 0.35rem; }
.session-form input, .session-form select { min-width: 0; padding: 0.65rem; border: 1px solid #bdcbd9; border-radius: 4px; background: white; }
.session-form button, .actions button, .live-session button { border: 0; border-radius: 4px; padding: 0.7rem 0.9rem; color: white; background: #1675bd; cursor: pointer; }
.danger { background: #b42318 !important; }
.session-list { list-style: none; padding: 0; }
.session-list li { display: flex; justify-content: space-between; align-items: center; gap: 1rem; padding: 0.8rem 0; border-bottom: 1px solid #edf1f5; }
.session-list li > div:first-child { display: grid; gap: 0.3rem; }
.session-list span { color: #64748b; font-size: 0.9rem; }
.actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
.status { width: fit-content; padding: 0.15rem 0.45rem; border-radius: 99px; background: #e8eef5; }
.status-ouverte { color: #157347 !important; background: #e6f4ec; }
.status-cloturee { color: #b42318 !important; background: #fce8e6; }
.live-session { display: grid; justify-items: center; margin: 1.5rem 0; padding: 1.5rem; text-align: center; background: #fff; border: 2px solid #1675bd; border-radius: 10px; }
.live-session h2, .live-session p { margin: 0.35rem 0; }
.qr-code { width: min(420px, 100%); height: auto; margin: 1rem 0; }
.eyebrow, .short-code-label { color: #64748b; text-transform: uppercase; letter-spacing: 0.08em; font-size: 0.8rem; }
.short-code { font-size: clamp(2.5rem, 12vw, 4rem); font-weight: 800; letter-spacing: 0.2em; }
.muted { color: #64748b; }
.error { color: #b42318; }
.success { color: #157347; }
@media (max-width: 680px) {
  .session-list li { align-items: stretch; flex-direction: column; }
  .actions { flex-direction: column; }
}
</style>
