<script setup>
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { getCurrentUser, login } from '../services/pocketbase'

const route = useRoute()
const router = useRouter()
const email = ref('')
const password = ref('')
const error = ref('')

async function submit() {
  error.value = ''
  try {
    await login(email.value.trim(), password.value)
    const redirect = route.query.redirect
    await router.replace(typeof redirect === 'string' ? redirect : roleRoute())
  } catch (err) {
    error.value = err?.response?.message || 'Identifiants incorrects.'
  }
}

function roleRoute() {
  const role = getCurrentUser()?.role
  if (role === 'administrateur') return '/administrateur'
  if (role === 'enseignant') return '/enseignant'
  return '/etudiant'
}
</script>

<template>
  <section class="login">
    <form @submit.prevent="submit">
      <h1>Connexion</h1>
      <label>
        Adresse e-mail
        <input v-model="email" type="email" autocomplete="email" required />
      </label>
      <label>
        Mot de passe
        <input v-model="password" type="password" autocomplete="current-password" required />
      </label>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <button type="submit">Se connecter</button>
      <RouterLink to="/profil">Profil</RouterLink>
    </form>
  </section>
</template>
