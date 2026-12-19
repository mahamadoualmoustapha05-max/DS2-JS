<script setup>
import { onMounted, ref } from 'vue'
import {
  getCurrentUser,
  getEligibleJustifications,
  getMyJustifications,
  pb,
  submitJustification,
} from '../services/pocketbase'

const user = getCurrentUser()
const presences = ref([])
const eligible = ref([])
const justifications = ref([])
const motives = ref({})
const error = ref('')
const notice = ref('')
const loading = ref(false)
const submittingId = ref('')

function messageFrom(err, fallback) {
  return err?.response?.message || err?.message || fallback
}

function formatDate(value) {
  return value
    ? new Date(value).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })
    : ''
}

async function loadData() {
  loading.value = true
  error.value = ''
  try {
    const [attendance, justificationOptions, submittedJustifications] = await Promise.all([
      pb.collection('presences').getFullList({
        filter: `etudiant = "${user.id}"`,
        sort: '-heure_serveur',
        expand: 'seance.module',
      }),
      getEligibleJustifications(),
      getMyJustifications(),
    ])
    presences.value = attendance
    eligible.value = justificationOptions
    justifications.value = submittedJustifications
  } catch (err) {
    error.value = messageFrom(err, 'Impossible de charger votre historique.')
  } finally {
    loading.value = false
  }
}

async function sendJustification(session) {
  const reason = (motives.value[session.seance] || '').trim()
  if (!reason) {
    error.value = 'Saisissez le motif de votre absence.'
    return
  }
  error.value = ''
  notice.value = ''
  submittingId.value = session.seance
  try {
    await submitJustification(session.seance, reason)
    notice.value = 'Justification envoyée à votre enseignant.'
    delete motives.value[session.seance]
    await loadData()
  } catch (err) {
    error.value = messageFrom(err, 'Impossible d’envoyer cette justification.')
  } finally {
    submittingId.value = ''
  }
}

onMounted(loadData)
</script>

<template>
  <section class="page student-page">
    <h1>Espace étudiant</h1>
    <p>Bienvenue, {{ user?.name }}.</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="notice" class="success" role="status">{{ notice }}</p>

    <section class="student-section">
      <h2>Mon historique de présence</h2>
      <p v-if="loading" class="muted">Chargement…</p>
      <p v-else-if="presences.length === 0" class="muted">Aucune présence enregistrée.</p>
      <ul class="history-list">
        <li v-for="presence in presences" :key="presence.id">
          <strong>{{ presence.expand?.seance?.expand?.module?.nom || 'Séance' }}</strong>
          <span>{{ formatDate(presence.heure_serveur) }}</span>
          <span class="presence-status" :class="{ late: presence.statut === 'retard' }">
            {{ presence.statut === 'retard' ? 'En retard' : 'Présent' }}
            <small v-if="presence.ajout_manuel"> · ajouté manuellement</small>
          </span>
        </li>
      </ul>
    </section>

    <section class="student-section">
      <h2>Mes justifications envoyées</h2>
      <p v-if="justifications.length === 0" class="muted">Aucune justification envoyée.</p>
      <ul class="history-list">
        <li v-for="item in justifications" :key="item.id">
          <strong>{{ item.module }} · {{ formatDate(item.heure_debut) }}</strong>
          <span>{{ item.statut === 'en_attente' ? 'En attente' : item.statut === 'accepte' ? 'Acceptée' : 'Refusée' }}</span>
          <span>{{ item.commentaire || 'Aucun commentaire enseignant' }}</span>
        </li>
      </ul>
    </section>

    <section class="student-section">
      <h2>Justifier une absence</h2>
      <p class="muted">Les séances sans pointage sont disponibles après la fin du délai de grâce.</p>
      <p v-if="eligible.length === 0" class="muted">Aucune absence à justifier pour le moment.</p>
      <article v-for="session in eligible" :key="session.seance" class="justification-card">
        <h3>{{ session.module }} · {{ session.groupe }}</h3>
        <p>{{ formatDate(session.heure_debut) }}</p>
        <label>
          Motif de l’absence
          <textarea
            v-model="motives[session.seance]"
            maxlength="2000"
            rows="4"
            placeholder="Décrivez brièvement le motif de votre absence."
          ></textarea>
        </label>
        <button
          type="button"
          :disabled="submittingId === session.seance"
          @click="sendJustification(session)"
        >
          {{ submittingId === session.seance ? 'Envoi…' : 'Envoyer la justification' }}
        </button>
      </article>
    </section>
  </section>
</template>

<style scoped>
.student-page { max-width: 760px; }
.student-section { padding: 1rem 0; border-top: 1px solid #dbe4ee; }
.history-list { list-style: none; padding: 0; }
.history-list li { display: grid; grid-template-columns: 1fr auto auto; gap: 0.75rem; align-items: center; padding: 0.75rem 0; border-bottom: 1px solid #edf1f5; }
.history-list span, .muted { color: #64748b; }
.presence-status { color: #157347 !important; }
.presence-status.late { color: #b54708 !important; }
.history-list small { font-size: 0.8rem; }
.justification-card { display: grid; gap: 0.65rem; margin: 0.75rem 0; padding: 1rem; border: 1px solid #dbe4ee; border-radius: 8px; }
.justification-card h3, .justification-card p { margin: 0; }
.justification-card label { display: grid; gap: 0.4rem; }
.justification-card textarea { box-sizing: border-box; width: 100%; padding: 0.7rem; border: 1px solid #bdcbd9; border-radius: 4px; font: inherit; }
.justification-card button { padding: 0.7rem; border: 0; border-radius: 4px; color: white; background: #1675bd; cursor: pointer; }
.justification-card button:disabled { background: #9aabba; cursor: not-allowed; }
.error { color: #b42318; }
.success { color: #157347; }
@media (max-width: 560px) {
  .history-list li { grid-template-columns: 1fr; gap: 0.3rem; }
}
</style>
