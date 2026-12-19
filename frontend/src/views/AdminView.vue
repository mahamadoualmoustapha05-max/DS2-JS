<script setup>
import { getCurrentUser } from '../services/pocketbase'
</script>
<template>
  <section class="page">
    <h1>Espace administration</h1>
    <p>Bienvenue, {{ getCurrentUser()?.name }}.</p>
  </section>
</template>
