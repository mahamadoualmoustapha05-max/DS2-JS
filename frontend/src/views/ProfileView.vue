<script setup>
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { getCurrentUser, pb } from '../services/pocketbase'

const route = useRoute()
const router = useRouter()
const user = computed(() => getCurrentUser())
const oldPassword = ref('')
const password = ref('')
const passwordConfirm = ref('')
const message = ref('')
const error = ref('')

async function changePassword() {
  message.value = ''
  error.value = ''
  try {
    const updatedUser = await pb.collection('users').update(user.value.id, {
      oldPassword: oldPassword.value,
      password: password.value,
      passwordConfirm: passwordConfirm.value,
      must_change_password: false,
    })
    pb.authStore.save(pb.authStore.token, updatedUser)
    oldPassword.value = ''
    password.value = ''
    passwordConfirm.value = ''
    message.value = 'Mot de passe modifié.'
    const redirect = route.query.redirect
    if (typeof redirect === 'string') {
      await router.replace(redirect)
    } else {
      const roleRoute = {
        etudiant: 'student',
        enseignant: 'teacher',
        administrateur: 'admin',
      }[updatedUser.role]
      if (roleRoute) await router.replace({ name: roleRoute })
    }
  } catch (err) {
    error.value = err?.response?.message || 'Modification impossible.'
  }
}
</script>

<template>
  <section class="profile">
    <h1>Profil</h1>
    <p><strong>Nom :</strong> {{ user?.name }}</p>
    <p><strong>E-mail :</strong> {{ user?.email }}</p>
    <p><strong>Rôle :</strong> {{ user?.role }}</p>

    <form @submit.prevent="changePassword">
      <h2>Changer le mot de passe</h2>
      <label>Ancien mot de passe<input v-model="oldPassword" type="password" required /></label>
      <label>Nouveau mot de passe<input v-model="password" type="password" minlength="8" required /></label>
      <label>Confirmation<input v-model="passwordConfirm" type="password" minlength="8" required /></label>
      <p v-if="message" class="success">{{ message }}</p>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <button type="submit">Modifier</button>
    </form>
  </section>
</template>
