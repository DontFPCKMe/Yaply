<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { resUrl } from '../core/res'
import { fallbackAvatar } from '../core/util'
const props = defineProps<{
  name: string
  id?: string | number
  avatar?: string
  intro?: string
  badge?: string
  full?: boolean
}>()
const failed = ref(false)
watch(
  () => props.avatar,
  () => (failed.value = false),
)
const image = computed(() =>
  !failed.value && props.avatar ? resUrl(props.avatar) : fallbackAvatar(props.name),
)
</script>
<template>
  <article class="bot-person contact-card">
    <img
      class="contact-avatar"
      :src="image"
      loading="lazy"
      width="48"
      height="48"
      alt=""
      @error="failed = true"
    />
    <div class="contact-info">
      <div class="identity-title">
        <strong :title="name">{{ name }}</strong
        ><small v-if="badge">{{ badge }}</small>
      </div>
      <div class="bot-id" v-if="id">ID {{ id }}</div>
      <p v-if="intro !== undefined" :title="intro" :class="{ full }">{{ intro || '暂无简介' }}</p>
    </div>
    <div v-if="$slots.default" class="bot-actions"><slot /></div>
  </article>
</template>
<style scoped>
.bot-person {
  display: grid;
  grid-template-columns: 48px minmax(0, 1fr) auto;
  gap: 14px;
  align-items: center;
  min-width: 0;
  padding: 15px 17px;
  border: 1px solid var(--line);
  border-radius: 16px;
  background: var(--card);
  transition:
    background-color 0.16s,
    border-color 0.16s;
}
.bot-person:hover {
  border-color: color-mix(in srgb, var(--acc) 50%, var(--line));
  background: color-mix(in srgb, var(--card2) 46%, var(--card));
}
.contact-avatar {
  align-self: start;
  border-radius: 50%;
  object-fit: cover;
  background: var(--card2);
  margin-top: 2px;
}
.contact-info,
.identity-title,
.identity-title strong {
  min-width: 0;
}
.identity-title,
.bot-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.identity-title strong {
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
  font-size: 15px;
  line-height: 22px;
}
small {
  font-size: 11px;
  color: var(--link, var(--acc));
  background: var(--acc-soft);
  border-radius: 6px;
  padding: 2px 6px;
  white-space: nowrap;
  flex: none;
}
.bot-id {
  font-size: 12px;
  color: var(--link, var(--acc));
  font-variant-numeric: tabular-nums;
  user-select: text;
  overflow-wrap: anywhere;
  line-height: 19px;
}
p {
  margin: 4px 0 0;
  color: var(--fg2);
  font-size: 13px;
  line-height: 1.55;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  overflow-wrap: anywhere;
  user-select: text;
}
p.full {
  display: block;
  white-space: pre-wrap;
}
.bot-actions {
  flex-wrap: wrap;
  justify-content: flex-end;
}
@container botpage (max-width:560px) {
  .bot-person {
    grid-template-columns: 40px minmax(0, 1fr);
    gap: 9px 12px;
    padding: 12px;
  }
  .contact-avatar {
    width: 40px;
    height: 40px;
  }
  .bot-actions {
    grid-column: 2;
    justify-content: flex-start;
    gap: 5px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .bot-person {
    transition: none;
  }
}
</style>
