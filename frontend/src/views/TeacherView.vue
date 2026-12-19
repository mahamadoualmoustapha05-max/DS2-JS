<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import QRCode from 'qrcode'
import { getCurrentUser, pb } from '../services/pocketbase'
import {
  closeSession as closeTeacherSession,
  createSession,
  decideJustification,
  getModuleSummary,
  getPendingJustifications,
  getSessionAttendance,
  getSessionWatchlist,
  openSession,
  renewSessionQr,
  updateManualPresence,
} from '../services/pocketbase'
import {
  exportModuleSummaryPdf,
  exportSessionAttendancePdf,
} from '../services/reports'
import {
  explainRiskFactors,
  getThresholdSummary,
  predictAbsenceProbability,
} from '../services/attendance-risk'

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
const attendance = ref(null)
const attendanceSessionId = ref('')
const attendanceLoading = ref(false)
const pendingJustifications = ref([])
const justificationComments = ref({})
const selectedModuleId = ref('')
const moduleSummary = ref(null)
const watchlistSession = ref(null)
const watchlistStudents = ref([])
const watchlistLoading = ref(false)
const watchlistUnavailable = ref(false)
const watchlistModel = ref(null)
const alertThreshold = ref(0.6)
const chartCanvas = ref(null)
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
let presenceChart

const watchlistPredictions = computed(() => {
  if (!watchlistModel.value) return []
  return watchlistStudents.value
    .map((student) => {
      const score = predictAbsenceProbability(watchlistModel.value, student.features)
      return {
        ...student,
        score,
        confidence: Math.max(score, 1 - score),
        explanation: explainRiskFactors(student, watchlistModel.value),
      }
    })
    .filter((student) => student.score >= alertThreshold.value)
    .sort((left, right) => right.score - left.score)
})

const watchlistValidationSummary = computed(() => (
  getThresholdSummary(watchlistModel.value, alertThreshold.value)
))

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
    if (!selectedModuleId.value && availableModules.value.length) {
      selectedModuleId.value = availableModules.value[0].id
    }
  } catch (err) {
    displayError(err, 'Impossible de charger les séances et le référentiel.')
  }
}

async function loadAttendance() {
  if (!attendanceSessionId.value) return
  const sessionId = attendanceSessionId.value
  attendanceLoading.value = true
  try {
    const result = await getSessionAttendance(sessionId)
    if (attendanceSessionId.value === sessionId) attendance.value = result
  } catch (err) {
    displayError(err, 'Impossible de charger la feuille de présence.')
  } finally {
    attendanceLoading.value = false
  }
}

async function showAttendance(session) {
  error.value = ''
  try {
    if (attendanceSessionId.value !== session.id) {
      await pb.collection('presences').unsubscribe('*')
      attendanceSessionId.value = session.id
      attendance.value = null
      await pb.collection('presences').subscribe(
        '*',
        () => loadAttendance(),
        { filter: `seance = "${session.id}"` },
      )
    }
    await loadAttendance()
  } catch (err) {
    displayError(err, 'Impossible de s’abonner au suivi en direct.')
  }
}

async function changePresence(studentId, action) {
  if (!attendanceSessionId.value) return
  error.value = ''
  saving.value = true
  try {
    await updateManualPresence(attendanceSessionId.value, studentId, action)
    notice.value = action === 'ajouter' ? 'Présence ajoutée et inscrite dans le journal d’audit.' : 'Présence retirée et inscrite dans le journal d’audit.'
    await loadAttendance()
  } catch (err) {
    displayError(err, 'Impossible de modifier cette présence.')
  } finally {
    saving.value = false
  }
}

async function loadModuleSummary() {
  if (!selectedModuleId.value) {
    moduleSummary.value = null
    return
  }
  try {
    moduleSummary.value = await getModuleSummary(selectedModuleId.value)
  } catch (err) {
    displayError(err, 'Impossible de charger le bilan du module.')
  }
}

async function showWatchlist(session) {
  watchlistLoading.value = true
  watchlistUnavailable.value = false
  watchlistModel.value = null
  watchlistSession.value = session
  watchlistStudents.value = []
  try {
    const [result, modelResponse] = await Promise.all([
      getSessionWatchlist(session.id),
      fetch('/models/attendance_risk.json', { cache: 'no-cache' }),
    ])
    if (!modelResponse.ok) {
      watchlistUnavailable.value = true
      return
    }
    const model = await modelResponse.json()
    if (model.format_version !== 1 || !Array.isArray(model.input_features)) {
      throw new Error('Le fichier du modèle IA est invalide.')
    }
    watchlistModel.value = model
    watchlistStudents.value = result.etudiants
    alertThreshold.value = model.default_threshold
  } catch (err) {
    displayError(err, 'Impossible de charger la liste à surveiller.')
    watchlistSession.value = null
  } finally {
    watchlistLoading.value = false
  }
}

async function renderModuleChart() {
  if (!chartCanvas.value || !moduleSummary.value) return
  const { default: Chart } = await import('chart.js/auto')
  if (presenceChart) presenceChart.destroy()
  presenceChart = new Chart(chartCanvas.value, {
    type: 'bar',
    data: {
      labels: moduleSummary.value.etudiants.map((student) => student.nom),
      datasets: [{
        label: 'Présence (%)',
        data: moduleSummary.value.etudiants.map((student) => student.taux),
        backgroundColor: '#1675bd',
        borderRadius: 4,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: { y: { beginAtZero: true, max: 100 } },
      plugins: { legend: { display: false } },
    },
  })
}

async function loadJustifications() {
  try {
    pendingJustifications.value = await getPendingJustifications()
  } catch (err) {
    displayError(err, 'Impossible de charger les justifications en attente.')
  }
}

async function processJustification(item, statut) {
  error.value = ''
  saving.value = true
  try {
    await decideJustification(item.id, statut, justificationComments.value[item.id] || '')
    notice.value = statut === 'accepte' ? 'Justification acceptée.' : 'Justification refusée.'
    await loadJustifications()
  } catch (err) {
    displayError(err, 'Impossible de traiter cette justification.')
  } finally {
    saving.value = false
  }
}

async function exportSessionReport() {
  if (!attendance.value) return
  const session = sessions.value.find((item) => item.id === attendanceSessionId.value)
  if (!session) return
  try {
    await exportSessionAttendancePdf(session, attendance.value)
  } catch (err) {
    displayError(err, 'Impossible de générer le PDF de présence.')
  }
}

async function exportModuleReport() {
  if (!moduleSummary.value) return
  try {
    await exportModuleSummaryPdf(moduleSummary.value)
  } catch (err) {
    displayError(err, 'Impossible de générer le bilan PDF.')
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

watch(selectedModuleId, loadModuleSummary)
watch(moduleSummary, async () => {
  await nextTick()
  if (!moduleSummary.value) {
    presenceChart?.destroy()
    presenceChart = null
    return
  }
  await renderModuleChart()
})

onMounted(async () => {
  await loadData()
  await loadJustifications()
})
onUnmounted(() => {
  clearTimeout(refreshTimer)
  pb.collection('presences').unsubscribe('*')
  if (presenceChart) presenceChart.destroy()
})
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
              type="button"
              class="secondary"
              :disabled="saving"
              @click="showAttendance(session)"
            >
              Suivi des présences
            </button>
            <button
              v-if="session.statut !== 'cloturee' && new Date(session.heure_debut) > new Date()"
              type="button"
              class="secondary"
              :disabled="saving || watchlistLoading"
              @click="showWatchlist(session)"
            >
              Liste à surveiller
            </button>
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

    <section v-if="watchlistSession" class="teacher-section" aria-live="polite">
      <h2>À surveiller avant la séance</h2>
      <p>{{ watchlistSession.expand?.module?.nom || 'Séance' }} · {{ formatDate(watchlistSession.heure_debut) }}</p>
      <p v-if="watchlistLoading" class="muted">Calcul de la suggestion…</p>
      <p v-else-if="watchlistUnavailable" class="degraded-message" role="status">
        Le modèle IA est indisponible. La liste à surveiller n’est pas calculée; les autres fonctions de présence restent disponibles.
      </p>
      <template v-else-if="watchlistModel">
        <p class="muted">
          Suggestion uniquement, basée sur des données synthétiques; elle ne décide ni ne sanctionne personne.
          Le score est indicatif et peut être ignoré.
        </p>
        <label class="threshold-control">
          Seuil d’alerte : {{ Math.round(alertThreshold * 100) }} %
          <input v-model.number="alertThreshold" type="range" min="0.1" max="0.95" step="0.05" />
        </label>
        <div class="attendance-summary">
          <strong>{{ watchlistPredictions.length }} étudiant(s) à surveiller dans ce groupe</strong>
          <span v-if="watchlistValidationSummary">
            Validation synthétique à ce seuil :
            {{ watchlistValidationSummary.absences_detected }} absence(s) détectée(s),
            {{ watchlistValidationSummary.false_alerts }} fausse(s) alerte(s).
          </span>
        </div>
        <p v-if="watchlistPredictions.length === 0" class="muted">
          Aucun score ne dépasse ce seuil. Cela ne garantit pas la présence des autres étudiants.
        </p>
        <ul class="watchlist">
          <li v-for="student in watchlistPredictions" :key="student.id">
            <strong>{{ student.nom }}</strong>
            <span>Risque estimé : {{ Math.round(student.score * 100) }} % · confiance indicative : {{ Math.round(student.confidence * 100) }} %</span>
            <span>{{ student.explanation }}</span>
          </li>
        </ul>
        <p class="muted">
          Facteurs du modèle : {{ watchlistModel.feature_importance.map((item) => item.feature.replaceAll('_', ' ')).join(', ') }}.
          Leur importance décrit le modèle synthétique, pas une causalité réelle.
        </p>
      </template>
    </section>

    <section v-if="attendance" class="teacher-section">
      <h2>Suivi en direct</h2>
      <p v-if="attendanceLoading" class="muted">Actualisation…</p>
      <div class="attendance-summary" aria-live="polite">
        <strong>{{ attendance.presences.length }} / {{ attendance.effectif }} présents</strong>
        <span>{{ attendance.presences.filter((item) => item.statut === 'retard').length }} en retard</span>
        <span>{{ Math.max(0, attendance.effectif - attendance.presences.length) }} absents</span>
      </div>
      <button type="button" class="secondary" @click="exportSessionReport">Exporter la feuille PDF</button>
      <p v-if="attendance.seance.statut === 'ouverte'" class="muted">
        Les présences se mettent à jour automatiquement. Les modifications manuelles sont journalisées.
      </p>
      <ul class="attendance-list">
        <li v-for="student in attendance.etudiants" :key="student.id">
          <div>
            <strong>{{ student.nom }}</strong>
            <span v-if="attendance.presences.find((item) => item.etudiant === student.id)">
              {{ attendance.presences.find((item) => item.etudiant === student.id).statut === 'retard' ? 'En retard' : 'Présent' }}
              · {{ formatDate(attendance.presences.find((item) => item.etudiant === student.id).heure_serveur) }}
              <small v-if="attendance.presences.find((item) => item.etudiant === student.id).ajout_manuel">Ajout manuel</small>
            </span>
            <span v-else class="muted">Absent</span>
          </div>
          <button
            type="button"
            :class="attendance.presences.some((item) => item.etudiant === student.id) ? 'danger' : 'secondary'"
            :disabled="saving || (attendance.seance.statut !== 'ouverte' && !attendance.presences.some((item) => item.etudiant === student.id))"
            @click="changePresence(student.id, attendance.presences.some((item) => item.etudiant === student.id) ? 'retirer' : 'ajouter')"
          >
            {{ attendance.presences.some((item) => item.etudiant === student.id) ? 'Retirer' : 'Ajouter' }}
          </button>
        </li>
      </ul>
    </section>

    <section class="teacher-section">
      <h2>Bilan par module</h2>
      <label class="module-picker">
        Module
        <select v-model="selectedModuleId">
          <option v-for="module in availableModules" :key="module.id" :value="module.id">
            {{ module.code }} — {{ module.nom }}
          </option>
        </select>
      </label>
      <template v-if="moduleSummary">
        <div class="attendance-summary">
          <span>{{ moduleSummary.seances }} séance(s)</span>
          <span>{{ moduleSummary.taux }} % de présence</span>
          <span>{{ moduleSummary.retards }} retard(s)</span>
          <button type="button" class="secondary" @click="exportModuleReport">Exporter le bilan PDF</button>
        </div>
        <div class="chart-container"><canvas ref="chartCanvas" aria-label="Taux de présence par étudiant"></canvas></div>
      </template>
    </section>

    <section class="teacher-section">
      <h2>Justifications d’absence</h2>
      <p v-if="pendingJustifications.length === 0" class="muted">Aucune justification en attente.</p>
      <ul class="justification-list">
        <li v-for="item in pendingJustifications" :key="item.id">
          <strong>{{ item.nom }} · {{ item.module }} · {{ formatDate(item.heure_debut) }}</strong>
          <p>{{ item.motif }}</p>
          <label>
            Commentaire (facultatif)
            <textarea v-model="justificationComments[item.id]" maxlength="2000" rows="2"></textarea>
          </label>
          <div class="actions">
            <button type="button" :disabled="saving" @click="processJustification(item, 'accepte')">Accepter</button>
            <button type="button" class="danger" :disabled="saving" @click="processJustification(item, 'refuse')">Refuser</button>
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
.actions .secondary, .attendance-list button.secondary, .attendance-summary .secondary { color: #18304a; background: #e8eef5; }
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
.attendance-summary { display: flex; flex-wrap: wrap; align-items: center; gap: 1rem; margin: 0.75rem 0; padding: 0.8rem; background: #f3f6f9; border-radius: 6px; }
.attendance-list, .justification-list { list-style: none; padding: 0; }
.attendance-list li, .justification-list li { display: flex; justify-content: space-between; align-items: center; gap: 1rem; padding: 0.7rem 0; border-bottom: 1px solid #edf1f5; }
.attendance-list li > div { display: grid; gap: 0.25rem; }
.attendance-list span, .attendance-list small { color: #64748b; font-size: 0.9rem; }
.attendance-list button, .justification-list button { border: 0; border-radius: 4px; padding: 0.55rem 0.75rem; color: white; background: #1675bd; cursor: pointer; }
.module-picker { display: grid; max-width: 420px; gap: 0.35rem; }
.module-picker select, .justification-list textarea { padding: 0.6rem; border: 1px solid #bdcbd9; border-radius: 4px; }
.chart-container { position: relative; height: 320px; margin: 1rem 0; }
.justification-list li { align-items: stretch; flex-direction: column; }
.justification-list p { margin: 0; white-space: pre-wrap; }
.threshold-control { display: grid; max-width: 420px; gap: 0.4rem; margin: 1rem 0; }
.watchlist { list-style: none; padding: 0; }
.watchlist li { display: grid; gap: 0.35rem; padding: 0.75rem 0; border-bottom: 1px solid #edf1f5; }
.watchlist span, .degraded-message { color: #64748b; }
.degraded-message { padding: 0.8rem; border-left: 4px solid #d97706; background: #fff7ed; }
.justification-list label { display: grid; gap: 0.35rem; }
@media (max-width: 680px) {
  .session-list li { align-items: stretch; flex-direction: column; }
  .actions { flex-direction: column; }
  .attendance-list li { align-items: stretch; }
}
</style>
