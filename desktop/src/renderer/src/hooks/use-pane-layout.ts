import { type MouseEvent as ReactMouseEvent, useEffect, useRef, useState } from 'react'

type PaneKey = 'left' | 'right' | 'bottom'

type PaneSizes = {
  left: number
  right: number
  bottom: number
}

type DragState = {
  pane: PaneKey
  startX: number
  startY: number
  startSizes: PaneSizes
}

const DEFAULT_SIZES: PaneSizes = {
  left: 320,
  right: 340,
  bottom: 220
}

export function usePaneLayout() {
  const [sizes, setSizes] = useState(DEFAULT_SIZES)
  const dragRef = useRef<DragState | null>(null)

  useEffect(() => {
    function onPointerMove(event: MouseEvent) {
      const drag = dragRef.current
      if (!drag) {
        return
      }

      setSizes({
        left: drag.pane === 'left' ? clamp(drag.startSizes.left + (event.clientX - drag.startX), 240, Math.min(window.innerWidth * 0.45, 560)) : drag.startSizes.left,
        right: drag.pane === 'right' ? clamp(drag.startSizes.right - (event.clientX - drag.startX), 280, Math.min(window.innerWidth * 0.4, 520)) : drag.startSizes.right,
        bottom: drag.pane === 'bottom' ? clamp(drag.startSizes.bottom - (event.clientY - drag.startY), 160, Math.min(window.innerHeight * 0.45, 420)) : drag.startSizes.bottom
      })
    }

    function stopDrag() {
      if (!dragRef.current) {
        return
      }

      dragRef.current = null
      document.body.style.removeProperty('cursor')
      document.body.style.removeProperty('user-select')
    }

    window.addEventListener('mousemove', onPointerMove)
    window.addEventListener('mouseup', stopDrag)

    return () => {
      window.removeEventListener('mousemove', onPointerMove)
      window.removeEventListener('mouseup', stopDrag)
      stopDrag()
    }
  }, [])

  function startResize(pane: PaneKey, event: ReactMouseEvent<HTMLDivElement>) {
    event.preventDefault()
    dragRef.current = {
      pane,
      startX: event.clientX,
      startY: event.clientY,
      startSizes: sizes
    }
    document.body.style.cursor = pane === 'bottom' ? 'row-resize' : 'col-resize'
    document.body.style.userSelect = 'none'
  }

  return {
    sizes,
    startResize
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}
