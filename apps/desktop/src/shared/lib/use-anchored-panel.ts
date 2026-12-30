import { nextTick, onBeforeUnmount, onMounted, ref, type Ref } from 'vue'

interface AnchoredPanelOptions {
  minWidth?: number
  align?: 'left' | 'right'
  gap?: number
  maxHeight?: number
}

export function useAnchoredPanel(
  trigger: Ref<HTMLElement | null>,
  panel: Ref<HTMLElement | null>,
  options: AnchoredPanelOptions = {}
) {
  const open = ref(false)
  const style = ref<Record<string, string>>({})
  const { minWidth = 0, align = 'left', gap = 6, maxHeight = 340 } = options

  function position(): void {
    const element = trigger.value
    if (!element) return
    const rect = element.getBoundingClientRect()
    const width = Math.max(rect.width, minWidth)
    const panelHeight = Math.min(panel.value?.offsetHeight ?? maxHeight, maxHeight)
    let left = align === 'right' ? rect.right - width : rect.left
    left = Math.min(Math.max(8, left), window.innerWidth - width - 8)
    let top = rect.bottom + gap
    if (top + panelHeight > window.innerHeight - 8 && rect.top > panelHeight + gap + 8) {
      top = rect.top - panelHeight - gap
    }
    style.value = {
      position: 'fixed',
      left: `${Math.round(left)}px`,
      top: `${Math.round(top)}px`,
      width: `${Math.round(width)}px`,
      zIndex: '60'
    }
  }

  function close(): void {
    open.value = false
  }

  async function show(): Promise<void> {
    if (open.value) return
    open.value = true
    await nextTick()
    position()
  }

  async function toggle(): Promise<void> {
    if (open.value) {
      close()
      return
    }
    await show()
  }

  function onPointerDown(event: PointerEvent): void {
    if (!open.value) return
    const target = event.target as Node | null
    if (!target) return
    if (trigger.value?.contains(target) || panel.value?.contains(target)) return
    // Nested pickers teleport their panel outside the parent; keep the parent open.
    if (target instanceof Element && target.closest('[data-anchored-nested]')) return
    close()
  }

  function onKeydown(event: KeyboardEvent): void {
    if (open.value && event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
    }
  }

  function onViewportChange(event: Event): void {
    if (!open.value) return
    if (event.type === 'scroll') {
      const target = event.target
      if (target instanceof Node && panel.value?.contains(target)) return
      if (target instanceof Element && target.closest('[data-anchored-nested]')) return
    }
    close()
  }

  onMounted(() => {
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeydown, true)
    window.addEventListener('resize', onViewportChange)
    window.addEventListener('scroll', onViewportChange, true)
  })

  onBeforeUnmount(() => {
    document.removeEventListener('pointerdown', onPointerDown, true)
    document.removeEventListener('keydown', onKeydown, true)
    window.removeEventListener('resize', onViewportChange)
    window.removeEventListener('scroll', onViewportChange, true)
  })

  return { open, style, show, toggle, close, position }
}
