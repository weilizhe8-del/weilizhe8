import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyDesk, mergeDesk } from '../public/desk-merge.js';
import { replaceFinalReviewPlans } from '../scripts/sync-final-review-plans.mjs';

const task = (id, title = id) => ({ id, title, type: 'deadline', date: null, courses: [] });
const desk = (fields = {}) => ({ ...structuredClone(emptyDesk), ...fields });

test('independent course checks merge by week and derive the parent completion flag', () => {
  const week=(id,mips,oop)=>({...task(id),type:'plan',submissionChecks:{mips,oop}});
  const next=week('next',false,false);
  const state=(mips,oop)=>desk({plans:[week('friday',mips,oop),next],done:mips && oop?['friday']:[]});
  assert.deepEqual(mergeDesk(state(false,false),state(true,false),state(false,true)),
    {data:state(true,true),conflicts:[]});
  assert.deepEqual(mergeDesk(state(true,true),state(false,true),state(true,false)),
    {data:state(false,false),conflicts:[]});
});

test('first sync preserves existing homework even if the other device opened first', () => {
  const old = desk({ plans: [task('hw')], homePlatforms: ['https://example.com/'] });
  for (const [local, remote] of [[old, emptyDesk], [emptyDesk, old]]) {
    assert.deepEqual(mergeDesk(emptyDesk, local, remote), { data: old, conflicts: [] });
  }
});

test('independent offline changes to homework and platform order combine', () => {
  const base = desk({ plans: [task('one')], homePlatforms: ['https://a.test/', 'https://b.test/'] });
  const local = { ...base, plans: [...base.plans, task('two')] };
  const remote = { ...base, homePlatforms: [...base.homePlatforms].reverse() };
  assert.deepEqual(mergeDesk(base, local, remote), { data: { ...local, homePlatforms: remote.homePlatforms }, conflicts: [] });
});

test('task deletion propagates, and simultaneous edits can be recovered by choosing either version', () => {
  const base = desk({ plans: [task('one')], notes: [['one', 'old']] });
  assert.deepEqual(mergeDesk(base, emptyDesk, base), { data: emptyDesk, conflicts: [] });
  const remote = { ...base, notes: [['one', 'new']] };
  assert.deepEqual(mergeDesk(base, emptyDesk, remote, 'local'), { data: emptyDesk, conflicts: ['task:one'] });
  assert.deepEqual(mergeDesk(base, emptyDesk, remote, 'remote'), { data: remote, conflicts: ['task:one'] });
});

test('an explicitly empty home platform list stays empty', () => {
  const pinned = desk({ homePlatforms: ['https://example.com/'] });
  const unpinned = desk({ homePlatforms: [] });
  assert.deepEqual(mergeDesk(pinned, pinned, unpinned), { data: unpinned, conflicts: [] });
});

test('replacing final review plans removes only old review tasks and dangling metadata while preserving noteRef', () => {
  const oldReview = { id: 'final-review-2026-12-05-oop', title: '旧计划', type: 'plan', date: '2026-12-05', courses: [11], source: '期末复习' };
  const oldBySource = { id: 'plan-old-rev', title: '旧复习', type: 'plan', date: '2026-12-06', courses: [3], source: '期末考点均摊' };
  const keepDeadline = { id: 'hw-eng', title: '英语初稿', type: 'deadline', date: '2026-12-13', courses: [10], source: 'Canvas' };
  const keepPersonal = { id: 'plan-gym', title: '体测', type: 'plan', date: '2026-12-10', courses: [12], source: '个人安排' };
  const current = desk({
    plans: [oldReview, oldBySource, keepDeadline, keepPersonal],
    done: [oldReview.id, keepDeadline.id],
    notes: [[oldReview.id, 'old note'], [keepDeadline.id, 'keep note']],
    links: [[oldBySource.id, 'https://example.com/old'], [keepDeadline.id, 'https://example.com/hw']],
    requirements: [[oldReview.id, 'https://example.com/req']],
    timeChanges: { [oldReview.id]: { date: '2026-12-05', time: '09:00', endTime: '10:00' }, [keepPersonal.id]: { date: '2026-12-10', time: '14:00', endTime: '15:00' } },
  });
  const replacement = [
    { id: 'final-review-2026-12-08-oop-m1a', title: '【OOP】模块1上', type: 'plan', date: '2026-12-08', time: '', courses: [11], project: '', source: '期末考点均摊', brief: '指针', noteRef: '01-exam-bank/nb-heading-模块-1' },
  ];
  const { data, removed, kept, added } = replaceFinalReviewPlans(current, replacement);
  assert.equal(removed.length, 2);
  assert.equal(kept.length, 2);
  assert.equal(added.length, 1);
  assert.deepEqual(data.plans.map(p => p.id), ['hw-eng', 'plan-gym', 'final-review-2026-12-08-oop-m1a']);
  assert.equal(data.plans[2].noteRef, '01-exam-bank/nb-heading-模块-1');
  assert.deepEqual(data.done, ['hw-eng']);
  assert.deepEqual(data.notes, [['hw-eng', 'keep note']]);
  assert.deepEqual(data.links, [['hw-eng', 'https://example.com/hw']]);
  assert.deepEqual(data.requirements, []);
  assert.deepEqual(Object.keys(data.timeChanges), ['plan-gym']);
  assert.deepEqual(mergeDesk(emptyDesk, data, emptyDesk), { data, conflicts: [] });
});
