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
let offline = false, revision = 0;
const server = createServer(async (req,res) => {
  try {
    if (offline) { res.writeHead(503).end(); return; }
    const pathname = new URL(req.url,'http://localhost').pathname;
    if (pathname === '/outside') { res.setHeader('Content-Type','text/html'); res.end('<title>Update test</title>'); return; }
    assert(pathname.startsWith('/DOMinate/'));
    const name = pathname.slice(10) || 'index.html';
    assert(/^(index\.html|sw\.js|manifest\.webmanifest|(?:css|js|images)\/[\w./-]+)$/.test(name) && !name.includes('..'));
    let data = await readFile(path.join(root,name));
    if (revision && name === 'sw.js') data = data.toString().replace(/prefix \+ 'v\d+'/, `prefix + 'test-update-${revision}'`);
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
  await page.go();
  await page.until("document.querySelector('#message').textContent === 'Ready to use offline.'");
  await page.go(); await sleep(800);
  assert.notEqual(await page.evaluate("document.querySelector('#message').textContent"),'Ready to use offline.','Offline notice appears only on the first visit');
  report('Ready to use offline notice once the shell is cached');
  await installHelpers(page);
  const scenarios = ['migration','tasks','templateReuse','timezones','carryForward','pictures','timeline','failures','backup','largeGallery','streakRules','recurring','delight','challenges'];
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
  const enter = async () => {
    await page.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});
    await page.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  };
  await page.evaluate("document.querySelector('#add-task').click()");
  await page.until("document.activeElement === document.querySelector('#new-task') && !document.querySelector('dialog').open");
  for (const title of ['Inline one','Inline two']) {
    await page.send('Input.insertText',{text:title});
    await enter();
    await page.until(`[...document.querySelectorAll('#tasks .title-text')].some(n => n.textContent === '${title}') && document.querySelector('#new-task').value === ''`);
  }
  assert(await page.evaluate("document.activeElement === document.querySelector('#new-task')"),'Composer keeps focus for the next task');
  await page.send('Input.insertText',{text:'Keyboard task'});
  await page.evaluate("document.querySelector('.composer-more').click()");
  await page.until("document.querySelector('dialog').open && document.querySelector('dialog input').value === 'Keyboard task'");
  await enter();
  await page.until("!document.querySelector('dialog').open && document.body.innerText.includes('Keyboard task') && document.querySelector('#new-task').value === ''");
  await page.evaluate("document.querySelector('#use-template').click()");
  await page.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await page.until("!document.querySelector('dialog').open");
  report('Inline composer, keyboard form submission, and modal Escape');

  // Real touch input through the browser pipeline, including its scroll handling.
  await page.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
  await page.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
  await page.evaluate(`(async()=>{const S=await import('./js/storage.js'),M=await import('./js/model.js');
    const day=document.querySelector('#hero-date').dateTime;
    await S.update(s=>{s.prefs.hideCompleted=true; for (const title of ['Swipe one','Swipe two','Swipe three','Swipe four']) s.tasks.push(M.makeTask(M.instruction(title),day));});})()`);
  const statusOf = title => page.evaluate(`import('./js/storage.js').then(s=>s.readState().tasks.find(t=>t.title===${JSON.stringify(title)})?.status ?? 'missing')`);
  const orderOf = () => page.evaluate(`import('./js/storage.js').then(s=>{const day=document.querySelector('#hero-date').dateTime; return s.readState().tasks.filter(t=>t.assignedDate===day&&t.title.startsWith('Swipe')).map(t=>t.title)})`);
  const box = async (title, scroll = true) => {
    await page.until(`[...document.querySelectorAll('.task-row')].some(r=>r.querySelector('.title-text').textContent===${JSON.stringify(title)})`);
    return page.evaluate(`(()=>{const r=[...document.querySelectorAll('.task-row')].find(r=>r.querySelector('.title-text').textContent===${JSON.stringify(title)});
      if (${scroll}) r.scrollIntoView({block:'center'}); const b=r.getBoundingClientRect(); return {x:b.left,y:b.top,w:b.width,h:b.height,cx:b.left+b.width/2,cy:b.top+b.height/2}})()`);
  };
  const touch = async (points, {hold = 0, step = 16} = {}) => {
    await page.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:points[0][0],y:points[0][1]}]});
    if (hold) await sleep(hold);
    for (const [x,y] of points.slice(1)) { await page.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y}]}); await sleep(step); }
    await page.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  };
  const path = (x0,y0,x1,y1,n=12) => Array.from({length:n+1},(_,i)=>[x0+(x1-x0)*i/n,y0+(y1-y0)*i/n]);
  let b = await box('Swipe one');
  await touch(path(b.x+60,b.cy,b.x+60+b.w*0.6,b.cy+4));
  for (let i=0;i<80 && await statusOf('Swipe one')!=='completed';i++) await sleep(50);
  assert.equal(await statusOf('Swipe one'),'completed','Swipe right completes');
  b = await box('Swipe two');
  const scrolled = await page.evaluate('scrollY');
  await touch(path(b.cx,b.cy,b.cx+14,b.cy-260));
  await sleep(400);
  assert.equal(await statusOf('Swipe two'),'todo','Vertical scroll does not swipe');
  assert(await page.evaluate("!document.querySelector('.swipe-open,.swiping,.dragging')"),'No gesture state after scrolling');
  assert.notEqual(await page.evaluate('scrollY'),scrolled,'Page scrolls normally over tasks');
  b = await box('Swipe two');
  await touch(path(b.x+b.w-40,b.cy,b.x+b.w-210,b.cy+3));
  await page.until("document.querySelector('.task-row.swipe-open .swipe-delete')");
  const del = await page.evaluate("(()=>{const r=document.querySelector('.swipe-open .swipe-delete').getBoundingClientRect(); return [r.left+r.width/2,r.top+r.height/2]})()");
  await touch([del]);
  for (let i=0;i<80 && await statusOf('Swipe two')!=='missing';i++) await sleep(50);
  assert.equal(await statusOf('Swipe two'),'missing','Swipe left reveals delete');
  await page.evaluate("document.querySelector('#toast-action').click()");
  for (let i=0;i<80 && await statusOf('Swipe two')!=='todo';i++) await sleep(50);
  assert.equal(await statusOf('Swipe two'),'todo','Deleted task restored by undo');
  b = await box('Swipe two');
  await touch(path(b.x+b.w-40,b.cy,b.x+b.w-210,b.cy+3));
  await page.until("document.querySelector('.task-row.swipe-open')");
  await touch([[b.cx,b.cy]]);
  await page.until("!document.querySelector('.task-row.swipe-open')");
  assert.equal(await statusOf('Swipe two'),'todo','Tapping an open row closes it without completing');
  assert(await page.evaluate("!document.querySelector('.title-input')"),'Closing tap does not start a rename');
  const first = await box('Swipe two'), below = await box('Swipe four', false);
  await touch(path(first.cx,first.cy,first.cx,below.cy+below.h*0.4,14),{hold:650,step:30});
  for (let i=0;i<80 && (await orderOf()).indexOf('Swipe two') < (await orderOf()).indexOf('Swipe four');i++) await sleep(50);
  assert.deepEqual(await orderOf(),['Swipe one','Swipe three','Swipe four','Swipe two'],'Long-press drag reorders');
  assert(await page.evaluate("!document.querySelector('.drag-placeholder,.dragging') && !document.querySelector('.title-input')"),'Drag cleans up');
  await page.send('Emulation.setTouchEmulationEnabled',{enabled:false});
  await page.send('Emulation.setDeviceMetricsOverride',{width:1200,height:900,deviceScaleFactor:1,mobile:false});
  const top = await box('Swipe three'), next = await box('Swipe four', false);
  const mouse = (type,x,y) => page.send('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1,pointerType:'mouse'});
  const endY = next.cy + next.h * 0.4;
  await mouse('mousePressed',top.x+150,top.cy);
  for (const [x,y] of path(top.x+150,top.cy,top.x+150,endY,10)) { await mouse('mouseMoved',x,y); await sleep(16); }
  await mouse('mouseReleased',top.x+150,endY);
  for (let i=0;i<80 && (await orderOf())[1]!=='Swipe four';i++) await sleep(50);
  assert.deepEqual(await orderOf(),['Swipe one','Swipe four','Swipe three','Swipe two'],'Mouse drag reorders');
  await sleep(300);
  assert(await page.evaluate("!document.querySelector('.drag-placeholder,.dragging,.title-input')"),'Mouse drag leaves no rename or drag state');
  report('Swipe to complete, swipe actions, scroll safety, long-press and mouse reordering');

  await page.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  assert(await page.evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches"));
  await page.evaluate("[...document.querySelectorAll('.task-row')].find(r=>r.querySelector('.title-text').textContent==='Swipe three').querySelector('.check-button').click()");
  for (let i=0;i<80 && await statusOf('Swipe three')!=='completed';i++) await sleep(50);
  assert(await page.evaluate("!document.querySelector('canvas.confetti') && document.getAnimations().every(a => a.playState !== 'running' || !a.effect?.target?.closest?.('#tasks'))"),'No decorative motion with reduced motion');
  await page.evaluate(`import('./js/storage.js').then(s=>s.update(st=>{st.prefs.hideCompleted=false; st.tasks=st.tasks.filter(t=>!t.title.startsWith('Swipe'));}))`);
  report('Reduced motion keeps every action and removes decorative motion');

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
  revision = 1;
  await page.go(origin + '/outside');
  await page.evaluate(`(async()=>{const r=await navigator.serviceWorker.getRegistration('/DOMinate/'); await r.update()})()`);
  await page.until(`caches.keys().then(k=>k.some(x=>x.endsWith('-test-update-1')) && !k.includes(${JSON.stringify(shellCache)}))`);
  await page.go(); await installHelpers(page);
  assert.deepEqual(await page.evaluate('checks.fingerprint()'),beforeUpdate);
  report('Service worker update replaces only the scoped shell cache');
  await page.until(`navigator.serviceWorker.controller && document.querySelector('#use-template')`);
  await page.evaluate(`window.beforeUpdate = true; document.querySelector('#use-template').click()`);
  await page.until(`document.querySelector('#dialog').open`);
  revision = 2;
  await page.evaluate(`navigator.serviceWorker.getRegistration('/DOMinate/').then(r=>r.update())`);
  await page.until(`caches.keys().then(k=>k.some(x=>x.endsWith('-test-update-2')) && k.filter(x=>x.startsWith('dominate-shell-')).length===1)`);
  await sleep(2000);
  assert.equal(await page.evaluate('window.beforeUpdate'),true,'An open dialog must postpone the update reload');
  await page.evaluate(`document.querySelector('#close').click()`);
  for (let i=0;;i++) {
    assert(i < 100,'The open planner did not reload into the new version');
    if (await page.evaluate(`!window.beforeUpdate && document.readyState==='complete' && !!document.querySelector('#use-template')`).catch(() => false)) break;
    await sleep(60);
  }
  await page.until(`document.querySelector('#message').textContent==='Updated to the latest version.'`);
  await installHelpers(page);
  assert.deepEqual(await page.evaluate('checks.fingerprint()'),beforeUpdate);
  report('An open planner reloads into a new version when idle and keeps its data');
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
