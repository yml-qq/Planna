<script setup lang="ts">
import { cn } from '../../lib/cn'
</script>

<template>
  <kbd
    :class="
      cn(
        'inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] border border-[var(--border)] bg-[var(--panel)] px-1.5 text-[10.5px] font-medium text-[var(--text-muted)] shadow-[0_1px_0_var(--border)]',
        $attrs.class as string | undefined
      )
    "
  >
    <slot />
  </kbd>
</template>