const slug = /^[A-Za-z0-9][A-Za-z0-9_-]{0,159}$/;

function markdownPath(path) {
  if (typeof path !== 'string' || !path.endsWith('.md') || path.length > 512 ||
      /[\\:%?#\u0000-\u001f]/u.test(path)) return false;
  return path.split('/').every(part => part && part.trim() === part && part !== '.' && part !== '..');
}

function validDate(value) {
  if (value === null) return true;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

export function validNotebookUpdate(update) {
  if (!Number.isSafeInteger(update?.revision) || update.revision < 0 || !Array.isArray(update.documents)) return false;
  const ids = new Set(), paths = new Set(), tasks = new Set();
  for (const doc of update.documents) {
    if (!doc || Object.keys(doc).length !== 6 ||
        typeof doc.id !== 'string' || !slug.test(doc.id) || ids.has(doc.id) ||
        typeof doc.course !== 'string' || !doc.course.trim() || doc.course.length > 120 ||
        !markdownPath(doc.path) || paths.has(doc.path) || !validDate(doc.date) ||
        typeof doc.markdown !== 'string' || !doc.markdown.trim()) return false;
    if (doc.taskId !== null) {
      if (typeof doc.taskId !== 'string' || !slug.test(doc.taskId) || tasks.has(doc.taskId)) return false;
      tasks.add(doc.taskId);
    }
    ids.add(doc.id);
    paths.add(doc.path);
  }
  return true;
}
