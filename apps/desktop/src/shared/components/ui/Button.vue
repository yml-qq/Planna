<script setup lang="ts">
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '../../lib/cn'

defineOptions({ inheritAttrs: false })

const buttonVariants = cva(
  'inline-flex shrink-0 select-none items-center justify-center gap-1.5 rounded-lg border text-[length:var(--font-ui)] font-medium whitespace-nowrap transition-[background-color,border-color,color,box-shadow,filter] duration-150 disabled:pointer-events-none disabled:opacity-45',
  {
    variants: {
      variant: {
        default:
          'border-transparent bg-[var(--accent)] text-[var(--accent-fg)] shadow-[var(--shadow-xs)] hover:brightness-105 active:brightness-95',
        secondary:
          'border-[var(--border)] bg-[var(--panel)] text-[var(--text)] shadow-[var(--shadow-xs)] hover:border-[var(--border-strong)] hover:bg-[var(--panel-raised)]',
        ghost:
          'border-transparent bg-transparent text-[var(--text-secondary)] hover:bg-[var(--fill)] hover:text-[var(--text)]',
        soft: 'border-transparent bg-[var(--fill)] text-[var(--text)] hover:bg-[var(--fill-strong)]'
      },
      size: {
        default: 'h-[var(--row)] px-3',
        sm: 'h-7 rounded-md px-2',
        icon: 'h-[var(--row)] w-[var(--row)] px-0',
        launcher: 'h-10 w-full justify-between px-3 font-normal text-[var(--text-muted)]'
      }
    },
    defaultVariants: {
      variant: 'default',
      size: 'default'
    }
  }
)

type ButtonVariants = VariantProps<typeof buttonVariants>

const props = withDefaults(
  defineProps<{
    variant?: NonNullable<ButtonVariants['variant']>
    size?: NonNullable<ButtonVariants['size']>
    type?: 'button' | 'submit' | 'reset'
  }>(),
  {
    variant: 'default',
    size: 'default',
    type: 'button'
  }
)
</script>

<template>
  <button
    v-bind="$attrs"
    :type="props.type"
    :class="cn(buttonVariants({ variant: props.variant, size: props.size }), $attrs.class as string | undefined)"
  >
    <slot />
  </button>
</template>