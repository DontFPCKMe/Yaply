<script setup lang="ts">
// Read the reactive sets inside this effect. An observer crossing must only invalidate this row.
defineProps<{ id:string; visible:(id:string)=>boolean }>()
</script>
<template><slot :mounted="visible(id)" /></template>
