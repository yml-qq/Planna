<script setup lang="ts">
import { Archive, Copy, MoreHorizontal, Pencil, Pin, Trash2 } from '@lucide/vue'
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from 'reka-ui'
import type { TaskList } from '../../api'

defineProps<{
  list: TaskList
  first: boolean
}>()

const emit = defineEmits<{
  edit: []
  pin: []
  delete: []
}>()

const itemClass =
  'flex h-8 cursor-default select-none items-center gap-2 rounded-md px-2 text-[12px] text-[var(--text-secondary)] outline-none data-[highlighted]:bg-[var(--fill)] data-[highlighted]:text-[var(--text)] data-[disabled]:pointer-events-none data-[disabled]:opacity-40'
</script>

<template>
  <DropdownMenuRoot>
    <DropdownMenuTrigger
      class="grid size-6 shrink-0 place-items-center rounded-md text-[var(--text-soft)] transition-[background-color,color] data-[state=open]:bg-[var(--panel)] data-[state=open]:text-[var(--text)] hover:bg-[var(--fill)] hover:text-[var(--text)]"
      :aria-label="`${list.name} 操作`"
    >
      <MoreHorizontal :size="14" aria-hidden="true" />
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent
        class="z-50 min-w-[176px] rounded-lg border border-[var(--border)] bg-[var(--panel)] p-1 shadow-[var(--shadow-overlay)] outline-none"
        :side-offset="4"
        align="end"
      >
        <DropdownMenuItem :class="itemClass" @select="emit('edit')">
          <Pencil :size="14" aria-hidden="true" />
          编辑
        </DropdownMenuItem>
        <DropdownMenuItem :class="itemClass" :disabled="first" @select="emit('pin')">
          <Pin :size="14" aria-hidden="true" />
          {{ first ? '已在顶部' : '置顶（排序）' }}
        </DropdownMenuItem>
        <DropdownMenuSeparator class="my-1 h-px bg-[var(--border)]" />
        <DropdownMenuItem :class="itemClass" disabled>
          <Copy :size="14" aria-hidden="true" />
          复制（占位）
        </DropdownMenuItem>
        <DropdownMenuItem :class="itemClass" disabled>
          <Archive :size="14" aria-hidden="true" />
          归档（占位）
        </DropdownMenuItem>
        <DropdownMenuSeparator class="my-1 h-px bg-[var(--border)]" />
        <DropdownMenuItem
          :class="`${itemClass} text-[var(--danger)] data-[highlighted]:bg-[var(--danger-soft)] data-[highlighted]:text-[var(--danger)]`"
          @select="emit('delete')"
        >
          <Trash2 :size="14" aria-hidden="true" />
          删除
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>