/**
 * Safely sync active-week daily deep-dive notes + core exam banks to the workbench cloud notebook.
 *
 * Features:
 *   - Interactive masked password login (never stores credentials; logs out in finally).
 *   - Automatic local backup of `/api/desk/v1/notebook` before any modification.
 *   - Cleans legacy daily notes / old chapter outlines / old knowledge indexes to stay safely under 1 MiB,
 *     while strictly preserving user-created personal notes (`note-*` / `个人笔记/*`).
 *   - Supports `--local-preview` (writes `.cache/notebook-preview.json` for local dev/preview) and `--dry-run`.
 *
 * Usage:
 *   node scripts/sync-weekly-notes.mjs --from 2026-12-08 --to 2026-12-14 --local-preview
 *   node scripts/sync-weekly-notes.mjs --from 2026-12-08 --to 2026-12-14 --dry-run
 *   node scripts/sync-weekly-notes.mjs --from 2026-12-08 --to 2026-12-14
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { validNotebookUpdate } from '../worker/notebook.js';

const ORIGIN = 'https://weilizhe8.com';
const MAX_BYTES = 1024 * 1024;
const DEFAULT_ROOT = 'D:\\Users\\lenovo\\Desktop\\同济计科 2026秋期末复习资料';
const DEFAULT_PLANS = path.resolve('output/semester-update/final-review-2026-autumn.json');
const BACKUP_DIR = path.resolve('output/semester-update');
const PREVIEW_FILE = path.resolve('.cache/notebook-preview.json');

export const COURSES = {
  '01 面向对象程序设计': { prefix: '01', course: '面向对象程序设计', courseId: 11 },
  '02 计算机科学导论': { prefix: '02', course: '计算机科学导论', courseId: 9 },
  '03 数字逻辑': { prefix: '03', course: '数字逻辑', courseId: 1 },
  '04 离散数学': { prefix: '04', course: '离散数学', courseId: 4 },
  '05 概率论与数理统计': { prefix: '05', course: '概率论与数理统计', courseId: 8 },
  '07 数据结构': { prefix: '07', course: '数据结构', courseId: 3 },
};

function toPosix(relPath) {
  return relPath.split(path.sep).join('/');
}

async function readUtf8NoBom(filePath) {
  return (await fs.readFile(filePath, 'utf8')).replace(/^\uFEFF/, '');
}

async function existsFile(filePath) {
  try {
    return (await fs.stat(filePath)).isFile();
  } catch {
    return false;
  }
}

export function isUserPersonalNote(doc) {
  if (!doc || typeof doc !== 'object') return false;
  return String(doc.id || '').startsWith('note-') || String(doc.path || '').startsWith('个人笔记/');
}

export function isLegacySyncedDoc(doc) {
  if (!doc || typeof doc !== 'object') return false;
  if (isUserPersonalNote(doc)) return false;
  const id = String(doc.id || '');
  const p = String(doc.path || '');
  if (/^\d{2}-\d{4}-\d{2}-\d{2}(?:-[A-Za-z0-9_-]+)?$/.test(id)) return true;
  if (p.includes('/知识点讲解/每日讲义/')) return true;
  if (/^\d{2}-(chapter-outline|index)$/.test(id)) return true;
  if (p.endsWith('/逐章知识点与掌握要求.md') || p.endsWith('/知识点索引.md')) return true;
  return false;
}

export async function readCoreExamBankDocs(studyRoot) {
  const root = path.resolve(studyRoot);
  const overviewPath = path.join(root, '00 考试安排与复习计划', '考点库总览.md');
  if (!(await existsFile(overviewPath))) {
    throw new Error(`未找到考点库总览：${overviewPath}`);
  }
  const overviewMd = await readUtf8NoBom(overviewPath);
  const docs = [
    {
      id: 'exam-banks',
      course: '期末考点库',
      path: toPosix(path.relative(root, overviewPath)),
      date: null,
      taskId: null,
      markdown: overviewMd,
    },
  ];
  const seenPaths = new Set([docs[0].path]);

  for (const [folder, meta] of Object.entries(COURSES)) {
    const bankPath = path.join(root, folder, '期末考点库.md');
    if (!(await existsFile(bankPath))) continue;
    const rel = toPosix(path.relative(root, bankPath));
    seenPaths.add(rel);
    docs.push({
      id: `${meta.prefix}-exam-bank`,
      course: meta.course,
      path: rel,
      date: null,
      taskId: null,
      markdown: await readUtf8NoBom(bankPath),
    });
  }

  // Include markdown files directly linked from 考点库总览.md (matches sync-study-notes.py)
  const overviewDir = path.dirname(overviewPath);
  for (const match of overviewMd.matchAll(/\]\(<([^>]+)>\)/g)) {
    const raw = match[1].trim();
    if (/^[A-Za-z][A-Za-z0-9+.-]*:|^\/\//.test(raw) || raw.includes('?')) continue;
    const rawPath = raw.split('#')[0];
    let decoded;
    try {
      decoded = decodeURIComponent(rawPath);
    } catch {
      continue;
    }
    const target = path.resolve(overviewDir, decoded);
    const rel = toPosix(path.relative(root, target));
    if (rel.startsWith('..') || !rel.toLowerCase().endsWith('.md')) continue;
    if (seenPaths.has(rel) || !(await existsFile(target))) continue;
    seenPaths.add(rel);
    const topFolder = rel.split('/')[0];
    const course = topFolder.startsWith('00 ')
      ? '期末考点库'
      : (topFolder.includes(' ') ? topFolder.slice(topFolder.indexOf(' ') + 1) : topFolder);
    const hash = crypto.createHash('sha256').update(rel, 'utf8').digest('hex').slice(0, 16);
    docs.push({
      id: `reading-${hash}`,
      course,
      path: rel,
      date: null,
      taskId: null,
      markdown: await readUtf8NoBom(target),
    });
  }

  return docs;
}

export async function readWeeklyDailyNotes(studyRoot, plans, { fromDate, toDate }) {
  const root = path.resolve(studyRoot);
  const docs = [];
  const usedTasks = new Set();

  for (const [folder, meta] of Object.entries(COURSES)) {
    const dailyDir = path.join(root, folder, '知识点讲解', '每日讲义');
    let entries = [];
    try {
      entries = await fs.readdir(dailyDir, { withFileTypes: true });
    } catch {
      continue;
    }
    const mdFiles = entries
      .filter(e => e.isFile() && e.name.toLowerCase().endsWith('.md'))
      .map(e => e.name)
      .sort();

    for (const filename of mdFiles) {
      const m = /^(\d{4}-\d{2}-\d{2})(?:-([A-Za-z0-9_-]+))?\.md$/i.exec(filename);
      if (!m) continue;
      const [, day, suffix] = m;
      if (fromDate && day < fromDate) continue;
      if (toDate && day > toDate) continue;

      const candidates = (plans || []).filter(
        p =>
          p &&
          p.type === 'plan' &&
          p.date === day &&
          Array.isArray(p.courses) &&
          p.courses.includes(meta.courseId) &&
          typeof p.id === 'string' &&
          p.id.startsWith('final-review-')
      );

      let matched = null;
      if (candidates.length === 1) {
        matched = candidates[0];
      } else if (candidates.length > 1 && suffix) {
        matched = candidates.find(p => p.id.endsWith(`-${suffix}`) || p.id.includes(suffix)) || null;
      }
      if (!matched) {
        throw new Error(
          `无法将每日讲义 ${folder}/知识点讲解/每日讲义/${filename} 唯一绑定到期末复习安排（匹配到 ${candidates.length} 项）`
        );
      }
      if (usedTasks.has(matched.id)) {
        throw new Error(`多篇讲义重复绑定到同一复习安排：${matched.id}`);
      }
      usedTasks.add(matched.id);

      const fullPath = path.join(dailyDir, filename);
      const docId = suffix ? `${meta.prefix}-${day}-${suffix}` : `${meta.prefix}-${day}`;
      docs.push({
        id: docId,
        course: meta.course,
        path: toPosix(path.relative(root, fullPath)),
        date: day,
        taskId: matched.id,
        markdown: await readUtf8NoBom(fullPath),
      });
    }
  }

  docs.sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.id.localeCompare(b.id));
  return docs;
}

export function mergeWeeklyNotebook(currentDocs, coreDocs, weeklyDocs, { cleanLegacy = true, revision = 0 } = {}) {
  const byId = new Map();
  const removed = [];
  const keptPersonal = [];
  const keptOther = [];

  const incomingIds = new Set([...coreDocs.map(d => d.id), ...weeklyDocs.map(d => d.id)]);
  const incomingPaths = new Set([...coreDocs.map(d => d.path), ...weeklyDocs.map(d => d.path)]);

  for (const doc of currentDocs || []) {
    if (isUserPersonalNote(doc)) {
      keptPersonal.push(doc);
      byId.set(doc.id, doc);
      continue;
    }
    if (incomingIds.has(doc.id) || incomingPaths.has(doc.path)) {
      continue;
    }
    if (cleanLegacy && isLegacySyncedDoc(doc)) {
      removed.push(doc);
      continue;
    }
    keptOther.push(doc);
    byId.set(doc.id, doc);
  }

  for (const doc of coreDocs) {
    byId.set(doc.id, doc);
  }
  for (const doc of weeklyDocs) {
    byId.set(doc.id, doc);
  }

  const documents = Array.from(byId.values());
  const payload = { revision, documents };
  if (!validNotebookUpdate(payload)) {
    throw new Error('合并后的笔记库未通过 validNotebookUpdate 格式校验（请检查 id/path/taskId 唯一性与日期格式）');
  }
  const payloadBytes = Buffer.byteLength(JSON.stringify(payload), 'utf8');
  if (payloadBytes > MAX_BYTES) {
    throw new Error(
      `合并后的笔记库大小 ${payloadBytes} B（${(payloadBytes / 1024).toFixed(1)} KiB）超过线上 1 MiB（${MAX_BYTES} B）限制`
    );
  }

  return {
    documents,
    removed,
    keptPersonal,
    keptOther,
    coreCount: coreDocs.length,
    weeklyCount: weeklyDocs.length,
    payloadBytes,
    headroomBytes: MAX_BYTES - payloadBytes,
  };
}

function timestampTag() {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function askLine(prompt) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(prompt, answer => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

function askPassword(prompt) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(new Error('请在交互式终端中运行，以便安全输入工作台密码。'));
      return;
    }
    process.stdout.write(prompt);
    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    let value = '';
    const onData = chunk => {
      for (const ch of chunk.toString('utf8')) {
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode(Boolean(wasRaw));
          stdin.pause();
          stdin.removeListener('data', onData);
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (ch === '\u0003') {
          stdin.setRawMode(Boolean(wasRaw));
          process.stdout.write('\n');
          process.exit(130);
        }
        if (ch === '\u007f' || ch === '\b') {
          if (value.length) {
            value = value.slice(0, -1);
            process.stdout.write('\b \b');
          }
          continue;
        }
        value += ch;
        process.stdout.write('*');
      }
    };
    stdin.on('data', onData);
  });
}

function extractSessionCookie(response) {
  const list = typeof response.headers.getSetCookie === 'function'
    ? response.headers.getSetCookie()
    : [response.headers.get('set-cookie')].filter(Boolean);
  for (const header of list) {
    const match = /^(__Host-desk_session=[a-f0-9]{64})/i.exec(header.trim());
    if (match) return match[1];
  }
  return null;
}

async function login(password) {
  const body = new URLSearchParams({ password, next: '/' }).toString();
  const res = await fetch(ORIGIN + '/auth/login', {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Origin: ORIGIN,
    },
    body,
  });
  if (res.status === 429) throw new Error('登录尝试过多，请稍后再试。');
  if (res.status !== 303) throw new Error(`登录失败（HTTP ${res.status}），请检查密码。`);
  const cookie = extractSessionCookie(res);
  if (!cookie) throw new Error('登录未返回有效会话 Cookie，请核对密码。');
  return cookie;
}

async function logout(cookie) {
  try {
    await fetch(ORIGIN + '/auth/logout', {
      method: 'POST',
      redirect: 'manual',
      headers: { Cookie: cookie, Origin: ORIGIN },
    });
  } catch {}
}

async function fetchJson(cookie, suffix) {
  const res = await fetch(ORIGIN + '/api/desk/v1' + suffix, {
    headers: { Cookie: cookie },
    redirect: 'manual',
  });
  if (res.status !== 200) throw new Error(`读取线上接口 ${suffix || '/'} 失败（HTTP ${res.status}）`);
  return res.json();
}

async function saveNotebook(cookie, revision, documents) {
  const res = await fetch(ORIGIN + '/api/desk/v1/notebook', {
    method: 'PUT',
    redirect: 'manual',
    headers: {
      Cookie: cookie,
      Origin: ORIGIN,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ revision, documents }),
  });
  if (res.status === 409) return { conflict: true };
  if (res.status !== 200) {
    const text = await res.text().catch(() => '');
    throw new Error(`写入线上笔记库失败（HTTP ${res.status} ${text}）`);
  }
  return res.json();
}

function parseArgs(argv) {
  const opts = {
    root: DEFAULT_ROOT,
    plans: DEFAULT_PLANS,
    fromDate: '2026-12-08',
    toDate: '2026-12-14',
    localPreview: false,
    dryRun: false,
    keepLegacy: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root') opts.root = path.resolve(argv[++i]);
    else if (a === '--plans') opts.plans = path.resolve(argv[++i]);
    else if (a === '--from') opts.fromDate = argv[++i];
    else if (a === '--to') opts.toDate = argv[++i];
    else if (a === '--local-preview') opts.localPreview = true;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--keep-legacy') opts.keepLegacy = true;
    else throw new Error(`未知参数：${a}`);
  }
  return opts;
}

function printSummary(merged, { fromDate, toDate }) {
  console.log(`\n同步范围：${fromDate} → ${toDate}`);
  console.log(`- 核心考点库与配套文档：${merged.coreCount} 篇`);
  console.log(`- 本周每日精讲：${merged.weeklyCount} 篇`);
  console.log(`- 保留个人新建笔记：${merged.keptPersonal.length} 篇`);
  if (merged.keptOther.length) {
    console.log(`- 保留其他未分类云端文档：${merged.keptOther.length} 篇`);
  }
  console.log(`- 清理过期/旧版同步文档：${merged.removed.length} 篇`);
  for (const doc of merged.removed.slice(0, 12)) {
    const kib = (Buffer.byteLength(doc.markdown || '', 'utf8') / 1024).toFixed(1);
    console.log(`    [清] ${doc.id} | ${doc.path} (${kib} KiB)`);
  }
  if (merged.removed.length > 12) console.log(`    ... 其余 ${merged.removed.length - 12} 篇`);
  console.log(
    `- 合并后总数：${merged.documents.length} 篇，JSON 体积 ${(merged.payloadBytes / 1024).toFixed(1)} KiB / 1024.0 KiB（剩余 ${(merged.headroomBytes / 1024).toFixed(1)} KiB）`
  );
}

async function runCli() {
  const opts = parseArgs(process.argv.slice(2));
  const coreDocs = await readCoreExamBankDocs(opts.root);

  if (opts.localPreview) {
    const plans = JSON.parse(await readUtf8NoBom(opts.plans));
    const weeklyDocs = await readWeeklyDailyNotes(opts.root, plans, opts);
    if (!weeklyDocs.length) {
      throw new Error(`在 ${opts.fromDate} → ${opts.toDate} 范围内未找到任何每日讲义`);
    }
    const merged = mergeWeeklyNotebook([], coreDocs, weeklyDocs, { cleanLegacy: true, revision: 0 });
    await fs.mkdir(path.dirname(PREVIEW_FILE), { recursive: true });
    await fs.writeFile(PREVIEW_FILE, JSON.stringify(merged.documents), 'utf8');
    printSummary(merged, opts);
    console.log(`\n已写入本地预览笔记包：${PREVIEW_FILE}`);
    return;
  }

  await fs.mkdir(BACKUP_DIR, { recursive: true });
  const password = await askPassword('请输入 weilizhe8.com 工作台密码（输入不可见）：');
  const cookie = await login(password);
  try {
    const [desk, remoteNotebook] = await Promise.all([
      fetchJson(cookie, ''),
      fetchJson(cookie, '/notebook'),
    ]);
    const livePlans = Array.isArray(desk?.data?.plans) ? desk.data.plans : [];
    const backupPath = path.join(BACKUP_DIR, `notebook-backup-${timestampTag()}.json`);
    await fs.writeFile(backupPath, JSON.stringify(remoteNotebook, null, 2), 'utf8');
    console.log(
      `\n已先保存线上笔记库完整备份到：${backupPath}（当前 revision=${remoteNotebook.revision}，共 ${remoteNotebook.documents.length} 篇）`
    );

    const weeklyDocs = await readWeeklyDailyNotes(opts.root, livePlans, opts);
    if (!weeklyDocs.length) {
      throw new Error(`在 ${opts.fromDate} → ${opts.toDate} 范围内未找到可同步的每日讲义`);
    }

    const merged = mergeWeeklyNotebook(remoteNotebook.documents, coreDocs, weeklyDocs, {
      cleanLegacy: !opts.keepLegacy,
      revision: remoteNotebook.revision,
    });
    printSummary(merged, opts);

    if (opts.dryRun) {
      console.log('\n[--dry-run] 预演完成，未修改线上笔记库。');
      return;
    }

    const confirm = await askLine(
      `\n确认同步到线上笔记库？将清理 ${merged.removed.length} 篇旧同步文档、写入 ${merged.documents.length} 篇笔记（${(merged.payloadBytes / 1024).toFixed(1)} KiB）[y/N]：`
    );
    if (!/^y(?:es)?$/i.test(confirm)) {
      console.log('已取消，未修改线上笔记库。');
      return;
    }

    const result = await saveNotebook(cookie, remoteNotebook.revision, merged.documents);
    if (result.conflict) {
      throw new Error('线上笔记库在操作期间有其他设备更新，请重新运行脚本。');
    }

    const verify = await fetchJson(cookie, '/notebook');
    const byId = new Map((verify.documents || []).map(d => [d.id, d]));
    const missing = [...coreDocs, ...weeklyDocs].filter(d => !byId.has(d.id) || byId.get(d.id).markdown !== d.markdown);
    if (missing.length) {
      throw new Error(`回读校验失败：${missing.length} 篇笔记未匹配本地原稿`);
    }
    console.log(
      `\n同步并回读校验通过！线上 revision=${verify.revision}，共 ${verify.documents.length} 篇笔记（含本周 ${weeklyDocs.length} 篇每日精讲）。`
    );
    console.log('在电脑/手机打开 weilizhe8.com 刷新即可在「复习笔记」和每日任务弹窗中查看。');
  } finally {
    await logout(cookie);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli().catch(err => {
    console.error('执行失败：', err.message);
    process.exit(1);
  });
}
