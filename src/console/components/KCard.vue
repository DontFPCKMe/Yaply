<script setup lang="ts">
import { computed, useAttrs } from 'vue'
import { uiEditable as vUiEditable } from '../../ui-system/runtime'
const attrs = useAttrs()
const uiId = computed(() => attrs['data-setting-id'] ? 'setting:' + attrs['data-setting-id'] : undefined)
const props = defineProps({ title: { type: String, default: '' }, pad: { type: Boolean, default: true } })
</script>

<template>
  <section v-ui-editable="uiId ? { id: uiId, label: title || String(attrs['data-setting-id']) } : undefined" class="k-card" :class="{ 'no-pad': !pad }">
    <header v-if="title || $slots.header" class="k-card-head">
      <slot name="header">{{ title }}</slot>
    </header>
    <div class="k-card-body"><slot /></div>
  </section>
</template>
