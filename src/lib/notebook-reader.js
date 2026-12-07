import {createNotebookStore} from './notebook-store.js';
import {createNotebookEditor} from './notebook-editor.js';

const root = document.getElementById('notebook');
const el = name => document.getElementById('nb-' + name);
const routeFor = (id, heading) => '#notebook/' + encodeURIComponent(id) +
  (heading ? '/' + encodeURIComponent(heading) : '');
const chineseDate = new Intl.DateTimeFormat('zh-CN', {year:'numeric', month:'long', day:'numeric', timeZone:'UTC'});
const displayDate = date => chineseDate.format(new Date(date + 'T00:00:00Z'));
const mobile = matchMedia('(max-width: 700px)');
const wide = matchMedia('(min-width: 1330px)');
const preview = root.dataset.preview === 'true';
const store = createNotebookStore({preview, seed: () => JSON.parse(el('seed')?.textContent || '[]')});

let documents;
let pending;
let current;
let revision;
let checkedAt = 0;
const refreshAfter = 60_000;
let routeVersion = 0;
let outlineObserver;
let resumeOnFirstVisit = true;

function acceptSnapshot(data) {
  if (revision === undefined || data.revision >= revision) {
    if (data.revision !== revision) documents = data.documents;
    revision = data.revision;
  }
  checkedAt = Date.now();
  return documents;
}

async function ready() {
  if (documents && Date.now() - checkedAt < refreshAfter) return documents;
  if (!pending) {
    pending = store.load().then(acceptSnapshot)
      .catch(error => {
        if (error.code === 'auth') {
          documents = undefined;
          revision = undefined;
          current = undefined;
          outlineObserver?.disconnect();
          el('files').replaceChildren();
          el('sections').replaceChildren();
          el('prose').replaceChildren();
          throw error;
        }
        if (!documents) throw error;
        return documents;
      })
      .finally(() => { pending = undefined; });
  }
  return pending;
}
window.studyNotebook = {ready, findTask: id => documents?.find(doc => doc.taskId && doc.taskId === id) || null};

function setLibrary(open) {
  el('library').toggleAttribute('data-open', open);
  el('library-toggle').setAttribute('aria-expanded', String(open));
}

function showMessage(text, actionLabel, action) {
  el('message').hidden = false;
  el('message-text').textContent = text;
  const button = el('message-action');
  button.hidden = !action;
  button.textContent = actionLabel || '';
  button.onclick = action || null;
  el('reading').hidden = true;
  el('outline').hidden = true;
  el('task').hidden = true;
  el('course').hidden = true;
}

function fileTitle(doc) {
  const first = doc.markdown.match(/^#\s+([^\n\r]+)/m)?.[1];
  return (first || doc.path.split('/').pop().replace(/\.md$/i, '')).replace(/[`*]/g, '').trim();
}

function drawFiles(selected) {
  const files = el('files');
  const query = el('search').value.trim().toLocaleLowerCase();
  const open = new Set(Array.from(files.querySelectorAll('details[open]'), item => item.dataset.course));
  const groups = new Map();
  let count = 0;
  for (const doc of documents || []) {
    if (query && ![doc.course, doc.path, doc.markdown].some(value => value.toLocaleLowerCase().includes(query))) continue;
    if (!groups.has(doc.course)) groups.set(doc.course, []);
    groups.get(doc.course).push(doc);
    count++;
  }
  el('search-status').textContent = query ? (count ? '找到 ' + count + ' 篇笔记' : '没有找到匹配的笔记') : '共 ' + count + ' 篇笔记';
  const fragment = document.createDocumentFragment();
  const folders = Array.from(groups).sort(([, a], [, b]) => a[0].path.localeCompare(b[0].path, 'zh-CN', {numeric:true}));
  for (const [course, entries] of folders) {
    const folder = document.createElement('details');
    folder.className = 'nb-folder';
    folder.dataset.course = course;
    folder.open = Boolean(query) || open.has(course) || course === selected?.course;
    const label = document.createElement('summary');
    label.textContent = course;
    const list = document.createElement('div');
    list.className = 'nb-files';
    entries.sort((a, b) => Number(b.path.endsWith('/期末考点库.md')) - Number(a.path.endsWith('/期末考点库.md')) ||
      (b.date || '').localeCompare(a.date || '') || a.path.localeCompare(b.path, 'zh-CN'));
    for (const doc of entries) {
      const file = document.createElement('a');
      file.className = 'nb-file';
      file.href = routeFor(doc.id);
      const title = fileTitle(doc);
      file.title = title;
      if (doc.date) {
        const date = document.createElement('time');
        date.dateTime = doc.date;
        date.textContent = displayDate(doc.date);
        date.className = 'nb-file-date';
        file.append(date);
      }
      const name = document.createElement('span');
      name.className = 'nb-file-name';
      name.textContent = !doc.date && doc.path.endsWith('/知识点索引.md') ? '知识点索引' : title;
      file.append(name);
      if (doc.id === selected?.id) file.setAttribute('aria-current', 'page');
      list.append(file);
    }
    folder.append(label, list);
    fragment.append(folder);
  }
  files.replaceChildren(fragment);
}

function drawOutline(doc, headings) {
  outlineObserver?.disconnect();
  const items = headings.filter(heading => heading.level > 1);
  const list = el('sections');
  list.replaceChildren();
  el('outline').hidden = !items.length;
  if (!items.length) return;
  const links = new Map();
  for (const {id, text, level, label} of items) {
    const li = document.createElement('li');
    li.toggleAttribute('data-nested', level > 2);
    const a = document.createElement('a');
    a.href = routeFor(doc.id, id);
    if (label) a.append(label.cloneNode(true));
    else a.textContent = text;
    a.title = text.replace(/\$+/g, '');
    links.set(id, a);
    li.append(a);
    list.append(li);
  }
  if (!('IntersectionObserver' in window)) return;
  const elements = items.map(({id}) => document.getElementById(id)).filter(Boolean);
  outlineObserver = new IntersectionObserver(() => {
    const top = elements.filter(h => h.getBoundingClientRect().top <= window.innerHeight * .36).at(-1);
    for (const [id, link] of links) {
      if (id === top?.id) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
  }, {rootMargin:'0px 0px -62% 0px'});
  elements.forEach(h => outlineObserver.observe(h));
}

function drawArticle(doc, rendered) {
  current = doc;
  el('message').hidden = true;
  el('reading').hidden = false;
  el('task').hidden = !doc.taskId;
  const crumb = el('course');
  crumb.hidden = false;
  crumb.textContent = doc.course;
  const meta = el('metadata');
  meta.replaceChildren(document.createTextNode(doc.course));
  if (doc.date) {
    const date = document.createElement('time');
    date.dateTime = doc.date;
    date.textContent = displayDate(doc.date);
    meta.append(' · ', date);
  }
  const prose = el('prose');
  prose.replaceChildren(rendered.fragment);
  for (const table of prose.querySelectorAll('table')) {
    const wrapper = document.createElement('div');
    wrapper.className = 'nb-table-scroll';
    wrapper.tabIndex = 0;
    wrapper.setAttribute('role', 'region');
    wrapper.setAttribute('aria-label', '表格');
    table.replaceWith(wrapper);
    wrapper.append(table);
  }
  for (const pre of prose.querySelectorAll('pre')) pre.tabIndex = 0;
  const title = prose.querySelector('h1');
  if (title?.id) prose.setAttribute('aria-labelledby', title.id);
  else prose.removeAttribute('aria-labelledby');
  drawFiles(doc);
  drawOutline(doc, rendered.headings);
}

function scrollToSection(anchor) {
  if (!anchor) {
    if (mobile.matches) window.scrollTo({top:0, behavior:'instant'});
    else root.scrollIntoView({block:'start'});
    return;
  }
  const prose = el('prose');
  const target = document.getElementById(anchor);
  const heading = target && prose.contains(target) ? target :
    Array.from(prose.querySelectorAll('h1,h2,h3,h4,h5,h6')).find(h => h.textContent.trim() === anchor);
  if (heading) {
    heading.scrollIntoView({block:'start'});
    heading.tabIndex = -1;
    heading.focus({preventScroll:true});
  }
}

async function showRoute({keepPosition = false} = {}) {
  const version = ++routeVersion;
  const [page, rawId, rawHeading] = location.hash.slice(1).split('/');
  if (page !== 'notebook') return;
  if (!keepPosition) {
    el('action-status').hidden = true;
    setLibrary(false);
  }
  if (!documents) showMessage('正在读取笔记…');
  try {
    const docs = await ready();
    if (version !== routeVersion) return;
    if (!docs.length) {
      current = undefined;
      drawFiles();
      showMessage('笔记库里还没有文档。', '写第一篇笔记', () => editor.open(null));
      if (resumeOnFirstVisit) { resumeOnFirstVisit = false; editor.resume(docs); }
      return;
    }
    const id = rawId && decodeURIComponent(rawId);
    const heading = rawHeading && decodeURIComponent(rawHeading);
    const doc = id ? docs.find(d => d.id === id) : docs.find(d => current && d.id === current.id) ||
      docs.find(d => d.id === 'exam-banks') || docs.find(d => d.date) || docs[0];
    if (!doc) {
      drawFiles();
      showMessage('这篇笔记未收录或已移走。', '打开笔记目录', () => { location.hash = 'notebook'; });
      if (resumeOnFirstVisit) { resumeOnFirstVisit = false; editor.resume(docs); }
      return;
    }
    if (doc !== current || el('reading').hidden) {
      const {renderNotebookMarkdown} = await import('./notebook-markdown.js');
      if (version !== routeVersion) return;
      drawArticle(doc, renderNotebookMarkdown(doc, docs));
    }
    if (!keepPosition) requestAnimationFrame(() => { if (version === routeVersion && !el('editor').open) scrollToSection(heading); });
    if (resumeOnFirstVisit) { resumeOnFirstVisit = false; editor.resume(docs); }
  } catch (error) {
    if (version !== routeVersion) return;
    showMessage(error instanceof TypeError ? '读取笔记失败，请检查网络后重试。' :
      error instanceof URIError ? '笔记地址无法识别。' : error.message || '笔记暂时无法打开。',
      '重试', () => { void showRoute(); });
  }
}

const editor = createNotebookEditor({
  el, preview, store, ready,
  async onSave(snapshot, id, editingRoute) {
    acceptSnapshot(snapshot);
    if (!/^#notebook(?:\/|$)/.test(location.hash)) return;
    if (editingRoute !== location.hash) { await showRoute({keepPosition:true}); return; }
    el('search').value = '';
    if (location.hash !== routeFor(id)) location.hash = routeFor(id);
    else await showRoute({keepPosition:true});
  },
  async onRemove(snapshot, id, editingRoute) {
    acceptSnapshot(snapshot);
    if (current?.id === id) current = undefined;
    if (!/^#notebook(?:\/|$)/.test(location.hash)) return;
    if (editingRoute === location.hash && location.hash !== '#notebook') location.hash = 'notebook';
    else await showRoute();
  },
});
el('new').onclick = () => editor.open(null, current?.course);
el('edit').onclick = () => { if (current) editor.open(current); };
el('search').addEventListener('input', () => drawFiles(current));
el('outline-details').open = wide.matches;
wide.addEventListener('change', () => { el('outline-details').open = wide.matches; });
el('sections').addEventListener('click', event => {
  if (!wide.matches && event.target.closest('a')) el('outline-details').open = false;
});
el('library-toggle').onclick = () => {
  const open = !el('library').hasAttribute('data-open');
  setLibrary(open);
  if (open) el('library').scrollIntoView({block:'start'});
};
const libraryPreference = 'kejian.notebook.library.collapsed';
function setLibraryCollapsed(collapsed) {
  root.toggleAttribute('data-library-collapsed', collapsed);
  const button = el('library-collapse');
  button.setAttribute('aria-expanded', String(!collapsed));
  button.title = collapsed ? '展开课程目录' : '收起课程目录';
  button.setAttribute('aria-label', button.title);
}
try { setLibraryCollapsed(localStorage.getItem(libraryPreference) === '1'); } catch { setLibraryCollapsed(false); }
el('library-collapse').onclick = () => {
  const collapsed = el('library-collapse').getAttribute('aria-expanded') === 'true';
  setLibraryCollapsed(collapsed);
  try { localStorage.setItem(libraryPreference, collapsed ? '1' : '0'); } catch {}
};
el('task').onclick = () => {
  if (!current?.taskId) return;
  const unhandled = window.dispatchEvent(new CustomEvent('notebook-task', {detail:current.taskId, cancelable:true}));
  el('action-status').hidden = !unhandled;
  if (unhandled) el('action-status').textContent = '关联安排尚未载入或已删除。';
};
root.addEventListener('keydown', event => {
  if (event.key === 'Escape' && mobile.matches && el('library').hasAttribute('data-open')) {
    setLibrary(false);
    el('library-toggle').focus();
  }
});
root.addEventListener('click', event => {
  const link = event.target.closest?.('a[href^="#notebook/"]');
  if (link && link.hash === location.hash && !event.defaultPrevented && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
    event.preventDefault();
    void showRoute();
  }
});
window.addEventListener('hashchange', () => {
  editor.leave();
  void showRoute();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && /^#notebook(?:\/|$)/.test(location.hash)) {
    checkedAt = 0;
    void showRoute({keepPosition:true});
  }
});
void showRoute();
