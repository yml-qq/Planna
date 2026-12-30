<script setup lang="ts">
import { Sparkles } from '@lucide/vue'
import type { Component } from 'vue'

defineProps<{
  title: string
  description?: string
  icon?: Component
}>()
</script>

<template>
  <div class="grid h-full min-h-[220px] place-items-center px-6 py-8">
    <div class="grid max-w-xs justify-items-center text-center">
      <span
        class="mb-3 grid size-10 place-items-center rounded-xl border border-[var(--border)] bg-[var(--panel-raised)] text-[var(--text-muted)] shadow-[var(--shadow-xs)]"
        aria-hidden="true"
      >
        <component :is="icon ?? Sparkles" :size="18" />
      </span>
      <p class="m-0 text-[13px] font-medium tracking-[-0.01em]">{{ title }}</p>
      <p v-if="description" class="mt-1 mb-0 text-[12px] leading-5 text-[var(--text-muted)]">
        {{ description }}
      </p>
      <slot />
    </div>
  </div>
</template>