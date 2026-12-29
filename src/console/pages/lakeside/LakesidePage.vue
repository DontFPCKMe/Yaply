<script setup lang="ts">
import { inject } from 'vue'
import Lake from './Lake.vue'
const ctx = inject<any>('ctx')
</script>
<template>
  <Lake v-if="ctx.auth.state.user" :key="ctx.auth.state.user.id" />
</template>
