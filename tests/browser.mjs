// Run with Node 22+ and a local Chromium browser. Uses an isolated origin and profile.
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir, platform } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../', import.meta.url));
const mime = { '.html':'text/html','.js':'text/javascript','.css':'text/css','.webmanifest':'application/manifest+json','.webp':'image/webp','.svg':'image/svg+xml','.gif':'image/gif','.png':'image/png','.woff2':'font/woff2' };
let offline = false, revision = false;
const server = createServer(async (req,res) => {
  try {
    if (offline) { res.writeHead(503).end(); return; }
    const pathname = new URL(req.url,'http://localhost').pathname;
    if (pathname === '/outside') { res.setHeader('Content-Type','text/html'); res.end('<title>Update test</title>'); return; }
    assert(pathname.startsWith('/DOMinate/'));
    const name = pathname.slice(10) || 'index.html';
    assert(/^(index\.html|sw\.js|manifest\.webmanifest|(?:css|js|images)\/[\w./-]+)$/.test(name) && !name.includes('..'));
    let data = await readFile(path.join(root,name));
    if (revision && name === 'sw.js') data = data.toString().replace(/prefix \+ 'v\d+'/, "prefix + 'test-update'");
    res.writeHead(200,{'Content-Type':mime[path.extname(name)] || 'application/octet-stream','Cache-Control':'no-store'}).end(data);
  } catch { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const profile = await mkdtemp(path.join(tmpdir(),'dominate-browser-'));
const executable = process.env.CHROME_BIN || (platform() === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'chromium');
const browser = spawn(executable,['--headless','--disable-background-networking','--disable-extensions','--disable-sync','--no-first-run','--no-default-browser-check','--remote-debugging-pipe','--user-data-dir=' + profile,'about:blank'],{stdio:['ignore','ignore','ignore','pipe','pipe']});
let seq = 0, buffer = '';
const pending = new Map(), exceptions = [];
browser.stdio[4].setEncoding('utf8');
browser.stdio[4].on('data',chunk => {
  buffer += chunk;
  let end;
  while ((end = buffer.indexOf('\0')) >= 0) {
    const event = JSON.parse(buffer.slice(0,end)); buffer = buffer.slice(end+1);
    if (event.method === 'Runtime.exceptionThrown') exceptions.push(event.params.exceptionDetails.exception?.description || event.params.exceptionDetails.text);
    const item = pending.get(event.id);
    if (!item) continue;
    pending.delete(event.id); clearTimeout(item.timeout);
    if (event.error) item.reject(new Error(event.error.message)); else item.resolve(event.result);
  }
});
function call(method,params = {},sessionId) {
  const id = ++seq;
  return new Promise((resolve,reject) => {
    const timeout = setTimeout(() => { pending.delete(id); reject(new Error('Timed out: ' + method)); },45000);
    pending.set(id,{resolve,reject,timeout});
    browser.stdio[3].write(JSON.stringify({id,method,params,sessionId}) + '\0');
  });
}
const sleep = ms => new Promise(resolve => setTimeout(resolve,ms));
async function tab(context) {
  const {targetId} = await call('Target.createTarget',{url:'about:blank',browserContextId:context});
  const {sessionId} = await call('Target.attachToTarget',{targetId,flatten:true});
  const send = (method,params) => call(method,params,sessionId);
  await send('Page.enable');
  await send('Runtime.enable');
  async function evaluate(expression) {
    const reply = await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});
    if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description || reply.exceptionDetails.text);
    return reply.result.value;
  }
  async function until(expression) {
    for (let i=0;i<100;i++) { if (await evaluate(expression)) return; await sleep(60); }
    throw new Error('Timed out waiting for ' + expression);
  }
  async function go(url = origin + '/DOMinate/') {
    await send('Page.navigate',{url});
    await until('document.readyState === "complete" && location.href === ' + JSON.stringify(url));
    if (url.endsWith('/DOMinate/')) await until('document.querySelector("nav [aria-current]")');
  }
  return {send,evaluate,until,go,targetId, close:() => call('Target.closeTarget',{targetId})};
}
const scenario = await readFile(new URL('./scenarios.js',import.meta.url),'utf8');
const installHelpers = page => page.evaluate('(async()=>{' + scenario + '})()');
const report = message => console.log('PASS',message);
try {
  const {browserContextId:context} = await call('Target.createBrowserContext');
  const page = await tab(context);
  await page.go(origin + '/outside');
  await page.evaluate(`localStorage.setItem('dominate.task-board.v1',JSON.stringify({layout:'board',tasks:[
    {id:'legacy',title:'Old note',notes:'Original notes',category:'Creative',done:true,gif:'./images/fluent-emoji/coffee.gif'}]}));`);
  await page.go(); await installHelpers(page);
  const scenarios = ['migration','tasks','templateReuse','timezones','carryForward','pictures','timeline','failures','backup','largeGallery'];
  for (const name of scenarios) { await page.evaluate('checks.' + name + '()'); report(name); }

  const second = await tab(context);
  await second.go(); await installHelpers(second);
  await Promise.all([page.evaluate("checks.concurrent('Left')"),second.evaluate("checks.concurrent('Right')")]);
  assert.equal(await page.evaluate("checks.bothTabs()"),true);
  await second.close();
  report('Two tabs retain concurrent edits');

  // Validate the download payload by restoring into another clean browser context.
  const backup = await page.evaluate('checks.backupText()');
  const expected = await page.evaluate('checks.fingerprint()');
  const otherContext = (await call('Target.createBrowserContext')).browserContextId;
  const other = await tab(otherContext); await other.go(); await installHelpers(other);
  await other.evaluate('checks.restoreText(' + JSON.stringify(backup) + ')');
  assert.deepEqual(await other.evaluate('checks.fingerprint()'),expected);
  await call('Target.disposeBrowserContext',{browserContextId:otherContext});
  report('Full backup restored into a clean browser profile');

  await page.send('Page.bringToFront');
  await page.evaluate("document.querySelector('nav [data-view=Today]').click()");
  await page.until("document.querySelector('#daily').hidden === false");
  await page.evaluate("document.querySelector('#add-task').click()");
  await page.until("document.querySelector('dialog').open");
  await page.evaluate("document.querySelector('dialog input').value='Keyboard task'");
  await page.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});
  await page.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await page.until("!document.querySelector('dialog').open && document.body.innerText.includes('Keyboard task')");
  await page.evaluate("document.querySelector('#use-template').click()");
  await page.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await page.until("!document.querySelector('dialog').open");
  await page.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  assert(await page.evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches"));
  report('Keyboard form submission, modal Escape, and reduced motion');

  for (const width of [320,375,390,430,768,1366]) {
    await page.send('Emulation.setDeviceMetricsOverride',{width,height:850,deviceScaleFactor:1,mobile:width<700});
    for (const view of ['Templates','Settings','Calendar','Today']) {
      await page.evaluate(`document.querySelector('nav [data-view=${view}]').click()`);
      await page.until(`document.querySelector('nav [aria-current]').dataset.view === '${view}'`);
      assert(await page.evaluate('document.documentElement.scrollWidth <= ' + width),view+' overflows at '+width);
      if (view === 'Calendar') {
        await page.evaluate("document.querySelector('#show-photos').click()");
        await page.until("!!document.querySelector('#photo-timeline .thumb img')?.naturalWidth");
        assert(await page.evaluate('document.documentElement.scrollWidth <= ' + width),'Photos overflow at '+width);
        await page.evaluate("document.querySelector('#photo-timeline .thumb').click()");
        await page.until("!!document.querySelector('.timeline-viewer .full-photo')?.naturalWidth");
        assert(await page.evaluate(`(() => {
          const dialog = document.querySelector('dialog');
          const link = dialog.querySelector('.photo-caption button.secondary').getBoundingClientRect();
          return dialog.clientWidth === ${width} && dialog.scrollWidth <= ${width} && link.bottom <= innerHeight && link.height >= 44;
        })()`),'Viewer actions fit at '+width);
        await page.evaluate("document.querySelector('#close').click(); document.querySelector('#show-calendar').click()");
      }
    }
  }
  report('Four screens, photo timeline, and full-screen viewer at all six widths');
  await page.until('!!navigator.serviceWorker.controller');
  await page.evaluate('navigator.serviceWorker.ready.then(r => r.scope)').then(scope => assert.equal(scope, origin+'/DOMinate/'));
  const manifest = await page.send('Page.getAppManifest');
  assert.equal(manifest.url, origin+'/DOMinate/manifest.webmanifest');
  assert.deepEqual(manifest.errors,[]);
  assert.deepEqual(JSON.parse(manifest.data).icons.map(i=>i.sizes),['192x192','512x512']);
  report('Manifest, app icons, and installation scope');
  const shellCache = (await page.evaluate('caches.keys()')).find(k=>k.startsWith('dominate-shell-/DOMinate/-'));
  assert(shellCache);
  offline = true;
  await page.go('about:blank');
  await page.go(); await installHelpers(page);
  await page.evaluate('checks.offline()');
  offline = false;
  report('Offline reload, tasks, templates, time zones, pictures and backup');
  const beforeUpdate = await page.evaluate('checks.fingerprint()');
  revision = true;
  await page.go(origin + '/outside');
  await page.evaluate(`(async()=>{const r=await navigator.serviceWorker.getRegistration('/DOMinate/'); await r.update()})()`);
  await page.until(`caches.keys().then(k=>k.some(x=>x.endsWith('-test-update')) && !k.includes(${JSON.stringify(shellCache)}))`);
  await page.go(); await installHelpers(page);
  assert.deepEqual(await page.evaluate('checks.fingerprint()'),beforeUpdate);
  report('Service worker update replaces only the scoped shell cache');
  const limited = await tab((await call('Target.createBrowserContext')).browserContextId);
  await limited.send('Page.addScriptToEvaluateOnNewDocument',{source:"Object.defineProperty(window,'indexedDB',{value:undefined})"});
  await limited.go(); await installHelpers(limited);
  await limited.evaluate('checks.noMedia()');
  report('Text tasks with unavailable picture storage');
  const fallbackContext = (await call('Target.createBrowserContext')).browserContextId;
  const pair = await Promise.all([tab(fallbackContext),tab(fallbackContext)]);
  for (const t of pair) {
    await t.send('Page.addScriptToEvaluateOnNewDocument',{source:"Object.defineProperty(navigator,'locks',{value:undefined});Object.defineProperty(Intl,'supportedValuesOf',{value:undefined});"});
    await t.go(); await installHelpers(t);
  }
  await Promise.all([pair[0].evaluate("checks.concurrent('Left')"),pair[1].evaluate("checks.concurrent('Right')")]);
  assert(await pair[0].evaluate("checks.bothTabs()"));
  assert(await pair[1].evaluate("import('./js/timezone.js').then(t=>t.zones().includes('Asia/Dubai'))"));
  report('Two-tab writes and zone search with fallback APIs');
  assert.deepEqual(exceptions,[]);
  console.log('All browser checks passed.');
} finally {
  const exited = once(browser,'exit').catch(()=>{});
  browser.kill(); await exited;
  server.closeAllConnections(); server.close();
  await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:80});
}
