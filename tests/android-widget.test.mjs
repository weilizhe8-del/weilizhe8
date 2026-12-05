import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const script = readFileSync(new URL('../android/app/src/main/res/raw/widget_snapshot.js', import.meta.url), 'utf8');
const site = 'https://weilizhe8.com';
class TestDate extends Date {
  constructor(...args) { super(...(args.length ? args : [2026, 11, 31, 23, 45])); }
}
function snapshot({ plans = [], status = '账号已同步 · 23:45', verified = false, origin = site, path = '/' } = {}) {
  const result = vm.runInNewContext(script + '(' + verified + ')', {
    location: { origin, pathname: path },
    document: { getElementById: () => ({ textContent: status }) },
    personalPlans: plans, done: new Set(['final-review-1']), Set, Date: TestDate,
  });
  return JSON.parse(JSON.stringify(result));
}
const template = { type: 'plan', date: '2026-12-31', title: '离散 · 复习错题', brief: '个人笔记' };

test('小组件仅导出复习标题、日期和完成状态，跨年按本地日期取数', () => {
  const tasks = [
    { ...template, id: 'final-review-1' },
    { ...template, id: 'a', source: '2026秋期末复习计划', date: '2027-02-14' },
    { ...template, id: 'final-review-old', date: '2026-12-30' },
    { ...template, id: 'final-review-future', date: '2027-02-15' },
    { ...template, id: 'other', source: '个人安排' },
    { ...template, id: 'final-review-quiz', type: 'quiz' },
  ];
  assert.deepEqual(snapshot({ plans: tasks }), {
    from: '2026-12-31', through: '2027-02-14',
    tasks: [
      { date: '2026-12-31', title: template.title, done: true },
      { date: '2027-02-14', title: template.title, done: false },
    ],
  });
});

test('首次同步前保留既有快照，已核实的页面可反映刚勾选的本地变更', () => {
  assert.equal(snapshot({ status: '正在检查账号同步…' }), null);
  assert.deepEqual(snapshot({ status: '已保存到本机，等待同步…', verified: true }).tasks, []);
  assert.equal(snapshot({ status: '登录已过期，请刷新页面重新登录。', verified: true }), 'sign-in');
});

test('认证页及其他来源不读取个人安排', () => {
  assert.equal(snapshot({ origin: 'https://cool-dawn-efca.cloudflareaccess.com' }), null);
  assert.equal(snapshot({ path: '/cdn-cgi/access/logout' }), null);
});
