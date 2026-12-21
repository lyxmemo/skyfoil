export function csvValue(value: string | number | null) {
  if (typeof value === 'number') return String(value)
  const text = String(value ?? '')
  // A literal apostrophe also gets escaped to keep round trips lossless.
  return '"' + (/^(?:'|\s*[=+\-@＝＋－＠]|\t|\r|\n)/.test(text) ? "'" : '') + text.replaceAll('"', '""') + '"'
}
