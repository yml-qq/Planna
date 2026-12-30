<script setup lang="ts">
import type { Component } from 'vue'
import EmptyState from './EmptyState.vue'

withDefaults(
  defineProps<{
    title: string
    detail: string
    icon?: Component
  }>(),
  { icon: undefined }
)
</script>

<template>
  <h1 class="sr-only">{{ title }}</h1>
  <EmptyState :icon="icon" :title="title" :description="detail" />
</template>