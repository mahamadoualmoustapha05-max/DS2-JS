<script setup>
import { ref } from 'vue'
import { getCurrentUser, importUsers as importAuthorizedUsers } from '../services/pocketbase'

const rows = ref([])
const result = ref(null)
const error = ref('')
const deactivateMissing = ref(true)

function parseCsv(text) {
  const data = []
  let row = []
  let value = ''
  let quoted = false

  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (char === '"' && quoted && text[i + 1] === '"') {
      value += '"'
      i++
    } else if (char === '"') {
      quoted = !quoted
    } else if (char === ',' && !quoted) {
      row.push(value.trim())
      value = ''
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && text[i + 1] === '\n') i++
      row.push(value.trim())
      if (row.some((item) => item !== '')) data.push(row)
      row = []
      value = ''
    } else {
      value += char
    }
  }
  row.push(value.trim())
  if (row.some((item) => item !== '')) data.push(row)
  return data
}

async function loadFile(event) {
  error.value = ''
  result.value = null
  const file = event.target.files?.[0]
  if (!file) return

  const parsed = parseCsv(await file.text())
  if (parsed.length < 2) {
    error.value = 'Le fichier doit contenir un en-tête et au moins une ligne.'
    rows.value = []
    return
  }

  const headers = parsed.shift().map((header) =>
    header.toLowerCase().replace(/^\ufeff/, '').trim(),
  )
  rows.value = parsed.map((cells) =>
    Object.fromEntries(headers.map((header, index) => [header, cells[index] || ''])),
  )
}

async function importUsers() {
  error.value = ''
  result.value = null
  if (!rows.value.length) {
    error.value = 'Sélectionnez un fichier CSV valide.'
    return
  }

  try {
    result.value = await importAuthorizedUsers(rows.value, deactivateMissing.value)
  } catch (err) {
    error.value = err.message
  }
}
</script>

<template>
  <section class="page">
    <h1>Espace administration</h1>
    <p>Bienvenue, {{ getCurrentUser()?.name }}.</p>

    <h2>Import CSV des utilisateurs</h2>
    <p>Colonnes attendues : <code>nom, email, groupe, role</code></p>
    <input type="file" accept=".csv,text/csv" @change="loadFile" />
    <label>
      <input v-model="deactivateMissing" type="checkbox" />
      Désactiver les comptes absents du fichier
    </label>
    <button type="button" :disabled="rows.length === 0" @click="importUsers">
      Importer {{ rows.length }} ligne{{ rows.length > 1 ? 's' : '' }}
    </button>

    <p v-if="error" class="error" role="alert">{{ error }}</p>

    <div v-if="result">
      <h3>Résultat</h3>
      <p>{{ result.created.length }} compte(s) créé(s), {{ result.updated.length }} mis à jour, {{ result.rejected.length }} rejeté(s), {{ result.deactivated }} désactivé(s).</p>

      <table v-if="result.created.length">
        <thead><tr><th>E-mail</th><th>Mot de passe initial</th></tr></thead>
        <tbody>
          <tr v-for="user in result.created" :key="user.email">
            <td>{{ user.email }}</td>
            <td><code>{{ user.initialPassword }}</code></td>
          </tr>
        </tbody>
      </table>

      <table v-if="result.rejected.length">
        <thead><tr><th>Ligne</th><th>E-mail</th><th>Motif</th></tr></thead>
        <tbody>
          <tr v-for="item in result.rejected" :key="`${item.line}-${item.email}`">
            <td>{{ item.line }}</td><td>{{ item.email }}</td><td>{{ item.reason }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
