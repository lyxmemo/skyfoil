import { useEffect, useRef, type CSSProperties } from 'react'
import { loadTile } from './pages/sheetData'
import { pages } from './hosting'

type Props = { src: string; style: CSSProperties; onError: () => void }
export function SheetImage({ src, style, onError }: Props) {
  const output = useRef<HTMLSpanElement>(null)
  const offline = useRef(onError)
  offline.current = onError
  const compose = pages && src.endsWith('#2612')
  useEffect(() => {
    if (!compose) return
    let mounted = true
    const target = output.current!
    loadTile(src)
      .then((image) => {
        if (!mounted) return
        image.setAttribute('aria-hidden', 'true')
        image.draggable = false
        image.style.width = '100%'
        image.style.height = '100%'
        image.style.display = 'block'
        image.style.inset = '0'
        target.replaceChildren(image)
      })
      .catch(() => {
        if (mounted) offline.current()
      })
    return () => {
      mounted = false
      target.replaceChildren()
    }
  }, [src, compose])
  return compose ? (
    <span aria-hidden="true" ref={output} style={{ ...style, position: 'absolute', pointerEvents: 'none' }} />
  ) : (
    <img src={src} style={style} draggable={false} decoding="async" alt="" onError={onError} />
  )
}
