// The first Markdown heading doubles as the editable title. Keep an imported
// document's prefix, line endings and relative-link path intact on a round trip.
function splitDocument(doc) {
  const markdown = doc?.markdown || '';
  const heading = /^(\uFEFF?(?:[ \t]*\r?\n)*)#([ \t]+)([^\r\n]*)(\r?\n(?:\r?\n)?)?/.exec(markdown);
  const title = heading ? heading[3] : doc?.path.split('/').pop().replace(/\.md$/i, '') || '';
  const body = markdown.slice(heading?.[0].length || 0);
  return {title, body, heading};
}

function joinDocument(original, title, body) {
  const old = splitDocument(original);
  const newline = original?.markdown.includes('\r\n') ? '\r\n' : '\n';
  const content = old.body.replace(/\r\n?/g, '\n') === body ? old.body : body.replace(/\n/g, newline);
  if (original && title === old.title.trim()) {
    const missingGap = old.heading && !old.heading[4] && content ? newline + newline : '';
    return (old.heading?.[0] || '') + missingGap + content;
  }
  if (old.heading) {
    const [, prefix, space, , gap] = old.heading;
    return prefix + '#' + space + title + (gap || (content ? newline + newline : '')) + content;
  }
  return '# ' + title + (content ? newline + newline + content : '');
}

function part(value) {
  return value.replace(/[\\/:%?#\u0000-\u001f]/g, ' ').trim().slice(0, 70).trim() || '笔记';
}

function newId() {
  return 'note-' + Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
}

function today() {
  return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
}

export function createNotebookEditor({el, preview, store, ready, onSave, onRemove}) {
  const dialog = el('editor');
  const form = el('editor-form');
  const title = el('editor-title'), course = el('editor-course'), body = el('editor-body');
  const prefix = 'kejian.notebook.draft.v1.' + (preview ? 'preview.' : 'account.');
  let session;
  let draftTimer;
  let saving = false;
  let previewVersion = 0;

  function read(key) {
    try { return JSON.parse(sessionStorage.getItem(prefix + key)); } catch { return null; }
  }
  function clear(key) {
    try { sessionStorage.removeItem(prefix + key); } catch { /* Storage can be unavailable. */ }
  }
  function fields() {
    return {title:title.value, course:course.value, body:body.value};
  }
  function dirty() {
    return session && Object.entries(fields()).some(([key, value]) => value !== session.initial[key]);
  }
  function writeDraft() {
    clearTimeout(draftTimer);
    if (!session) return true;
    if (!dirty()) {
      clear(session.key);
      clear('active');
      return true;
    }
    try {
      sessionStorage.setItem(prefix + session.key, JSON.stringify({
        original:session.original, id:session.id, date:session.date, initial:session.initial, fields:fields()
      }));
      sessionStorage.setItem(prefix + 'active', JSON.stringify({key:session.key, route:session.route}));
      return true;
    } catch {
      el('editor-status').textContent = '浏览器暂时无法保留草稿，请先保存或复制正文。';
      return false;
    }
  }
  function changeMode(showPreview) {
    ++previewVersion;
    el('editor-fields').hidden = showPreview;
    el('editor-output').hidden = !showPreview;
    el('editor-preview').setAttribute('aria-pressed', String(showPreview));
    el('editor-write').setAttribute('aria-pressed', String(!showPreview));
  }
  function documentFor(copy = false) {
    const original = session.original;
    const id = copy ? (session.copyId ||= newId()) : session.id;
    const name = title.value.trim(), subject = course.value.trim();
    const directory = copy && original ? original.path.split('/').slice(0,-1).join('/') : '个人笔记/' + part(subject);
    const path = (directory ? directory + '/' : '') + part(name) + '-' + id.slice(-8) + '.md';
    return {
      id, course:subject, path:!copy && original ? original.path : path,
      date:original && !copy ? original.date : session.date,
      taskId:!copy && original ? original.taskId : null,
      markdown:joinDocument(original, name || '无标题', body.value),
    };
  }
  async function previewText() {
    changeMode(true);
    const version = previewVersion;
    const doc = documentFor();
    const output = el('editor-output');
    output.textContent = '正在生成预览…';
    try {
      const [{renderNotebookMarkdown}, docs] = await Promise.all([
        import('./notebook-markdown.js'), ready().catch(() => [])
      ]);
      if (!dialog.open || version !== previewVersion) return;
      const rendered = renderNotebookMarkdown(doc, [...docs.filter(d => d.id !== doc.id), doc]);
      // A modal preview and the open article can contain the same headings.
      for (const element of rendered.fragment.querySelectorAll('[id]')) element.removeAttribute('id');
      output.replaceChildren(rendered.fragment);
    } catch {
      if (version === previewVersion) output.textContent = '预览暂时无法生成，正文草稿仍可编辑。';
    }
  }
  function controlsLocked(locked) {
    for (const control of form.querySelectorAll('button,input,textarea')) control.disabled = locked;
  }
  function open(original, defaultCourse = '', restored = null) {
    if (dialog.open) return;
    const key = original?.id || 'new';
    const draft = restored || read(key);
    const hasDraft = draft?.fields && draft.initial && draft.id && (draft.original?.id || 'new') === key;
    const source = hasDraft ? draft.original : original;
    const split = splitDocument(source);
    const initial = hasDraft ? draft.initial : {
      title:split.title, course:source?.course || defaultCourse || '', body:split.body.replace(/\r\n?/g, '\n')
    };
    session = {key, original:source, initial, route:location.hash, id:hasDraft ? draft.id : source?.id || newId(), date:hasDraft ? draft.date : today()};
    const values = hasDraft ? draft.fields : initial;
    title.value = values.title;
    course.value = values.course;
    body.value = values.body;
    el('editor-heading').textContent = source ? '编辑笔记' : '新建笔记';
    el('editor-copy').hidden = true;
    el('editor-delete').hidden = !source;
    el('editor-status').textContent = hasDraft ? '已恢复此标签页的草稿。' : '';
    controlsLocked(false);
    changeMode(false);
    dialog.showModal();
    (source ? body : title).focus({preventScroll:true});
    void ready().then(docs => {
      el('course-options').replaceChildren(...[...new Set(docs.map(d => d.course))]
        .sort((a,b) => a.localeCompare(b, 'zh-CN')).map(name => new Option(name, name)));
    }, () => {});
  }
  function close() {
    clearTimeout(draftTimer);
    ++previewVersion;
    if (dialog.open) dialog.close();
    session = undefined;
    form.reset();
    el('editor-output').replaceChildren();
  }
  function cancel() {
    if (saving || !session || (dirty() && !confirm('放弃这次尚未保存的修改？'))) return;
    clear(session.key);
    clear('active');
    close();
  }
  async function save(copy = false) {
    if (saving || !session) return;
    for (const control of [title, course]) {
      if (control.value.trim() && control.validity.valid) continue;
      changeMode(false);
      el('editor-status').textContent = control === title ? '请填写笔记标题。' : '请填写所属课程。';
      control.focus();
      return;
    }
    const editing = session;
    const doc = documentFor(copy);
    writeDraft();
    saving = true;
    controlsLocked(true);
    el('editor-status').textContent = '正在保存…';
    try {
      const snapshot = await store.save({original:copy ? null : editing.original, document:doc});
      clear(editing.key);
      clear('active');
      close();
      await onSave(snapshot, doc.id, editing.route);
    } catch (error) {
      if (session !== editing) return;
      el('editor-copy').hidden = error.code !== 'conflict';
      el('editor-status').textContent = error.code === 'conflict'
        ? '这篇笔记已在别处修改。可将手上的内容另存副本，再对照原文。'
        : error.message || '保存失败，可以重试。';
    } finally {
      controlsLocked(false);
      saving = false;
    }
  }
  async function remove() {
    if (saving || !session?.original) return;
    const editing = session;
    const name = splitDocument(editing.original).title;
    if (!confirm('删除《' + name + '》？' + (dirty() ? '未保存的修改也会删除。' : '删除后无法撤销。'))) return;
    writeDraft();
    saving = true;
    controlsLocked(true);
    el('editor-status').textContent = '正在删除…';
    try {
      const snapshot = await store.remove({original:editing.original});
      clear(editing.key);
      clear('active');
      close();
      await onRemove(snapshot, editing.original.id, editing.route);
    } catch (error) {
      el('editor-copy').hidden = error.code !== 'conflict';
      el('editor-status').textContent = error.code === 'conflict'
        ? '原文已在别处修改。请先查看新版，再决定是否删除。'
        : error.message || '删除失败，可以重试。';
    } finally {
      controlsLocked(false);
      saving = false;
    }
  }
  form.addEventListener('submit', event => { event.preventDefault(); void save(); });
  form.addEventListener('input', () => {
    if (!session) return;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(writeDraft, 220);
    el('editor-status').textContent = dirty() ? '尚未保存' : '';
  });
  dialog.addEventListener('cancel', event => { event.preventDefault(); cancel(); });
  dialog.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      void save();
    }
  });
  el('editor-cancel').onclick = cancel;
  el('editor-copy').onclick = () => save(true);
  el('editor-delete').onclick = remove;
  el('editor-preview').onclick = previewText;
  el('editor-write').onclick = () => { changeMode(false); body.focus(); };
  window.addEventListener('pagehide', writeDraft);
  window.addEventListener('beforeunload', event => {
    if (session && dirty() && !writeDraft()) { event.preventDefault(); event.returnValue = ''; }
  });
  return {
    open,
    resume(docs) {
      const active = read('active');
      if (active?.route !== location.hash) return;
      const draft = read(active.key);
      if (draft?.fields) open(docs.find(d => d.id === active.key) || draft.original || null, '', draft);
    },
    leave() {
      if (!dialog.open || saving) return;
      if (writeDraft()) close();
    },
  };
}
