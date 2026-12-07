import {validNotebookUpdate} from '../../worker/notebook.js';

const endpoint = '/api/desk/v1/notebook';
const dbName = 'kejian-notebook-preview';
const maxBytes = 1024 * 1024; // Same request limit as the notebook Worker.
const fields = ['id', 'course', 'path', 'date', 'taskId', 'markdown'];

function failure(code, message) {
  return Object.assign(new Error(message), {code});
}

function assertSnapshot(snapshot) {
  if (!validNotebookUpdate(snapshot)) throw failure('data', '笔记库的数据格式异常，请重新读取。');
  return snapshot;
}

function sameNote(a, b) {
  return a && b ? fields.every(field => a[field] === b[field]) : !a && !b;
}

function removeNote(snapshot, original) {
  if (!validNotebookUpdate({revision: 0, documents: [original]})) {
    throw failure('invalid', '请打开要删除的笔记后再试。');
  }
  const existing = snapshot.documents.find(note => note.id === original.id);
  if (!existing) return snapshot;
  if (!sameNote(existing, original)) {
    throw failure('conflict', '这篇笔记已在其他窗口修改。请打开最新版，核对后再删除。');
  }
  return {revision: snapshot.revision + 1, documents: snapshot.documents.filter(note => note.id !== original.id)};
}

function mergeNote(snapshot, original, document) {
  if (!validNotebookUpdate({revision: 0, documents: [document]})) {
    throw failure('invalid', '请检查课程、笔记路径和正文后重新保存。');
  }
  if (original && ['id', 'path', 'taskId'].some(field => original[field] !== document[field])) {
    throw failure('invalid', '编辑原笔记时需保留其路径和关联安排。');
  }
  const index = snapshot.documents.findIndex(note => note.id === document.id);
  const existing = snapshot.documents[index];
  // A previous PUT may have succeeded even though its response was lost.
  if (sameNote(existing, document)) return snapshot;
  if (!sameNote(existing, original)) {
    throw failure('conflict', '另一处已修改这篇笔记。请保留草稿，查看最新版或另存副本。');
  }
  const documents = snapshot.documents.slice();
  if (index < 0) documents.push(document);
  else documents[index] = document;
  const update = {revision: snapshot.revision, documents};
  if (!validNotebookUpdate(update)) throw failure('invalid', '笔记路径或关联安排已被其他笔记使用。');
  if (new TextEncoder().encode(JSON.stringify(update)).byteLength > maxBytes) {
    throw failure('size', '笔记库已超过 1 MiB，请精简正文后再保存。');
  }
  return {revision: snapshot.revision + 1, documents};
}

async function cloudRequest(update) {
  const options = {credentials: 'same-origin', cache: 'no-store', redirect: 'manual'};
  if (update) Object.assign(options, {
    method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(update),
  });
  let response;
  try {
    response = await fetch(endpoint, options);
  } catch {
    throw failure('network', '笔记服务暂时连不上，请检查网络后重试。');
  }
  if (response.type === 'opaqueredirect' || response.redirected || [401, 403].includes(response.status)) {
    throw failure('auth', '工作台登录已失效，请重新登录后再试。');
  }
  if (update && response.status === 409) return null;
  if (response.status === 413 || response.status === 422) {
    throw failure('invalid', '笔记库格式或容量超出服务限制，请检查后重试。');
  }
  if (!response.ok || !response.headers.get('Content-Type')?.includes('application/json')) {
    throw failure('network', '笔记服务暂时无法访问，请稍后重试。');
  }
  try {
    return await response.json();
  } catch {
    throw failure('data', '笔记服务返回了不完整的数据，请重试。');
  }
}

function openPreview() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('notebook');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// The merge and the write run in the same IndexedDB transaction across tabs.
function transact(db, change) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('notebook', change ? 'readwrite' : 'readonly');
    const store = tx.objectStore('notebook');
    const read = store.get('snapshot');
    let result, problem;
    read.onsuccess = () => {
      try {
        const snapshot = read.result === undefined ? undefined : assertSnapshot(read.result);
        result = change ? change(snapshot) : snapshot;
        if (change && result !== snapshot) store.put(result, 'snapshot');
      } catch (error) {
        problem = error;
        tx.abort();
      }
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(problem || tx.error);
  });
}

export function createNotebookStore({preview = false, seed = []} = {}) {
  const actions = (load, commit) => ({
    load,
    save: ({original, document}) => commit(snapshot => mergeNote(snapshot, original, document)),
    remove: ({original}) => commit(snapshot => removeNote(snapshot, original)),
  });
  if (preview) {
    async function local(change) {
      let db;
      try {
        db = await openPreview();
        const snapshot = await transact(db);
        if (snapshot && !change) return snapshot;
        const initial = snapshot || assertSnapshot({
          revision: 0, documents: typeof seed === 'function' ? await seed() : seed,
        });
        // Another tab can initialize or edit the notebook while the seed loads.
        return await transact(db, latest => change ? change(latest || initial) : latest || initial);
      } catch (error) {
        if (typeof error?.code === 'string') throw error;
        throw failure('storage', '无法读写本机笔记存储，请检查设备空间和浏览器存储权限。');
      } finally {
        db?.close();
      }
    }
    return actions(() => local(), local);
  }
  const load = async () => assertSnapshot(await cloudRequest());
  async function commit(change) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const latest = await load();
      const next = change(latest);
      if (next === latest) return latest;
      const result = await cloudRequest({revision: latest.revision, documents: next.documents});
      if (result === null) continue;
      if (result.revision !== next.revision) throw failure('data', '未能核实保存结果，请重试。');
      return next;
    }
    throw failure('conflict', '笔记库正在其他窗口更新，请稍后重试。');
  }
  return actions(load, commit);
}
