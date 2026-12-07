import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isLegacySyncedDoc,
  isUserPersonalNote,
  mergeWeeklyNotebook,
} from '../scripts/sync-weekly-notes.mjs';

const makeDoc = (id, path, { course = '面向对象程序设计', date = null, taskId = null, markdown = '# Note' } = {}) => ({
  id,
  course,
  path,
  date,
  taskId,
  markdown,
});

test('legacy cleanup sweeps old daily notes, outlines, and indexes while strictly preserving personal notes', () => {
  const personal = makeDoc('note-0123456789abcdef0123456789abcdef', '个人笔记/面向对象程序设计/错题-89abcdef.md', {
    date: '2026-12-06',
    markdown: '# 我的错题本',
  });
  const oldDaily = makeDoc('01-2026-12-06', '01 面向对象程序设计/知识点讲解/每日讲义/2026-12-06.md', {
    date: '2026-12-06',
    taskId: 'final-review-2026-12-06-oop',
    markdown: '# 旧每日讲义',
  });
  const oldOutline = makeDoc('01-chapter-outline', '01 面向对象程序设计/逐章知识点与掌握要求.md', {
    markdown: '# 旧逐章要求',
  });
  const oldIndex = makeDoc('01-index', '01 面向对象程序设计/知识点索引.md', {
    markdown: '# 旧索引',
  });
  const coreOld = makeDoc('01-exam-bank', '01 面向对象程序设计/期末考点库.md', {
    markdown: '# 旧版考点库',
  });
  const coreFresh = makeDoc('01-exam-bank', '01 面向对象程序设计/期末考点库.md', {
    markdown: '# 新版考点库',
  });
  const week1 = makeDoc('01-2026-12-08', '01 面向对象程序设计/知识点讲解/每日讲义/2026-12-08.md', {
    date: '2026-12-08',
    taskId: 'final-review-2026-12-08-oop-m1a',
    markdown: '# 12/08 OOP 精讲',
  });

  assert.equal(isUserPersonalNote(personal), true);
  assert.equal(isLegacySyncedDoc(personal), false);
  assert.equal(isLegacySyncedDoc(oldDaily), true);
  assert.equal(isLegacySyncedDoc(oldOutline), true);
  assert.equal(isLegacySyncedDoc(oldIndex), true);

  const merged = mergeWeeklyNotebook(
    [personal, oldDaily, oldOutline, oldIndex, coreOld],
    [coreFresh],
    [week1],
    { cleanLegacy: true, revision: 5 }
  );

  assert.equal(merged.removed.length, 3);
  assert.equal(merged.keptPersonal.length, 1);
  assert.deepEqual(
    merged.documents.map(d => d.id),
    [personal.id, '01-exam-bank', '01-2026-12-08']
  );
  assert.equal(merged.documents.find(d => d.id === '01-exam-bank').markdown, '# 新版考点库');
  assert.ok(merged.payloadBytes > 0 && merged.headroomBytes > 1000000);
});

test('mergeWeeklyNotebook enforces the 1 MiB Worker payload cap', () => {
  const huge = makeDoc('01-2026-12-08', '01 面向对象程序设计/知识点讲解/每日讲义/2026-12-08.md', {
    date: '2026-12-08',
    taskId: 'final-review-2026-12-08-oop-m1a',
    markdown: '# Big\n' + 'x'.repeat(1024 * 1024),
  });
  assert.throws(
    () => mergeWeeklyNotebook([], [], [huge], { cleanLegacy: true, revision: 0 }),
    /超过线上 1 MiB/
  );
});
