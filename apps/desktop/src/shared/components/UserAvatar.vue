<script setup lang="ts">
import { computed } from 'vue'
import { avatarInitial, type UserAvatar } from '../avatar'
import { cn } from '../lib/cn'

const props = withDefaults(
  defineProps<{
    avatar: UserAvatar
    name: string
    size?: 'sm' | 'md' | 'lg'
  }>(),
  { size: 'md' }
)

const initial = computed(() => avatarInitial(props.name))
const rootSizeClass = computed(() =>
  props.size === 'lg' ? 'size-10 text-[14px]' : props.size === 'sm' ? 'size-8 text-[11px]' : 'size-9 text-[11px]'
)
const emojiSizeClass = computed(() =>
  props.size === 'lg' ? 'text-[21px]' : props.size === 'sm' ? 'text-[16px]' : 'text-[18px]'
)
</script>

<template>
  <span
    :class="
      cn(
        'avatar-mark inline-grid shrink-0 place-items-center overflow-hidden rounded-full font-semibold tracking-wide text-white select-none',
        rootSizeClass
      )
    "
    aria-hidden="true"
  >
    <img
      v-if="avatar.kind === 'image'"
      :src="avatar.dataUrl"
      alt=""
      class="size-full object-cover"
      draggable="false"
    />
    <span v-else-if="avatar.kind === 'emoji'" :class="cn('leading-none', emojiSizeClass)">
      {{ avatar.emoji }}
    </span>
    <span v-else>{{ initial }}</span>
  </span>
</template>
