<script setup>
import { getCurrentUser } from '../services/pocketbase'
</script>
<template>
  <section class="page">
    <h1>Espace enseignant</h1>
    <p>Bienvenue, {{ getCurrentUser()?.name }}.</p>
  </section>
</template>
