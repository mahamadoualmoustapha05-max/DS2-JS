<script setup>
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import { checkInWithCode, checkInWithQr } from '../services/pocketbase'

const route = useRoute()
const code = ref('')
const error = ref('')
const result = ref(null)
const submitting = ref(false)

const sessionId = computed(() => queryValue(route.query.seance))
const token = computed(() => queryValue(route.query.token))
const hasQr = computed(() => Boolean(sessionId.value && token.value))
const canSubmit = computed(() => hasQr.value || code.value.trim().length === 6)

function queryValue(value) {
  return Array.isArray(value) ? value[0] || '' : value || ''
}

async function submit() {
  if (!canSubmit.value || submitting.value) return
  error.value = ''
  result.value = null
  submitting.value = true
  try {
    result.value = hasQr.value
      ? await checkInWithQr(sessionId.value, token.value)
      : await checkInWithCode(code.value.trim().toUpperCase())
  } catch (err) {
    error.value = err?.response?.message || 'Pointage impossible. Vérifiez le code ou demandez un nouveau QR à l’enseignant.'
  } finally {
    submitting.value = false
  }
}

function formatTime(value) {
  return new Date(value).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}
</script>

<template>
  <section class="checkin-page">
    <section class="checkin-card">
      <div class="brand-mark" aria-hidden="true">QR</div>
      <p class="eyebrow">PresenceQR</p>
      <h1>Confirmer ma présence</h1>

      <template v-if="result">
        <div class="success-mark" aria-hidden="true">✓</div>
        <h2>Présence enregistrée</h2>
        <p class="status-text" :class="{ late: result.statut === 'retard' }">
          {{ result.statut === 'retard' ? 'En retard' : 'Présent' }}
        </p>
        <p class="timestamp">Heure du serveur : <strong>{{ formatTime(result.heure_serveur) }}</strong></p>
      </template>
      <template v-else>
        <p v-if="hasQr" class="instruction">
          QR code détecté. Vérifiez auprès de votre enseignant que vous êtes dans la bonne séance, puis confirmez.
        </p>
        <p v-else class="instruction">
          Scannez le QR projeté ou saisissez le code de secours affiché par votre enseignant.
        </p>

        <form v-if="!hasQr" class="code-form" @submit.prevent="submit">
          <label for="session-code">Code de séance</label>
          <input
            id="session-code"
            v-model="code"
            type="text"
            inputmode="text"
            autocomplete="one-time-code"
            maxlength="6"
            minlength="6"
            placeholder="ABC123"
            aria-describedby="code-hint"
            required
            @input="code = code.toUpperCase().replace(/[^A-Z0-9]/g, '')"
          />
          <small id="code-hint">Saisissez les 6 caractères indiqués au tableau.</small>
        </form>

        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <button
          type="button"
          class="confirm-button"
          :disabled="!canSubmit || submitting"
          @click="submit"
        >
          {{ submitting ? 'Vérification…' : 'Confirmer ma présence' }}
        </button>
      </template>

      <RouterLink class="back-link" to="/etudiant">Retour à mon espace</RouterLink>
    </section>
  </section>
</template>

<style scoped>
.checkin-page {
  box-sizing: border-box;
  display: grid;
  min-height: 100vh;
  min-height: 100dvh;
  width: 100%;
  padding: 1rem;
  place-items: center;
  overflow-x: hidden;
  background: linear-gradient(160deg, #eaf3fb 0%, #f7f9fc 60%, #e8f4ef 100%);
}
.checkin-card {
  box-sizing: border-box;
  width: min(100%, 430px);
  padding: clamp(1.25rem, 6vw, 2rem);
  text-align: center;
  background: white;
  border: 1px solid #e0e8f0;
  border-radius: 18px;
  box-shadow: 0 16px 48px rgb(23 53 82 / 10%);
}
.brand-mark, .success-mark {
  display: grid;
  width: 3.25rem;
  height: 3.25rem;
  margin: 0 auto 0.75rem;
  place-items: center;
  color: white;
  font-weight: 800;
  background: #1675bd;
  border-radius: 12px;
}
.success-mark { background: #16834a; font-size: 1.8rem; }
.eyebrow { margin: 0; color: #64748b; font-size: 0.8rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; }
h1 { margin: 0.4rem 0 1rem; font-size: clamp(1.45rem, 7vw, 1.9rem); }
.instruction { color: #52657a; line-height: 1.5; }
.code-form { display: grid; gap: 0.55rem; margin: 1.5rem 0; text-align: left; }
.code-form label { font-weight: 700; }
.code-form input {
  box-sizing: border-box;
  width: 100%;
  padding: 0.9rem;
  border: 1px solid #bdcbd9;
  border-radius: 8px;
  font-size: 1.5rem;
  font-weight: 800;
  letter-spacing: 0.2em;
  text-align: center;
  text-transform: uppercase;
}
.code-form small { color: #64748b; }
.confirm-button {
  width: 100%;
  margin-top: 0.75rem;
  padding: 0.95rem 1rem;
  border: 0;
  border-radius: 8px;
  color: white;
  font: inherit;
  font-weight: 700;
  background: #1675bd;
  cursor: pointer;
}
.confirm-button:disabled { background: #9aabba; cursor: not-allowed; }
.status-text { color: #16834a; font-size: 1.2rem; font-weight: 800; }
.status-text.late { color: #b54708; }
.timestamp { padding: 0.8rem; background: #f3f6f9; border-radius: 8px; }
.error { padding: 0.75rem; color: #b42318; background: #fef3f2; border-radius: 8px; line-height: 1.4; }
.back-link { display: inline-block; margin-top: 1.25rem; color: #1675bd; }
</style>
