import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  validStudyList,
  template,
  allSteps,
  incomplete,
  checkId,
  moveItem,
  publishLocal,
  withdraw,
  editCopy,
} from '../app/studyChecks'
import { validItem } from '../app/library'
test('AC05: template copies are independent, reviewed versions are snapshots, withdrawal preserves content', () => {
  const draft = template(true),
    other = template(true)
  assert.notEqual(draft.key, other.key)
  assert.ok(validItem(checkId(draft.key), draft))
  assert.throws(() => publishLocal(draft, new Set()))
  const marks = new Set(allSteps(draft).map((s) => s.id))
  const release = publishLocal(draft, marks, 1000)
  assert.ok(validStudyList(release))
  assert.equal(release.status, 'published')
  assert.throws(() => publishLocal(release, marks))
  const second = editCopy(release, [release])
  assert.equal(second.version, 2)
  assert.equal(second.status, 'draft')
  assert.equal(second.basedOn, draft.key)
  assert.ok(validStudyList(second))
  second.chapters[0].steps[0].answer = 'Test'
  draft.chapters[0].steps[0].answer = 'Changed'
  assert.equal(release.chapters[0].steps[0].answer, other.chapters[0].steps[0].answer)
  const retired = withdraw(release, 1200)
  assert.ok(validStudyList(retired))
  assert.deepEqual(retired.chapters, release.chapters)
  assert.throws(() => withdraw(retired))
  assert.equal(release.status, 'published')
})
test('AC05: reorder bounds, missing responses, duplicate items, impossible review dates', () => {
  const d = template()
  assert.ok(incomplete(d))
  assert.ok(validStudyList(d))
  assert.throws(() => publishLocal(d, new Set(allSteps(d).map((s) => s.id))))
  const v = template(true)
  assert.equal(validStudyList({ ...v, status: 'published' }), false)
  assert.equal(validStudyList({ ...v, chapters: [v.chapters[0], v.chapters[0]] }), false)
  assert.equal(validStudyList({ ...v, source: '', reviewed: 1000, status: 'published' }), false)
  assert.equal(validStudyList({ ...v, status: 'withdrawn', reviewed: 1000, withdrawn: 500 }), false)
  const order = [1, 2, 3]
  assert.deepEqual(moveItem(order, 0, -1), order)
  assert.deepEqual(moveItem(order, 0, 1), [2, 1, 3])
  assert.deepEqual(moveItem(order, 2, -2), [3, 1, 2])
  assert.deepEqual(order, [1, 2, 3])
})
