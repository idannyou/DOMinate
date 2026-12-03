// Loaded by browser.mjs exclusively in its temporary Chrome profiles.
const M = await import('./js/model.js'), S = await import('./js/storage.js');
const T = await import('./js/timezone.js'), P = await import('./js/media-storage.js');
const B = await import('./js/backup.js'), E = await import('./js/editors.js'), U = await import('./js/ui.js');
const C = await import('./js/calendar.js'), G = await import('./js/pictures.js');
const { readState:read, update } = S;
const $ = selector => document.querySelector(selector);
const check = (condition,label) => { if (!condition) throw new Error(label); };
const eq = (a,b,label) => check(JSON.stringify(a) === JSON.stringify(b),label);
const later = () => new Promise(r=>setTimeout(r,15));
async function until(test,label) {
  for (let i=0;i<150;i++) { if (test()) return; await later(); }
  throw new Error(label);
}
async function fails(action,label) {
  let error;
  try { await action(); } catch(e) { error=e; }
  check(error,label);
}
async function imageFile() {
  const c = document.createElement('canvas');
  c.width = 2000; c.height = 1000;
  const ctx = c.getContext('2d');
  ctx.fillStyle='#3a7043'; ctx.fillRect(0,0,2000,1000);
  return new File([await new Promise(r=>c.toBlob(r,'image/png'))],'exercise.png',{type:'image/png'});
}
const future = '2027-02-04', tomorrow = T.shiftDay(future,1);
const find = (text,root=document) => [...root.querySelectorAll('button')].find(b=>[...b.childNodes].filter(n=>n.nodeType===Node.TEXT_NODE).map(n=>n.textContent).join('').trim() === text);
function failText() {
  const original=Storage.prototype.setItem;
  Storage.prototype.setItem=function(key,...rest) {
    if (key===S.key) throw new DOMException('Full','QuotaExceededError');
    return original.call(this,key,...rest);
  };
  return () => {Storage.prototype.setItem=original;};
}
const task = () => read().tasks.find(t=>t.assignedDate===future);
async function fingerprint() {
  const s=read(), summary=await P.pictureSummary();
  for (const t of s.tasks) {
    const hashes=[];
    for (const id of t.attachmentIds) {
      const p=await P.getPicture(id);
      check(p?.taskId===t.id,'Restored picture belongs to referencing task');
      const digest=await crypto.subtle.digest('SHA-256',await p.blob.arrayBuffer());
      hashes.push([...new Uint8Array(digest)].join('.'));
    }
    t.attachmentIds=hashes;
  }
  return { ...s, count:summary.count, bytes:summary.bytes };
}
window.checks = {
  async migration() {
    const s=read(), t=s.tasks[0];
    check(t.id==='legacy' && t.title==='Old note' && t.notes==='Original notes' && t.category==='Creative','Legacy fields');
    check(t.gif.endsWith('coffee.gif') && t.status==='completed' && !t.createdAt && !t.completedAt && !t.history.length,'Legacy times and GIF');
    check(t.assignedDate===s.migrationDate && s.prefs.layout==='board' && localStorage.getItem(S.legacyKey),'Original retained');
    check(!s.prefs.zone && s.migrationDate===T.dayInZone(T.deviceZone()),'Device-zone migration date');
  },
  async tasks() {
    E.editTemplate();
    const form=$('#dialog form');
    form.querySelector('input').value='75 Hard travel';
    form.querySelector('.template-item input').value='Water';
    form.querySelector('.template-item textarea').value='One gallon';
    find('Add another task',form).click();
    form.querySelectorAll('.template-item input')[1].value='Read';
    form.querySelectorAll('[aria-label="Move task up"]')[1].click();
    form.requestSubmit();
    await until(()=>read().templates.some(t=>t.name==='75 Hard travel'),'Save template');
    const id=read().templates.at(-1).id;
    eq(read().templates.at(-1).items.map(i=>i.title),['Read','Water'],'Reorder');
    await update(s=>M.applyTemplate(s,id,future));
    await fails(()=>update(s=>M.applyTemplate(s,id,future)),'Duplicate application');
    const t=task();
    for (const status of ['started','completed','todo','completed']) await update(s=>M.changeStatus(M.taskById(s,t.id),status));
    const old=read().tasks.find(x=>x.id===t.id);
    eq(old.history.map(e=>e.type),['started','completed','reopened','completed'],'Reopen history');
    check(old.startedAt===null && old.completedAt.endsWith('Z'),'Optional start');
    await update(s=>M.applyTemplate(s,id,tomorrow));
    await update(s=>{M.templateById(s,id).items[0].title='Updated'; M.copyTasks(s,future,'2027-02-08');});
    const copies=read().tasks.filter(x=>[tomorrow,'2027-02-08'].includes(x.assignedDate));
    check(copies.length===4 && copies.every(x=>x.id!==old.id && x.status==='todo' && !x.startedAt && !x.completedAt && !x.attachmentIds.length && !x.history.length),'Independent copies');
    check(M.taskById(read(),old.id).title==='Read','Template snapshots');
    await update(s=>{s.prefs.layout='list';});
    $('#use-template').click(); $('#dialog button[aria-label="Apply 75 Hard"]').click();
    await until(()=>!$('#dialog').open,'Two tap application');
    check(document.querySelectorAll('.task').length===6,'Applied to actual today alongside existing task');
    const checkbox=document.querySelectorAll('[role=checkbox]')[1]; checkbox.click();
    await until(()=>document.getElementById(checkbox.id).getAttribute('aria-checked')==='true','One tap completion');
    E.manageTemplate(id); find('Duplicate',$('#dialog')).click();
    await until(()=>read().templates.some(t=>t.name.endsWith('(copy)')),'Duplicate template');
    E.manageTemplate(read().templates.at(-1).id); find('Delete template',$('#dialog')).click(); find('Delete template',$('#dialog')).click();
    await until(()=>!read().templates.some(t=>t.name.endsWith('(copy)')),'Delete template');
  },
  async timezones() {
    const assigned=read().tasks.map(t=>t.assignedDate);
    eq(T.dayInZone('America/New_York','2026-12-03T21:00:00Z'),'2026-12-03','New York day');
    eq(T.dayInZone('Asia/Dubai','2026-12-03T21:00:00Z'),'2026-12-04','Dubai day');
    eq(T.dayInZone('Asia/Dubai','2026-12-03T19:59:59Z'),'2026-12-03','Before midnight');
    eq(T.dayInZone('Asia/Dubai','2026-12-03T20:00:00Z'),'2026-12-04','After midnight');
    eq(T.localTime('America/New_York','2026-03-08T06:59:00Z'),'1:59 AM','Before DST');
    eq(T.localTime('America/New_York','2026-03-08T07:00:00Z'),'3:00 AM','After DST');
    eq(T.localTime('America/New_York','2026-11-01T06:30:00Z'),'1:30 AM','Autumn DST');
    $('#zone-button').click(); const search=$('#dialog input'); search.value='Dubai'; search.dispatchEvent(new Event('input'));
    $('#dialog .zone-results button').click();
    await until(()=>read().prefs.zone==='Asia/Dubai','Choose city');
    eq(read().tasks.map(t=>t.assignedDate),assigned,'Assigned lists stay fixed');
    eq($('#hero-date').dateTime,T.dayInZone('Asia/Dubai'),'Today uses selected zone');
    const RealDate=Date;
    try {
      let instant='2027-02-12T19:59:59Z';
      window.Date=class extends RealDate {
        constructor(...args){super(...(args.length ? args : [instant]));}
        static now(){return RealDate.parse(instant);}
      };
      window.dispatchEvent(new Event('pageshow'));
      eq($('#hero-date').dateTime,'2027-02-12','Before returning across midnight');
      instant='2027-02-12T20:00:01Z';
      window.dispatchEvent(new Event('pageshow'));
      eq($('#hero-date').dateTime,'2027-02-13','Background return crosses Dubai midnight');
    } finally { window.Date=RealDate; window.dispatchEvent(new Event('pageshow')); }
    const day=T.dayInZone('Asia/Dubai',task().history[0].at);
    check(C.calendarData(read().tasks,'Asia/Dubai').get(day).events.some(e=>e.assigned===future),'Calendar cross-day activity');
  },
  async pictures() {
    const c=document.createElement('canvas'); c.width=32; c.height=16;
    const jpeg=new Uint8Array(await (await new Promise(r=>c.toBlob(r,'image/jpeg'))).arrayBuffer());
    // JPEG APP1 with a little-endian TIFF orientation tag set to 6 (90°).
    const exif=Uint8Array.of(255,225,0,34,69,120,105,102,0,0,73,73,42,0,8,0,0,0,1,0,18,1,3,0,1,0,0,0,6,0,0,0,0,0,0,0);
    const rotated=new File([jpeg.slice(0,2),exif,jpeg.slice(2)],'rotated.jpg',{type:'image/jpeg'});
    const processed=await (await import('./js/image-processing.js')).processImage(rotated);
    eq([processed.width,processed.height],[16,32],'EXIF orientation honored before resize');
    check(!(await processed.blob.text()).includes('Exif'),'Original metadata stripped');
    const id=task().id, f=await imageFile();
    G.taskPictures(id,true);
    const inputs=$('#dialog-body').querySelectorAll('input[type=file]');
    check(inputs[0].multiple && !inputs[0].hasAttribute('capture') && inputs[1].getAttribute('capture')==='environment','Library and camera controls');
    const selection=new DataTransfer(); selection.items.add(f); selection.items.add(new File([f],'second.png',{type:f.type}));
    inputs[0].files=selection.files; inputs[0].dispatchEvent(new Event('change'));
    await until(()=>M.taskById(read(),id).attachmentIds.length===2,'Select multiple files');
    await until(()=>$('#dialog .thumb img'),'Thumbnail preview');
    $('#dialog .thumb').click(); await until(()=>$('#dialog .full-photo')?.naturalWidth>0,'Enlarged photo');
    U.closeModal();
    const ids=M.taskById(read(),id).attachmentIds, p=await P.getPicture(ids[0]);
    check(p.blob instanceof Blob && p.thumbnail instanceof Blob && p.width===1600 && p.height===800,'Resizing and binary storage');
    check(!localStorage.getItem(S.key).includes('base64') && !localStorage.getItem(S.key).includes('image/webp'),'Lightweight text state');
    await update(s=>M.copyTasks(s,future,'2027-03-04',id));
    check(!read().tasks.at(-1).attachmentIds.length,'Picture-free copy');
    await P.removePicture(id,ids[1]); check(!await P.getPicture(ids[1]),'Picture deletion');
    const extra=M.makeTask(M.instruction('Disposable'),'2027-04-01');
    await update(s=>s.tasks.push(extra)); await P.addPicture(extra.id,f);
    const owned=M.taskById(read(),extra.id).attachmentIds[0];
    await P.removeTask(extra.id); check(!await P.getPicture(owned),'Task deletion cleans pictures');
    await fails(()=>P.addPicture(id,new File(['broken'],'broken.heic',{type:'image/heic'})),'Unreadable HEIC');
    await fails(()=>P.addPicture(id,new File(['x'],'file.txt',{type:'text/plain'})),'Unsupported file');
  },
  async failures() {
    const id=task().id, f=await imageFile(), initial=await fingerprint();
    const reset=failText();
    try { await fails(()=>P.addPicture(id,f),'Reference write quota'); } finally {reset();}
    eq(await fingerprint(),initial,'Reference failure rolls back Blob');
    const add=IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add=function(){throw new DOMException('Full','QuotaExceededError');};
    try {await fails(()=>P.addPicture(id,f),'Media quota');} finally {IDBObjectStore.prototype.add=add;}
    eq(await fingerprint(),initial,'Media write failure preserves old planner');
    const p=await P.getPicture(task().attachmentIds[0]), stranded={...p,id:M.uid()};
    await P.insertPicture(stranded);
    await P.flushCleanup(); check(await P.getPicture(stranded.id),'Interrupted upload kept');
    await P.recoverPicture(stranded.id,future);
    check(task().attachmentIds.includes(stranded.id),'Recover interrupted upload');
    const erase=IDBObjectStore.prototype.delete;
    IDBObjectStore.prototype.delete=function(){throw new Error('Interrupted');};
    try { check(!await P.removePicture(id,stranded.id),'Interrupted erase'); } finally {IDBObjectStore.prototype.delete=erase;}
    check(read().cleanup.includes(stranded.id) && !task().attachmentIds.includes(stranded.id),'Durable cleanup intent');
    await P.flushCleanup(); check(!await P.getPicture(stranded.id),'Cleanup retry');
    await update(s=>M.taskById(s,id).attachmentIds.push('absent'));
    await fails(()=>B.exportBackup(),'Missing picture reported');
    await P.removePicture(id,'absent');
  },
  async backup() {
    const file=await B.exportBackup(), initial=await fingerprint();
    const b=await B.inspectBackup(file);
    const invalid=JSON.parse(await file.text()); invalid.pictures[0].data='oops';
    await fails(()=>B.inspectBackup(new Blob([JSON.stringify(invalid)])),'Corrupt photo');
    await fails(()=>B.inspectBackup(new Blob(['{'])),'Corrupt JSON');
    invalid.version=10; await fails(()=>B.inspectBackup(new Blob([JSON.stringify(invalid)])),'Future backup');
    const reset=failText(); try { await fails(()=>B.restoreBackup(b),'Failed import'); } finally { reset(); }
    eq(await fingerprint(),initial,'Failed restore leaves live state intact');
    const partial=structuredClone(b);
    partial.pictures.push({...partial.pictures[0],id:M.uid()});
    const add=IDBObjectStore.prototype.add;
    let writes=0;
    IDBObjectStore.prototype.add=function(...args){
      if (++writes===2) throw new DOMException('Full','QuotaExceededError');
      return add.apply(this,args);
    };
    try { await fails(()=>B.restoreBackup(partial),'Quota during second staged picture'); }
    finally { IDBObjectStore.prototype.add=add; }
    eq(await fingerprint(),initial,'Failed staging rolls back the first picture');
    await B.restoreBackup(b);
    eq(await fingerprint(),initial,'Complete round trip');
  },
  async largeGallery() {
    const t=task(), p=await P.getPicture(t.attachmentIds[0]);
    const fake=M.makeTask(M.instruction('Gallery test'),future);
    for (let i=0;i<220;i++) {
      const id=M.uid(); await P.insertPicture({...p,id,taskId:fake.id}); fake.attachmentIds.push(id);
    }
    await update(s=>s.tasks.push(fake));
    await G.reviewPictures(future);
    eq(document.querySelectorAll('#dialog .thumb').length,24,'Bounded settings gallery');
    await until(()=>!!$('#dialog .thumb img'),'Lazy gallery loaded');
    G.taskPictures(fake.id,true);
    await until(()=>!!$('#dialog .thumb img'),'Task gallery loaded');
    check(document.querySelectorAll('#dialog .thumb img').length < 60,'Offscreen thumbnails deferred');
    U.closeModal(); await P.removeTask(fake.id);
    eq((await P.pictureKeys()).length,1,'Bulk cleanup');
  },
  async concurrent(title) { for (let i=0;i<8;i++) await update(s=>s.tasks.push(M.makeTask(M.instruction(title+i),future))); },
  bothTabs() {return ['Right','Left'].every(title=>read().tasks.filter(t=>t.title.startsWith(title)).length===8);},
  async backupText() {return (await B.exportBackup()).text();},
  async restoreText(text) {await B.restoreBackup(await B.inspectBackup(new Blob([text])));},
  fingerprint,
  async offline() {
    check(read().prefs.zone==='Asia/Dubai','Zone persisted after reload');
    const date='2028-01-01';
    await update(s=>{M.applyTemplate(s,'75-hard',date);s.prefs.zone='Asia/Tokyo';M.changeStatus(s.tasks.at(-1),'completed');});
    await P.addPicture(read().tasks.at(-1).id,await imageFile());
    check(await B.inspectBackup(await B.exportBackup()),'Offline backup with pictures');
    check(T.zones().includes('Asia/Tokyo'),'Offline zone list');
  },
  async noMedia() {
    await fails(()=>P.database(),'Unavailable IndexedDB');
    await update(s=>s.tasks.push(M.makeTask(M.instruction('Text without pictures'),T.dayInZone(T.deviceZone()))));
    await until(()=>document.body.innerText.includes('Text without pictures'),'Text still renders');
    $('nav [data-view=Settings]').click();
    await until(()=>document.body.innerText.includes('Picture storage is unavailable'),'Clear picture availability');
  }
};
