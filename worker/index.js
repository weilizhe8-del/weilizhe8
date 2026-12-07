import { DurableObject } from 'cloudflare:workers';
import { authenticate, loginWithPassword, sessionAction } from './password.js';
import { feedUrl, readCanvas, applyEvents, hour, FeedError } from './canvas.js';
import { validNotebookUpdate } from './notebook.js';
import editionNotes from './notebook-edition.json';

const maxBytes = 1024 * 1024;

function json(value, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

async function readJson(request,limit) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks = [];
  let total = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new Response(new Blob(chunks)).json();
}

async function readUpdate(request) {
  const update = await readJson(request,maxBytes);
  const data = update?.data;
  if (!Number.isSafeInteger(update?.revision) || update.revision < 0 || typeof data?.synced !== 'boolean' ||
      !['plans', 'done', 'notes', 'links', 'requirements', 'projectNotes'].every(key => Array.isArray(data[key]))) return null;
  return update;
}

export class StudentDesk extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.store = ctx.storage;
    this.sql.exec('CREATE TABLE IF NOT EXISTS desk (id INTEGER PRIMARY KEY, revision INTEGER NOT NULL, data TEXT NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS notebook (id INTEGER PRIMARY KEY, revision INTEGER NOT NULL, documents TEXT NOT NULL)');
    this.sql.exec("CREATE TABLE IF NOT EXISTS canvas (id INTEGER PRIMARY KEY, url TEXT, generation TEXT, checked INTEGER, total INTEGER, skipped INTEGER, message TEXT, previous TEXT)");
  }
  snapshot() {
    const [row] = this.sql.exec('SELECT revision, data FROM desk WHERE id = 1');
    return row ? { revision: row.revision, data: JSON.parse(row.data) } : { revision: 0, data: null };
  }
  passwordLogin(password, ip, remember) {
    return loginWithPassword(this.sql, this.env.DESK_CREDENTIAL, password, ip, remember);
  }
  passwordSession(token, revoke) {
    return sessionAction(this.sql, this.env.DESK_CREDENTIAL, token, revoke);
  }
  save(revision, data) {
    // There is no await between the version check and the write in this per-account object.
    const current = this.snapshot();
    if (current.revision !== revision) return { conflict: true, revision: current.revision };
    this.sql.exec('INSERT OR REPLACE INTO desk (id, revision, data) VALUES (1, ?, ?)', revision + 1, JSON.stringify(data));
    return { revision: revision + 1 };
  }
  notebookSnapshot() {
    const [row] = this.sql.exec('SELECT revision, documents FROM notebook WHERE id = 1');
    const snapshot = row ? { revision: row.revision, documents: JSON.parse(row.documents) } : { revision: 0, documents: [] };
    if (!editionNotes.length) return snapshot;
    const edition = '2026-autumn-final-notes-v1';
    this.sql.exec('CREATE TABLE IF NOT EXISTS notebook_editions (edition TEXT PRIMARY KEY)');
    if ([...this.sql.exec('SELECT 1 FROM notebook_editions WHERE edition = ?', edition)].length) return snapshot;
    const missing = editionNotes.filter(note => !snapshot.documents.some(existing =>
      existing.id === note.id || existing.path === note.path || (note.taskId && existing.taskId === note.taskId)));
    const documents = [...snapshot.documents, ...missing];
    if (!validNotebookUpdate({revision:snapshot.revision, documents}) ||
        new TextEncoder().encode(JSON.stringify({revision:snapshot.revision, documents})).byteLength > maxBytes) {
      console.warn('Notebook edition exceeds validation or notebook size limit');
      return snapshot;
    }
    this.ctx.storage.transactionSync(() => {
      if (missing.length) this.saveNotebook(snapshot.revision, documents);
      this.sql.exec('INSERT INTO notebook_editions (edition) VALUES (?)', edition);
    });
    return {revision:snapshot.revision + (missing.length ? 1 : 0), documents};
  }
  saveNotebook(revision, documents) {
    const [row] = this.sql.exec('SELECT revision FROM notebook WHERE id = 1');
    const current = row?.revision ?? 0;
    if (current !== revision) return { conflict: true, revision: current };
    this.sql.exec('INSERT OR REPLACE INTO notebook (id, revision, documents) VALUES (1, ?, ?)', current + 1, JSON.stringify(documents));
    return { revision: current + 1 };
  }
  canvasStatus() {
    const [row]=this.sql.exec('SELECT checked,total,skipped,message FROM canvas WHERE id=1');
    return row ? {bound:true,...row} : {bound:false};
  }
  async canvasAction(action,input) {
    const [before]=this.sql.exec('SELECT * FROM canvas WHERE id=1');
    if(action==='disconnect'){
      this.sql.exec('DELETE FROM canvas WHERE id=1');
      return this.canvasStatus();
    }
    try {
      if(action==='refresh' && !before) throw new FeedError('请先绑定日历。');
      const url=action==='refresh'?before.url:feedUrl(input);
      const {items,skipped}=await readCanvas(url);
      if(action==='preview') return {total:items.length,skipped,sample:items.slice(0,5).map(({title,date,time})=>({title,date,time}))};
      await this.store.setAlarm(Date.now()+hour);
      return this.store.transactionSync(()=>{
        const [current]=this.sql.exec('SELECT generation FROM canvas WHERE id=1');
        if(current?.generation!==before?.generation) throw new FeedError('订阅已在其他设备更新，请刷新后再试。');
        const {revision,data}=this.snapshot();
        const merged=applyEvents(data,items,JSON.parse(before?.previous || '{}'));
        if(merged.changed){
          if(new TextEncoder().encode(JSON.stringify(merged.data)).length>maxBytes-128) throw new FeedError('导入后超过工作台容量，已保留原有安排。');
          this.save(revision,merged.data);
        }
        this.sql.exec('INSERT OR REPLACE INTO canvas VALUES (1,?,?,?,?,?,?,?)',url,crypto.randomUUID(),Date.now(),items.length,skipped,'',JSON.stringify(merged.signatures));
        return this.canvasStatus();
      });
    } catch(e) {
      const error=e instanceof FeedError?e.message:'同步服务暂不可用，请稍后再试。';
      if(action==='refresh' && before)this.sql.exec('UPDATE canvas SET message=? WHERE generation=?',error,before.generation);
      return {error};
    }
  }
  async alarm() {
    if(!this.canvasStatus().bound) return;
    await this.store.setAlarm(Date.now()+hour);
    await this.canvasAction('refresh');
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const desk = await authenticate(request, env);
    if (desk instanceof Response) return desk;
    const canvas=url.pathname==='/api/desk/v1/canvas';
    const notebook = url.pathname === '/api/desk/v1/notebook';
    if (!canvas && !notebook && url.pathname !== '/api/desk/v1') {
      const headers = new Headers(request.headers);
      headers.delete('Cookie');
      const asset = await env.ASSETS.fetch(new Request(request, { headers }));
      const response = new Response(asset.body, asset);
      response.headers.set('Cache-Control', 'private, no-store');
      return response;
    }
    if (!['GET', canvas?'POST':'PUT'].includes(request.method)) return json({ error: 'method' }, 405);
    if (notebook && request.method === 'GET') return json(await desk.notebookSnapshot());
    if (request.method === 'GET') return json(canvas?await desk.canvasStatus():await desk.snapshot());
    if (request.headers.get('Origin') !== url.origin) return json({ error: 'origin' }, 403);
    if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return json({ error: 'json' }, 415);
    if (notebook) {
      let update;
      try { update = await readJson(request, maxBytes); } catch { return json({ error: 'invalid' }, 400); }
      if (!validNotebookUpdate(update)) return json({ error: 'invalid-or-too-large' }, 422);
      const result = await desk.saveNotebook(update.revision, update.documents);
      return json(result, result.conflict ? 409 : 200);
    }
    if(canvas){
      let body;try{body=await readJson(request,4096);}catch{return json({error:'请求格式无效。'},400);}
      if(!['preview','bind','refresh','disconnect'].includes(body?.action))return json({error:'未知操作。'},400);
      const result=await desk.canvasAction(body.action,body.url);
      return json(result,result.error?422:200);
    }
    let update;
    try { update = await readUpdate(request); } catch { return json({ error: 'invalid' }, 400); }
    if (!update) return json({ error: 'invalid-or-too-large' }, 422);
    const result = await desk.save(update.revision, update.data);
    return json(result, result.conflict ? 409 : 200);
  }
};
