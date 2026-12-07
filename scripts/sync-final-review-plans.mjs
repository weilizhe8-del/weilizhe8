/**
 * Safely clear old final-review plans from the student desk and import new daily review plans.
 *
 * Usage:
 *   1) Interactive cloud sync (prompts for password in your terminal; backs up first):
 *        node scripts/sync-final-review-plans.mjs
 *        node scripts/sync-final-review-plans.mjs --dry-run
 *   2) Offline backup-file merge (export backup in browser -> merge -> restore in browser):
 *        node scripts/sync-final-review-plans.mjs --from-backup path/to/课间-工作台-2026-12-07.json
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { emptyDesk } from '../public/desk-merge.js';

const ORIGIN = 'https://weilizhe8.com';
const BACKUP_FORMAT = 'student-desk-backup';
const MAX_BYTES = 1024 * 1024;
const DEFAULT_PLANS = path.resolve('output/semester-update/final-review-2026-autumn.json');
const BACKUP_DIR = path.resolve('output/semester-update');

export function isOldFinalReviewPlan(plan) {
  if (!plan || typeof plan !== 'object') return false;
  if (typeof plan.id === 'string' && plan.id.startsWith('final-review-')) return true;
  if (plan.type === 'plan' && /期末|复习/.test(String(plan.source || ''))) return true;
  return false;
}

export function replaceFinalReviewPlans(deskData, newPlans, { extraRemoveIds = new Set() } = {}) {
  const base = { ...structuredClone(emptyDesk), ...(deskData || {}) };
  const plans = Array.isArray(base.plans) ? base.plans : [];
  const removed = [];
  const kept = [];

  for (const plan of plans) {
    if (isOldFinalReviewPlan(plan) || extraRemoveIds.has(plan.id)) {
      removed.push(plan);
    } else {
      kept.push(plan);
    }
  }

  const removedIds = new Set(removed.map(p => p.id));
  const keptIds = new Set(kept.map(p => p.id));
  const incoming = [];
  for (const plan of newPlans) {
    if (keptIds.has(plan.id)) {
      throw new Error(`新计划编号与保留事项冲突：${plan.id}`);
    }
    keptIds.add(plan.id);
    incoming.push(plan);
  }

  const next = {
    ...base,
    plans: [...kept, ...incoming],
    done: (base.done || []).filter(id => !removedIds.has(id)),
    notes: (base.notes || []).filter(([id]) => !removedIds.has(id)),
    links: (base.links || []).filter(([id]) => !removedIds.has(id)),
    requirements: (base.requirements || []).filter(([id]) => !removedIds.has(id)),
    projectNotes: Array.isArray(base.projectNotes) ? base.projectNotes : [],
    synced: Boolean(base.synced),
  };

  if (base.timeChanges && typeof base.timeChanges === 'object') {
    const cleaned = Object.fromEntries(
      Object.entries(base.timeChanges).filter(([id]) => !removedIds.has(id))
    );
    if (Object.keys(cleaned).length) next.timeChanges = cleaned;
    else delete next.timeChanges;
  }

  const bytes = Buffer.byteLength(JSON.stringify(next), 'utf8');
  if (bytes > MAX_BYTES - 128) {
    throw new Error(`合并后工作台数据过大（${bytes} B，超过 1 MiB 限制）`);
  }

  return { data: next, removed, kept, added: incoming, bytes };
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

async function fetchDesk(cookie) {
  const res = await fetch(ORIGIN + '/api/desk/v1', {
    headers: { Cookie: cookie },
    redirect: 'manual',
  });
  if (res.status !== 200) throw new Error(`读取线上工作台失败（HTTP ${res.status}）`);
  return res.json();
}

async function saveDesk(cookie, revision, data) {
  const res = await fetch(ORIGIN + '/api/desk/v1', {
    method: 'PUT',
    redirect: 'manual',
    headers: {
      Cookie: cookie,
      Origin: ORIGIN,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ revision, data }),
  });
  if (res.status === 409) return { conflict: true };
  if (res.status !== 200) {
    const text = await res.text().catch(() => '');
    throw new Error(`写入线上工作台失败（HTTP ${res.status} ${text}）`);
  }
  return res.json();
}

function summarizePlans(currentPlans) {
  const autoRemove = currentPlans.filter(isOldFinalReviewPlan);
  const keptPlans = currentPlans.filter(p => !isOldFinalReviewPlan(p));
  const keptNonReviewPlans = keptPlans.filter(p => p.type === 'plan');
  const keptOtherTypes = keptPlans.filter(p => p.type !== 'plan');

  console.log(`\n当前工作台共 ${currentPlans.length} 条事项：`);
  console.log(`- 识别为旧期末复习计划（默认清除）：${autoRemove.length} 条`);
  for (const p of autoRemove.slice(0, 12)) {
    console.log(`    [清] ${p.date || '待定'} | ${p.source || '-'} | ${p.title} (${p.id})`);
  }
  if (autoRemove.length > 12) console.log(`    ... 其余 ${autoRemove.length - 12} 条`);

  console.log(`- 非计划类真实事项（作业截止/考试/小测，绝对保留）：${keptOtherTypes.length} 条`);
  console.log(`- 其他个人计划（type=plan，默认保留）：${keptNonReviewPlans.length} 条`);
  keptNonReviewPlans.forEach((p, idx) => {
    console.log(`    [${idx + 1}] ${p.date || '待定'} | ${p.source || '-'} | ${p.title} (${p.id})`);
  });

  return { autoRemove, keptNonReviewPlans };
}

function parseArgs(argv) {
  const opts = { plans: DEFAULT_PLANS, fromBackup: null, dryRun: false, out: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--plans') opts.plans = path.resolve(argv[++i]);
    else if (a === '--from-backup') opts.fromBackup = path.resolve(argv[++i]);
    else if (a === '--out') opts.out = path.resolve(argv[++i]);
    else if (a === '--dry-run') opts.dryRun = true;
    else throw new Error(`未知参数：${a}`);
  }
  return opts;
}

async function promptExtraRemoval(keptNonReviewPlans) {
  const extraRemoveIds = new Set();
  if (!keptNonReviewPlans.length || !process.stdin.isTTY) return extraRemoveIds;
  const raw = await askLine('\n若上方「其他个人计划」中还有需要一并清除的旧复习项，请输入编号（逗号分隔，直接回车跳过）：');
  if (!raw) return extraRemoveIds;
  for (const part of raw.split(/[,，\s]+/).filter(Boolean)) {
    const idx = Number(part);
    if (!Number.isInteger(idx) || idx < 1 || idx > keptNonReviewPlans.length) {
      throw new Error(`无效编号：${part}`);
    }
    extraRemoveIds.add(keptNonReviewPlans[idx - 1].id);
  }
  return extraRemoveIds;
}

async function runCli() {
  const opts = parseArgs(process.argv.slice(2));
  const newPlans = JSON.parse((await fs.readFile(opts.plans, 'utf8')).replace(/^\uFEFF/, ''));
  if (!Array.isArray(newPlans) || !newPlans.length) {
    throw new Error(`排期文件为空或格式无效：${opts.plans}`);
  }
  await fs.mkdir(BACKUP_DIR, { recursive: true });

  if (opts.fromBackup) {
    const raw = JSON.parse((await fs.readFile(opts.fromBackup, 'utf8')).replace(/^\uFEFF/, ''));
    if (raw?.format !== BACKUP_FORMAT || raw.version !== 1 || !raw.data) {
      throw new Error('输入文件不是课间工作台导出的标准 JSON 备份。');
    }
    const { keptNonReviewPlans } = summarizePlans(raw.data.plans || []);
    const extraRemoveIds = await promptExtraRemoval(keptNonReviewPlans);
    const merged = replaceFinalReviewPlans(raw.data, newPlans, { extraRemoveIds });
    const outPath = opts.out || path.join(BACKUP_DIR, `desk-merged-${timestampTag()}.json`);
    const wrapped = {
      format: BACKUP_FORMAT,
      version: 1,
      exportedAt: new Date().toISOString(),
      data: merged.data,
    };
    await fs.writeFile(outPath, JSON.stringify(wrapped, null, 2), 'utf8');
    console.log(`\n已生成合并后的可恢复备份：${outPath}`);
    console.log(`- 清除旧计划：${merged.removed.length} 条`);
    console.log(`- 保留既有事项：${merged.kept.length} 条`);
    console.log(`- 新增考点均摊任务：${merged.added.length} 条`);
    console.log('请在已登录的 weilizhe8.com 中点击「导入/恢复备份」选择该文件，工作台将自动同步至云端。');
    return;
  }

  const password = await askPassword('请输入 weilizhe8.com 工作台密码（输入不可见）：');
  const cookie = await login(password);
  try {
    const remote = await fetchDesk(cookie);
    const current = remote.data ?? structuredClone(emptyDesk);
    const backupPath = path.join(BACKUP_DIR, `desk-backup-${timestampTag()}.json`);
    await fs.writeFile(
      backupPath,
      JSON.stringify({ format: BACKUP_FORMAT, version: 1, exportedAt: new Date().toISOString(), data: current }, null, 2),
      'utf8'
    );
    console.log(`\n已先保存线上完整备份到：${backupPath}（当前 revision=${remote.revision}）`);

    const { keptNonReviewPlans } = summarizePlans(current.plans || []);
    console.log(`\n即将写入的新排期：${newPlans.length} 条（来自 ${opts.plans}）`);

    if (opts.dryRun) {
      const preview = replaceFinalReviewPlans(current, newPlans);
      console.log(`\n[--dry-run] 预演完成：将清除 ${preview.removed.length} 条、保留 ${preview.kept.length} 条、新增 ${preview.added.length} 条，总大小 ${(preview.bytes / 1024).toFixed(1)} KiB。未修改线上数据。`);
      return;
    }

    const extraRemoveIds = await promptExtraRemoval(keptNonReviewPlans);
    const merged = replaceFinalReviewPlans(current, newPlans, { extraRemoveIds });
    const confirm = await askLine(
      `\n确认执行？将清除 ${merged.removed.length} 条旧计划、保留 ${merged.kept.length} 条既有事项、新增 ${merged.added.length} 条新计划（总大小 ${(merged.bytes / 1024).toFixed(1)} KiB）[y/N]：`
    );
    if (!/^y(?:es)?$/i.test(confirm)) {
      console.log('已取消，未修改线上数据。');
      return;
    }

    const result = await saveDesk(cookie, remote.revision, merged.data);
    if (result.conflict) {
      throw new Error('线上工作台在操作期间有其他设备更新，请重新运行脚本。');
    }
    const verify = await fetchDesk(cookie);
    const verifyIds = new Set((verify.data?.plans || []).map(p => p.id));
    const missing = newPlans.filter(p => !verifyIds.has(p.id));
    if (missing.length) {
      throw new Error(`回读校验失败：缺少 ${missing.length} 条新计划`);
    }
    console.log(`\n同步并回读校验通过！线上 revision=${verify.revision}，当前共 ${verify.data.plans.length} 条事项（含 ${newPlans.length} 条期末均摊计划）。`);
    console.log('在电脑/手机打开 weilizhe8.com 刷新即可看到最新每日计划。');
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
