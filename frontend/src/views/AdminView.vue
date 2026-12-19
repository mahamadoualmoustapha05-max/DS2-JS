<script setup>
import { computed, onMounted, ref } from 'vue'
import {
  getCurrentUser,
  getAdminUsers,
  importUsers as importAuthorizedUsers,
  pb,
  resetUserPassword,
} from '../services/pocketbase'

const groups = ref([])
const modules = ref([])
const users = ref([])
const error = ref('')
const notice = ref('')
const loading = ref(false)
const saving = ref(false)
const groupName = ref('')
const editingGroupId = ref('')
const moduleId = ref('')
const moduleName = ref('')
const moduleCode = ref('')
const moduleTeachers = ref([])
const userChanges = ref({})
const resetPasswordResult = ref(null)
const rows = ref([])
const importResult = ref(null)
const deactivateMissing = ref(true)
const auditLogs = ref([])

const teachers = computed(() => users.value.filter((user) => user.role === 'enseignant'))

function messageFrom(errorValue, fallback) {
  return errorValue?.response?.message || errorValue?.message || fallback
}

async function loadData() {
  loading.value = true
  error.value = ''
  try {
    const [groupRecords, moduleRecords, userRecords, logRecords] = await Promise.all([
      pb.collection('groupes').getFullList({ sort: 'nom' }),
      pb.collection('modules').getFullList({ sort: 'nom', expand: 'enseignants' }),
      getAdminUsers(),
      pb.collection('audit_logs').getList(1, 100, { sort: '-heure_serveur', expand: 'auteur' }),
    ])
    groups.value = groupRecords
    modules.value = moduleRecords
    users.value = userRecords
    auditLogs.value = logRecords.items
    userChanges.value = Object.fromEntries(userRecords.map((user) => [
      user.id,
      { role: user.role, groupe: user.groupe || '', actif: user.actif },
    ]))
  } catch (err) {
    error.value = messageFrom(err, 'Impossible de charger les données administratives.')
  } finally {
    loading.value = false
  }
}

async function saveGroup() {
  const name = groupName.value.trim()
  if (!name) return
  saving.value = true
  error.value = ''
  notice.value = ''
  try {
    if (editingGroupId.value) {
      await pb.collection('groupes').update(editingGroupId.value, { nom: name })
      notice.value = 'Groupe modifié.'
    } else {
      await pb.collection('groupes').create({ nom: name })
      notice.value = 'Groupe créé.'
    }
    groupName.value = ''
    editingGroupId.value = ''
    await loadData()
  } catch (err) {
    error.value = messageFrom(err, 'Impossible d’enregistrer le groupe.')
  } finally {
    saving.value = false
  }
}

function editGroup(group) {
  editingGroupId.value = group.id
  groupName.value = group.nom
}

async function deleteGroup(group) {
  if (!window.confirm(`Supprimer le groupe « ${group.nom} » ?`)) return
  error.value = ''
  try {
    await pb.collection('groupes').delete(group.id)
    notice.value = 'Groupe supprimé.'
    await loadData()
  } catch (err) {
    error.value = messageFrom(err, 'Impossible de supprimer ce groupe. Vérifiez qu’il n’est pas utilisé.')
  }
}

function resetModuleForm() {
  moduleId.value = ''
  moduleName.value = ''
  moduleCode.value = ''
  moduleTeachers.value = []
}

function editModule(module) {
  moduleId.value = module.id
  moduleName.value = module.nom
  moduleCode.value = module.code
  moduleTeachers.value = Array.isArray(module.enseignants)
    ? [...module.enseignants]
    : module.enseignants
      ? [module.enseignants]
      : []
}

async function saveModule() {
  saving.value = true
  error.value = ''
  notice.value = ''
  try {
    const data = {
      nom: moduleName.value.trim(),
      code: moduleCode.value.trim(),
      enseignants: moduleTeachers.value,
    }
    if (moduleId.value) {
      await pb.collection('modules').update(moduleId.value, data)
      notice.value = 'Module modifié.'
    } else {
      await pb.collection('modules').create(data)
      notice.value = 'Module créé.'
    }
    resetModuleForm()
    await loadData()
  } catch (err) {
    error.value = messageFrom(err, 'Impossible d’enregistrer le module.')
  } finally {
    saving.value = false
  }
}

async function deleteModule(module) {
  if (!window.confirm(`Supprimer le module « ${module.nom} » ?`)) return
  error.value = ''
  try {
    await pb.collection('modules').delete(module.id)
    notice.value = 'Module supprimé.'
    await loadData()
  } catch (err) {
    error.value = messageFrom(err, 'Impossible de supprimer ce module. Vérifiez qu’il n’a pas de séances associées.')
  }
}

async function saveUser(user) {
  const changes = userChanges.value[user.id]
  saving.value = true
  error.value = ''
  notice.value = ''
  try {
    await pb.collection('users').update(user.id, {
      role: changes.role,
      groupe: changes.groupe || '',
      actif: changes.actif,
    })
    notice.value = `Compte de ${user.email} modifié.`
    await loadData()
  } catch (err) {
    error.value = messageFrom(err, `Impossible de modifier ${user.email}.`)
  } finally {
    saving.value = false
  }
}

async function resetPassword(user) {
  error.value = ''
  resetPasswordResult.value = null
  try {
    resetPasswordResult.value = await resetUserPassword(user.id)
  } catch (err) {
    error.value = messageFrom(err, 'Impossible de réinitialiser ce mot de passe.')
  }
}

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
  importResult.value = null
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
  importResult.value = null
  if (!rows.value.length) {
    error.value = 'Sélectionnez un fichier CSV valide.'
    return
  }
  try {
    importResult.value = await importAuthorizedUsers(rows.value, deactivateMissing.value)
    notice.value = 'Import CSV terminé.'
    await loadData()
  } catch (err) {
    error.value = messageFrom(err, 'Import impossible.')
  }
}

onMounted(loadData)
</script>

<template>
  <section class="page admin-page">
    <h1>Espace administration</h1>
    <p>Bienvenue, {{ getCurrentUser()?.name }}.</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="notice" class="success" role="status">{{ notice }}</p>
    <p v-if="loading">Chargement des données…</p>

    <section class="admin-section">
      <h2>Groupes</h2>
      <form class="inline-form" @submit.prevent="saveGroup">
        <label>
          Nom du groupe
          <input v-model="groupName" required maxlength="100" placeholder="GI2-G1" />
        </label>
        <button type="submit" :disabled="saving">{{ editingGroupId ? 'Enregistrer' : 'Créer le groupe' }}</button>
        <button v-if="editingGroupId" type="button" class="secondary" @click="editingGroupId = ''; groupName = ''">Annuler</button>
      </form>
      <ul class="item-list">
        <li v-for="group in groups" :key="group.id">
          <span>{{ group.nom }}</span>
          <span class="actions">
            <button type="button" class="secondary" @click="editGroup(group)">Modifier</button>
            <button type="button" class="danger" @click="deleteGroup(group)">Supprimer</button>
          </span>
        </li>
      </ul>
    </section>

    <section class="admin-section">
      <h2>Modules et rattachement des enseignants</h2>
      <form class="inline-form" @submit.prevent="saveModule">
        <label>Nom du module<input v-model="moduleName" required maxlength="150" /></label>
        <label>Code<input v-model="moduleCode" required maxlength="50" /></label>
        <label>
          Enseignants responsables
          <select v-model="moduleTeachers" multiple size="3">
            <option v-for="teacher in teachers" :key="teacher.id" :value="teacher.id">
              {{ teacher.name }} — {{ teacher.email }}
            </option>
          </select>
        </label>
        <button type="submit" :disabled="saving">{{ moduleId ? 'Enregistrer' : 'Créer le module' }}</button>
        <button v-if="moduleId" type="button" class="secondary" @click="resetModuleForm">Annuler</button>
      </form>
      <ul class="item-list">
        <li v-for="module in modules" :key="module.id">
          <span>
            <strong>{{ module.code }}</strong> — {{ module.nom }}
            <small class="muted">
              Enseignants : {{ (module.expand?.enseignants || []).map((teacher) => teacher.name).join(', ') || 'aucun' }}
            </small>
          </span>
          <span class="actions">
            <button type="button" class="secondary" @click="editModule(module)">Modifier</button>
            <button type="button" class="danger" @click="deleteModule(module)">Supprimer</button>
          </span>
        </li>
      </ul>
    </section>

    <section class="admin-section">
      <h2>Utilisateurs, rôles et rattachement aux groupes</h2>
      <p>Le groupe attribué à un étudiant est administré ici. Les enseignants sont rattachés aux modules ci-dessus.</p>
      <div class="table-wrap">
        <table>
          <thead>
            <tr><th>Nom / e-mail</th><th>Rôle</th><th>Groupe</th><th>Accès</th><th>Actions</th></tr>
          </thead>
          <tbody>
            <tr v-for="user in users" :key="user.id">
              <td>{{ user.name }}<small class="muted">{{ user.email }}</small></td>
              <td>
                <select v-model="userChanges[user.id].role">
                  <option value="etudiant">Étudiant</option>
                  <option value="enseignant">Enseignant</option>
                  <option value="administrateur">Administrateur</option>
                </select>
              </td>
              <td>
                <select v-model="userChanges[user.id].groupe">
                  <option value="">Aucun</option>
                  <option v-for="group in groups" :key="group.id" :value="group.id">{{ group.nom }}</option>
                </select>
              </td>
              <td>
                <label class="checkbox-label">
                  <input v-model="userChanges[user.id].actif" type="checkbox" />
                  Actif
                </label>
              </td>
              <td class="actions">
                <button type="button" :disabled="saving" @click="saveUser(user)">Enregistrer</button>
                <button type="button" class="secondary" @click="resetPassword(user)">Réinitialiser MDP</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="resetPasswordResult" class="password-result" role="status">
        Mot de passe temporaire pour <strong>{{ resetPasswordResult.email }}</strong> :
        <code>{{ resetPasswordResult.initialPassword }}</code>
        <p>À communiquer à l’utilisateur de façon sécurisée. Il devra le changer à la prochaine connexion.</p>
        <button type="button" class="secondary" @click="resetPasswordResult = null">Masquer</button>
      </div>
    </section>

    <section class="admin-section">
      <h2>Import CSV des utilisateurs autorisés</h2>
      <p>Colonnes attendues : <code>nom, email, groupe, role</code>. Rôles acceptés : etudiant, enseignant, administrateur.</p>
      <input type="file" accept=".csv,text/csv" @change="loadFile" />
      <label class="checkbox-label">
        <input v-model="deactivateMissing" type="checkbox" />
        Désactiver les comptes absents du fichier
      </label>
      <button type="button" :disabled="rows.length === 0" @click="importUsers">
        Importer {{ rows.length }} ligne{{ rows.length > 1 ? 's' : '' }}
      </button>
      <div v-if="importResult">
        <h3>Résultat de l’import</h3>
        <p>{{ importResult.created.length }} créé(s), {{ importResult.updated.length }} mis à jour, {{ importResult.rejected.length }} rejeté(s), {{ importResult.deactivated }} désactivé(s).</p>
        <div v-if="importResult.created.length" class="table-wrap">
          <table>
            <thead><tr><th>E-mail</th><th>Mot de passe initial</th></tr></thead>
            <tbody>
              <tr v-for="user in importResult.created" :key="user.email">
                <td>{{ user.email }}</td><td><code>{{ user.initialPassword }}</code></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="importResult.rejected.length" class="table-wrap">
          <table>
            <thead><tr><th>Ligne</th><th>E-mail</th><th>Motif</th></tr></thead>
            <tbody>
              <tr v-for="item in importResult.rejected" :key="`${item.line}-${item.email}`">
                <td>{{ item.line }}</td><td>{{ item.email }}</td><td>{{ item.reason }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <section class="admin-section">
      <h2>Journal d’audit récent</h2>
      <p class="muted">Les actions manuelles sur les présences et les décisions de justification sont horodatées côté serveur.</p>
      <p v-if="auditLogs.length === 0" class="muted">Aucune action d’audit enregistrée.</p>
      <div v-else class="table-wrap">
        <table>
          <thead>
            <tr><th>Date serveur</th><th>Auteur</th><th>Action</th><th>Cible</th><th>Avant / après</th></tr>
          </thead>
          <tbody>
            <tr v-for="log in auditLogs" :key="log.id">
              <td>{{ new Date(log.heure_serveur).toLocaleString('fr-FR') }}</td>
              <td>{{ log.expand?.auteur?.name || log.auteur }}</td>
              <td>{{ log.action }}</td>
              <td>{{ log.cible }}</td>
              <td class="audit-values">
                <small>Avant : {{ JSON.stringify(log.avant || {}) }}</small>
                <small>Après : {{ JSON.stringify(log.apres || {}) }}</small>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </section>
</template>

<style scoped>
.admin-page { max-width: 1100px; }
.admin-section { padding: 1rem 0; border-top: 1px solid #dbe4ee; }
.inline-form { display: flex; flex-wrap: wrap; align-items: end; gap: 0.75rem; }
.inline-form label { display: grid; gap: 0.35rem; }
.inline-form input, .inline-form select, td select { padding: 0.5rem; border: 1px solid #bdcbd9; border-radius: 4px; }
.item-list { list-style: none; padding: 0; }
.item-list li { display: flex; justify-content: space-between; gap: 1rem; padding: 0.65rem 0; border-bottom: 1px solid #edf1f5; }
.muted { display: block; color: #64748b; font-size: 0.85rem; }
.actions { display: flex; flex-wrap: wrap; gap: 0.4rem; }
.actions button, .inline-form button, .admin-section > button { padding: 0.5rem 0.75rem; border: 0; border-radius: 4px; color: white; background: #1675bd; cursor: pointer; }
.actions .secondary, .inline-form .secondary, .password-result .secondary { color: #18304a; background: #e8eef5; }
.actions .danger { background: #b42318; }
.table-wrap { overflow-x: auto; margin: 0.75rem 0; }
table { width: 100%; border-collapse: collapse; }
th, td { padding: 0.6rem; border-bottom: 1px solid #dbe4ee; text-align: left; vertical-align: middle; }
.checkbox-label { display: inline-flex; gap: 0.45rem; align-items: center; margin: 0.75rem 0; }
.password-result { margin-top: 1rem; padding: 1rem; background: #fff8e6; border: 1px solid #f1d58a; border-radius: 6px; overflow-wrap: anywhere; }
.audit-values { min-width: 240px; overflow-wrap: anywhere; }
.audit-values small { display: block; margin: 0.2rem 0; }
.success { color: #157347; }
.error { color: #b42318; }
@media (max-width: 680px) {
  .item-list li { align-items: start; flex-direction: column; }
  .inline-form { align-items: stretch; flex-direction: column; }
}
</style>
