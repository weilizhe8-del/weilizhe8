import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createNotebookStore} from '../src/lib/notebook-store.js';

const algebra = {id:'algebra', course:'离散数学', path:'离散数学/代数.md', date:null, taskId:'review-algebra', markdown:'# 代数'};
const tree = {id:'tree', course:'数据结构', path:'数据结构/树.md', date:null, taskId:null, markdown:'# 树'};

function service(t, initial) {
  const server = {snapshot:{revision:1, documents:initial}, puts:0};
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/desk/v1/notebook');
    assert.equal(options.credentials, 'same-origin');
    if (options.method !== 'PUT') return Response.json(server.snapshot);
    server.puts++;
    server.beforePut?.();
    const update = JSON.parse(options.body);
    if (update.revision !== server.snapshot.revision) return Response.json({conflict:true}, {status:409});
    server.snapshot = {revision: update.revision + 1, documents:update.documents};
    return Response.json({revision:server.snapshot.revision});
  });
  return server;
}

test('保存时合并刚刚在其他设备更新的另一篇笔记', async t => {
  const server = service(t, [algebra, tree]);
  const otherChange = {...tree, markdown:'# 树\n\n中序遍历'};
  server.beforePut = () => {
    delete server.beforePut;
    server.snapshot = {revision:2, documents:[algebra, otherChange]};
  };
  const revised = {...algebra, markdown:'# 集合与代数'};
  const result = await createNotebookStore().save({original:algebra, document:revised});
  assert.deepEqual(result, {revision:3, documents:[revised, otherChange]});
  assert.deepEqual(server.snapshot, result);
  assert.equal(server.puts, 2);
});

test('同篇笔记同时被编辑或删除时报告冲突，保留服务器版本', async t => {
  const server = service(t, [algebra]);
  const concurrent = {...algebra, markdown:'# 其他设备稿'};
  server.beforePut = () => {
    delete server.beforePut;
    server.snapshot = {revision:2, documents:[concurrent]};
  };
  const draft = {original:algebra, document:{...algebra, markdown:'# 当前草稿'}};
  const store = createNotebookStore();
  await assert.rejects(store.save(draft), {code:'conflict'});
  assert.deepEqual(server.snapshot.documents, [concurrent]);
  server.snapshot = {revision:3, documents:[]};
  await assert.rejects(store.save(draft), {code:'conflict'});
  assert.equal(server.puts, 1);
});

test('新建可重试，重复的已提交请求不会产生多篇或新版本', async t => {
  const server = service(t, [algebra]);
  const store = createNotebookStore();
  const result = await store.save({original:null, document:tree});
  assert.deepEqual(await store.save({original:null, document:tree}), result);
  assert.equal(server.puts, 1);
});

test('删除保留其他设备更新的笔记，重复删除不写新版本', async t => {
  const server = service(t, [algebra, tree]);
  const changed = {...tree, markdown:'# 树的遍历'};
  server.beforePut = () => {
    delete server.beforePut;
    server.snapshot = {revision:2, documents:[algebra, changed]};
  };
  const store = createNotebookStore();
  const result = await store.remove({original:algebra});
  assert.deepEqual(result, {revision:3, documents:[changed]});
  assert.deepEqual(await store.remove({original:algebra}), result);
  assert.equal(server.puts, 2);
});

test('删除有更新的笔记时保留新版本', async t => {
  const revised = {...algebra, markdown:'# 来自另一设备的补充'};
  const server = service(t, [revised]);
  await assert.rejects(createNotebookStore().remove({original:algebra}), {code:'conflict'});
  assert.deepEqual(server.snapshot.documents, [revised]);
  assert.equal(server.puts, 0);
});

test('校验稳定链接、事项归属、路径和多字节容量', async t => {
  const server = service(t, [algebra]);
  const store = createNotebookStore();
  for (const change of [{id:'grade'}, {path:'新目录/代数.md'}, {taskId:null}]) {
    await assert.rejects(store.save({original:algebra, document:{...algebra, ...change}}), {code:'invalid'});
  }
  await assert.rejects(store.save({original:null, document:{...tree, path:algebra.path}}), {code:'invalid'});
  await assert.rejects(store.save({original:null, document:{...tree, markdown:'复'.repeat(350000)}}), {code:'size'});
  assert.equal(server.puts, 0);
});

test('账号过期和非 JSON 的服务错误分别报告，正式模式不读取预览文档', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('', {status:401}));
  const store = createNotebookStore({preview:false, seed:() => assert.fail('线上不应读示例')});
  await assert.rejects(store.load(), {code:'auth'});
  fetch.mock.mockImplementation(async () => new Response('<html></html>'));
  await assert.rejects(store.load(), {code:'network'});
});
