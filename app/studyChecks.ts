export type Step = { id: string; prompt: string; answer: string }
export type Chapter = { id: string; name: string; steps: Step[] }
export type StudyList = {
  key: string
  family: string
  version: number
  title: string
  source: string
  aircraft: string
  chapters: Chapter[]
  status: 'draft' | 'published' | 'withdrawn'
  reviewed?: number
  withdrawn?: number
  basedOn?: string
}
export const checkId = (id: string) => 'check/' + id
const has = (s: unknown, length: number) =>
  typeof s === 'string' && s.length <= length && !!s.trim() && !/[\x00-\x1f]/.test(s)
const text = (s: unknown, n: number) => typeof s === 'string' && s.length <= n && !/[\x00-\x1f]/.test(s)
const time = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v > 0 && v <= 8.64e15
export const allSteps = (v: StudyList) => v.chapters.flatMap((c) => c.steps)
export function validStudyList(v: StudyList) {
  if (
    !v ||
    !has(v.key, 120) ||
    !has(v.family, 120) ||
    !Number.isInteger(v.version) ||
    v.version < 1 ||
    v.version > 9999 ||
    !has(v.title, 100) ||
    !text(v.aircraft, 80) ||
    !text(v.source, 180) ||
    !['draft', 'published', 'withdrawn'].includes(v.status) ||
    (v.basedOn !== undefined && !has(v.basedOn, 120)) ||
    !Array.isArray(v.chapters) ||
    !v.chapters.length ||
    v.chapters.length > 18
  )
    return false
  const ids = new Set<string>()
  for (const c of v.chapters) {
    if (
      !c ||
      !has(c.id, 120) ||
      ids.has(c.id) ||
      !text(c.name, 80) ||
      !Array.isArray(c.steps) ||
      !c.steps.length ||
      c.steps.length > 40
    )
      return false
    ids.add(c.id)
    for (const step of c.steps) {
      if (!step || !has(step.id, 120) || ids.has(step.id) || !text(step.prompt, 160) || !text(step.answer, 160))
        return false
      ids.add(step.id)
    }
  }
  if (ids.size - v.chapters.length > 160) return false
  if (v.status === 'draft') return v.reviewed === undefined && v.withdrawn === undefined
  return (
    time(v.reviewed) &&
    !incomplete(v) &&
    (v.status === 'published' ? v.withdrawn === undefined : time(v.withdrawn) && v.withdrawn! >= v.reviewed!)
  )
}
export function incomplete(d: StudyList) {
  if (!d.source.trim() || !d.aircraft.trim()) return 'Enter the source and aircraft or study subject.'
  if (
    !d.title.trim() ||
    d.chapters.some((c) => !c.name.trim() || c.steps.some((s) => !s.prompt.trim() || !s.answer.trim()))
  )
    return 'Complete every section, item and response.'
  return ''
}
export function blankStep(prompt = '', answer = ''): Step {
  return { id: crypto.randomUUID(), prompt, answer }
}
export function blankChapter(name = 'New section', steps = [blankStep()]): Chapter {
  return { id: crypto.randomUUID(), name, steps }
}
export function template(example = false): StudyList {
  const key = crypto.randomUUID()
  return {
    key,
    family: key,
    version: 1,
    status: 'draft',
    title: example ? 'Route study' : 'My checklist',
    aircraft: 'General study',
    source: example ? 'Skyfoil classroom example · v1' : '',
    chapters: example
      ? [
          blankChapter('Directory', [
            blankStep('Airport identifiers', 'Compare with the directory'),
            blankStep('Publication cycle', 'Read the effective dates'),
          ]),
          blankChapter('Debrief', [blankStep('Unanswered questions', 'Record in personal notes')]),
        ]
      : [blankChapter()],
  }
}
export function moveItem<T>(items: T[], i: number, step: number) {
  const out = items.slice()
  if (
    !Number.isInteger(i) ||
    i < 0 ||
    i >= out.length ||
    !Number.isInteger(step) ||
    i + step < 0 ||
    i + step >= out.length
  )
    return out
  out.splice(i + step, 0, ...out.splice(i, 1))
  return out
}
export function editCopy(list: StudyList, items: StudyList[]) {
  if (list.status === 'draft') throw Error('Continue editing the draft.')
  const { reviewed: _r, withdrawn: _w, ...base } = list
  const copy = {
    ...structuredClone(base),
    key: crypto.randomUUID(),
    basedOn: list.key,
    status: 'draft' as const,
  }
  copy.version =
    Math.max(list.version, ...items.filter((v) => v.family === list.family).map((v) => v.version)) + 1
  return copy
}
export function publishLocal(draft: StudyList, checked: Set<string>, now = Date.now()): StudyList {
  if (
    draft.status !== 'draft' ||
    !validStudyList(draft) ||
    incomplete(draft) ||
    allSteps(draft).some((v) => !checked.has(v.id))
  )
    throw Error('Review every item and its source before publishing locally.')
  return { ...structuredClone(draft), status: 'published', reviewed: now }
}
export function withdraw(list: StudyList, now = Date.now()): StudyList {
  if (list.status !== 'published' || !validStudyList(list) || now < list.reviewed!)
    throw Error('Only a reviewed local version can be withdrawn. Check the clock.')
  return { ...list, status: 'withdrawn', withdrawn: now }
}
