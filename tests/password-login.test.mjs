import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { makeCredential } from '../worker/password-key.js';
import { readFileSync } from 'node:fs';

test('password login protects assets and APIs and preserves the existing per-email desk', async () => {
  const config = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
  assert.equal(config.assets.run_worker_first, true);
  const origin = 'https://weilizhe8.com';
  const owner = 'demo@example.org', password = randomUUID();
  const edition = ['a','b'].map(id => ({id,course:'测试',path:id+'.md',taskId:null,date:null,markdown:'# '+id}));
  const bundled = await build({entryPoints:['worker/index.js'], bundle:true, write:false,
    plugins:[{name:'test-private-edition',setup(builder) {
      builder.onLoad({filter:/notebook-edition\.json$/}, () => ({contents:JSON.stringify(edition),loader:'json'}));
    }}],
    format:'esm', platform:'node', external:['cloudflare:*','node:*']});
  const options = {
    modules:true, script:bundled.outputFiles[0].text, compatibilityDate:config.compatibility_date,
    compatibilityFlags:config.compatibility_flags, durableObjects:{DESKS:{className:'StudentDesk',useSQLite:true}},
    bindings:{DESK_CREDENTIAL:JSON.stringify(makeCredential(owner,password))},
    serviceBindings:{ASSETS:req=>new Response('asset:'+new URL(req.url).pathname)}
  };
  const mf = new Miniflare(convertV4MiniflareOptions(options));
  const req = (path, init={}) => mf.dispatchFetch(origin+path,{redirect:'manual',...init});
  const login = (password, extra={}, source=origin) => req('/auth/login',{method:'POST',
    headers:{Origin:source,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({password,...extra}).toString()});
  try {
    for (const path of ['/api/desk/v1','/api/desk/v1/notebook','/api/desk/v1/canvas','/catalog.js','/course-collector.zip']) {
      assert.equal((await req(path)).status,401,path);
    }
    assert.equal((await req('/')).status,303);
    const signInPage=await req('/auth/login');
    assert.equal(signInPage.headers.get('Referrer-Policy'),'same-origin');
    assert.match(await signInPage.text(),/autocomplete="current-password"/);
    const staleForm=await login(password,{},'null');
    assert.equal(staleForm.status,403);
    assert.match(await staleForm.text(),/<a href="\/auth\/login">重新打开登录页<\/a>/);
    assert.equal((await login(password,{},'https://example.org')).status,403);
    assert.equal((await login('incorrect')).status,401);
    const signed=await login(password,{remember:'yes',next:'//example.org/account'});
    assert.equal(signed.status,303);
    assert.equal(signed.headers.get('Location'),'/');
    const longCookie=signed.headers.get('Set-Cookie');
    for(const flag of ['HttpOnly','Secure','SameSite=Lax','Max-Age=2592000']) assert.ok(longCookie.includes(flag),flag);
    const cookie=longCookie.split(';')[0];
    const accountPage=await req('/auth/account',{headers:{Cookie:cookie}});
    assert.equal(accountPage.headers.get('Referrer-Policy'),'same-origin');
    const afterLogin=await req('/auth/login?next='+encodeURIComponent('/folder/..//example.org'),{headers:{Cookie:cookie}});
    assert.equal(afterLogin.headers.get('Location'),'/');
    const normal=await login(password,{next:'/latex-tool/'});
    assert.equal(normal.headers.get('Location'),'/latex-tool/');
    assert.doesNotMatch(normal.headers.get('Set-Cookie'),/Max-Age/);

    const ns = await mf.getDurableObjectNamespace('DESKS');
    const personal = {...edition[0],markdown:'# 我的修改'};
    await ns.get(ns.idFromName(owner)).saveNotebook(0,[personal]);
    const notes = () => req('/api/desk/v1/notebook',{headers:{Cookie:cookie}}).then(response=>response.json());
    assert.deepEqual(await notes(),{revision:2,documents:[personal,edition[1]]});
    await ns.get(ns.idFromName(owner)).saveNotebook(2,[personal]);
    assert.deepEqual(await notes(),{revision:3,documents:[personal]});
    const backup={old:'existing account'};
    await ns.get(ns.idFromName(owner)).save(0,backup);
    assert.deepEqual(await (await req('/api/desk/v1',{headers:{Cookie:cookie}})).json(),{revision:1,data:backup});
    const asset=await req('/catalog.js',{headers:{Cookie:cookie}});
    assert.equal(await asset.text(),'asset:/catalog.js');
    assert.match(asset.headers.get('Cache-Control'),/no-store/);
    assert.equal((await req('/auth/logout',{method:'POST',headers:{Origin:origin,Cookie:cookie}})).status,303);
    assert.equal((await req('/api/desk/v1',{headers:{Cookie:cookie}})).status,401);
    for(let i=0;i<8;i++) assert.equal((await login('wrong')).status,401);
    assert.equal((await login(password)).status,429);
    await mf.setOptions(convertV4MiniflareOptions({...options,bindings:{DESK_CREDENTIAL:JSON.stringify(makeCredential(owner,randomUUID()))}}));
    assert.equal((await req('/api/desk/v1',{headers:{Cookie:normal.headers.get('Set-Cookie').split(';')[0]}})).status,401);
    await mf.setOptions(convertV4MiniflareOptions({...options,bindings:{}}));
    assert.equal((await req('/catalog.js')).status,503);
  } finally {await mf.dispose();}
});
