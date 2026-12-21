// Vector components are velocity *towards* east and north, in knots.
export function trackSpeed(course: number, tas: number, u: number, v: number) {
  if (![course, tas, u, v].every(Number.isFinite) || tas <= 0) return
  const a = (course * Math.PI) / 180
  const tail = u * Math.sin(a) + v * Math.cos(a)
  const cross = u * Math.cos(a) - v * Math.sin(a)
  if (Math.abs(cross) >= tas) return
  const gs = Math.sqrt(tas * tas - cross * cross) + tail
  if (gs < 1) return
  return { gs, tail, cross }
}
