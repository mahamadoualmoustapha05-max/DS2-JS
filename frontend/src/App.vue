<script setup>
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { pb, logout } from './services/pocketbase'

const router = useRouter()
const isAuthenticated = computed(() => pb.authStore.isValid)

async function signOut() {
  logout()
  await router.replace('/login')
}
</script>

<template>
  <header v-if="isAuthenticated" class="app-header">
    <strong>PresenceQR</strong>
    <button type="button" @click="signOut">Déconnexion</button>
  </header>
  <main>
    <RouterView />
  </main>
</template>

<style>
:root {
  font-family: Arial, sans-serif;
  color: #18304a;
  background: #f4f7fb;
}
body { margin: 0; }
.app-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 1rem;
  background: white;
  border-bottom: 1px solid #dbe4ee;
}
main { min-height: calc(100vh - 56px); }
button, input {
  font: inherit;
}
.login, .profile, .page {
  max-width: 520px;
  margin: 2rem auto;
  padding: 1.5rem;
  background: white;
  border-radius: 8px;
  box-sizing: border-box;
}
.login form, .profile form, .profile label {
  display: grid;
  gap: 0.75rem;
}
.login label {
  display: grid;
  gap: 0.35rem;
  margin-bottom: 0.75rem;
}
.login button, .profile button {
  border: 0;
  border-radius: 4px;
  padding: 0.75rem;
  color: white;
  background: #1675bd;
  cursor: pointer;
}
.error { color: #b42318; }
.success { color: #157347; }
.app-header button { border: 0; background: transparent; color: #1675bd; cursor: pointer; }
</style>
