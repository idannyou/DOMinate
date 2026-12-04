// Loaded by browser.mjs exclusively in its temporary Chrome profiles.
const M = await import('./js/model.js'), S = await import('./js/storage.js');
const T = await import('./js/timezone.js'), P = await import('./js/media-storage.js');
const B = await import('./js/backup.js'), E = await import('./js/editors.js'), U = await import('./js/ui.js');
const C = await import('./js/calendar.js'), G = await import('./js/pictures.js');
const TA = await import('./js/task-actions.js');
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
    check(document.querySelectorAll('.task').length===7,'Applied to actual today alongside existing task');
    const checkbox=document.querySelectorAll('[role=checkbox]')[1]; checkbox.click();
    await until(()=>document.getElementById(checkbox.id).getAttribute('aria-checked')==='true','One tap completion');
    E.manageTemplate(id); find('Duplicate',$('#dialog')).click();
    await until(()=>read().templates.some(t=>t.name.endsWith('(copy)')),'Duplicate template');
    E.manageTemplate(read().templates.at(-1).id); find('Delete template',$('#dialog')).click(); find('Delete template',$('#dialog')).click();
    await until(()=>!read().templates.some(t=>t.name.endsWith('(copy)')),'Delete template');
  },
  async templateReuse() {
    const day = $('#hero-date').dateTime;
    const saved = read();
    saved.applied.push({ id:'morning', day });
    localStorage.setItem(S.key, JSON.stringify(saved));
    $('#use-template').click();
    const choice = $('#dialog [aria-label="Apply Morning reset"]');
    check(choice && !choice.disabled,'A previously cleared day allows template use');
    choice.click();
    await until(()=>!$('#dialog').open,'Apply template on a previously cleared day');

    const morningTasks = () => read().tasks.filter(t=>t.templateId==='morning' && t.assignedDate===day);
    const originals = morningTasks();
    for (const task of originals.slice(1)) await P.removeTask(task.id);
    await until(()=>$('#quick-templates [aria-label="Add 2 missing tasks from Morning reset"]'),'A partly deleted template offers its missing tasks');
    await update(s=>M.applyTemplate(s,'morning',day));
    eq(morningTasks().map(t=>t.title),originals.map(t=>t.title),'Only missing tasks return, in template order');
    check(morningTasks()[0].id===originals[0].id,'The remaining task is kept, not duplicated');
    await fails(()=>update(s=>M.applyTemplate(s,'morning',day)),'A complete template cannot be applied twice');
    for (const task of morningTasks()) await P.removeTask(task.id);
    const quick = $('#quick-templates [aria-label="Apply Morning reset"]');
    check(quick && !quick.disabled,'Deleting the last task enables its quick template');
    quick.click();
    await until(()=>morningTasks().length===originals.length,'Recreate the full template on the same day');
    check(morningTasks().every(t=>originals.every(old=>old.id!==t.id)),'Reapplied tasks have fresh IDs');
    await fails(()=>update(s=>M.applyTemplate(s,'75-hard',day)),'Other templates on that date keep duplicate protection');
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
  async carryForward() {
    const RealDate = Date, first = '2031-12-30';
    const ids = [];
    let instant = first + 'T19:58:00Z'; // 23:58 in the planner's selected Dubai zone
    const resume = () => window.dispatchEvent(new Event('pageshow'));
    try {
      window.Date = class extends RealDate {
        constructor(...args){super(...(args.length ? args : [instant]));}
        static now(){return RealDate.parse(instant);}
      };
      resume();
      async function add(name, enabled) {
        $('.composer-more').click();
        const editor = $('#dialog form'), option = editor.querySelector('[type=checkbox]');
        check(!option.checked,'Carry forward defaults off');
        editor.querySelector('[type=text]').value = name;
        if (enabled) option.click();
        editor.requestSubmit();
        await until(()=>!$('#dialog').open,'Save carry preference');
        const id = read().tasks.at(-1).id;
        ids.push(id); return id;
      }
      const fixed = await add('Stay here',false), active = await add('Draft proposal',true);
      const pending = await add('Send invoice',true), done = await add('File receipt',true);
      const get = id => M.taskById(read(),id);
      const row = id => document.getElementById('check-'+id)?.closest('.task');
      row(active).querySelector('[aria-label^="Actions for"]').click();
      find('Start task',$('#dialog')).click();
      await until(()=>!$('#dialog').open,'Start task before midnight');
      await P.addPicture(active,await imageFile());
      const started = get(active);
      row(done).querySelector('.check-button').click();
      await until(()=>get(done).status==='completed','Finish before midnight');
      const next = M.makeTask(M.instruction('Scheduled later'),'2032-01-08');
      next.carryForward = true; ids.push(next.id);
      await update(s=>{delete M.taskById(s,fixed).carryForward; s.tasks.push(next);}); // older v2 record
      instant = first + 'T20:01:00Z';
      resume();
      await until(()=>get(active).assignedDate==='2031-12-31','Roll on selected-zone midnight');
      eq([get(fixed).assignedDate,get(done).assignedDate,get(next.id).assignedDate],[first,first,'2032-01-08'],'Fixed, completed and future tasks do not roll');
      eq([get(active).id,get(active).startedAt,get(active).history,get(active).attachmentIds],
        [started.id,started.startedAt,started.history,started.attachmentIds],'Roll the same task without losing start, history or photos');
      check(row(active).innerText.includes('Carried from Dec 30') && row(active).innerText.includes('Started Dec 30 · 11:58 PM'),'Show origin separately from actual local start');
      check(!row(pending).querySelector('time') && !get(pending).startedAt,'No invented start');
      row(pending).querySelector('[aria-label^="Actions for"]').click();
      find('Edit task',$('#dialog')).click();
      const option = $('#dialog input[type=checkbox]');
      check(option.checked,'Editor remembers opt-in');
      option.click(); $('#dialog form').requestSubmit();
      await until(()=>!$('#dialog').open,'Turn off carry forward');
      instant = '2032-01-04T10:00:00Z';
      resume(); resume();
      await until(()=>get(active).assignedDate==='2032-01-04','Catch up across missed days');
      eq(get(active).originalDate,first,'Retain original date across multiple carries');
      eq(get(pending).assignedDate,'2031-12-31','Opt-out stays put');
      check(!row(pending) && read().tasks.filter(t=>t.id===active).length===1 && $('#fraction').textContent==='0 of 1 complete','Daily checklist counts carried task only once');
      await B.restoreBackup(await B.inspectBackup(await B.exportBackup()));
      check(get(active).carryForward && get(active).originalDate===first && get(active).startedAt===started.startedAt,'Carry metadata survives backup restore');
      row(active).querySelector('.check-button').click();
      await until(()=>get(active).status==='completed','Finish carried task');
      instant = '2032-01-05T10:00:00Z'; resume();
      eq(get(active).assignedDate,'2032-01-04','Completion stops rollover');
      await update(s=>M.copyTasks(s,'2032-01-04','2032-01-07',active));
      const copy = read().tasks.at(-1); ids.push(copy.id);
      check(!copy.carryForward && !copy.originalDate && !copy.startedAt,'Copies start fresh, not carried');
      await update(s=>{
        M.applyTemplate(s,'morning',first);
        for (const t of s.tasks.filter(t=>t.templateId==='morning' && t.assignedDate===first)) {
          ids.push(t.id); t.carryForward = true;
        }
      });
      check(read().applied.some(a=>a.id==='morning' && a.day===first),'Carry does not erase the original template application');
      check(!read().applied.some(a=>a.id==='morning' && a.day==='2032-01-05'),'Carry does not use up today’s template');
    } finally {
      window.Date = RealDate;
      for (const id of ids) await P.removeTask(id);
      resume();
    }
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
  async timeline() {
    const source = task();
    const original = await P.getPicture(source.attachmentIds[0]);
    const earlier = M.makeTask(M.instruction('Morning walk'),'2027-01-01');
    // A late upload belongs under the older task even across a zone boundary.
    const late = {...original, id:M.uid(), taskId:earlier.id, createdAt:'2028-06-01T22:05:00Z'};
    await P.insertPicture(late);
    earlier.attachmentIds.push(late.id, 'missing-timeline-picture');
    const newer = {...original, id:M.uid(), createdAt:'2029-08-20T09:00:00Z'};
    await P.insertPicture(newer);
    const orphan = {...original,id:M.uid()};
    await P.insertPicture(orphan);
    await update(s => { s.tasks.push(earlier); M.taskById(s,source.id).attachmentIds.push(newer.id); });
    $('nav [data-view=Calendar]').click();
    await until(()=>!$('#calendar-switch').hidden,'Calendar view switch');
    $('#show-photos').click();
    await until(()=>$('#photo-timeline .thumb img')?.naturalWidth,'Timeline thumbnails');
    const tiles=[...document.querySelectorAll('#photo-timeline .thumb')];
    eq(tiles.map(b=>b.dataset.id),[newer.id,original.id,late.id],'Assigned day grouping, added time ordering, valid links only');
    eq([...document.querySelectorAll('.photo-day time')].map(t=>t.dateTime),[source.assignedDate,earlier.assignedDate],'Assigned day headers');
    tiles[0].focus(); tiles[0].click();
    await until(()=>$('#dialog .full-photo')?.naturalWidth,'Full timeline picture');
    check($('#dialog-title').textContent===source.title && $('#dialog [aria-label="Previous photo"]').disabled,'First picture details');
    $('#dialog [aria-label="Next photo"]').click();
    $('#dialog [aria-label="Previous photo"]').click();
    const image = $('#dialog .full-photo');
    const touch = x => new Touch({identifier:1, target:image, clientX:x, clientY:80});
    image.dispatchEvent(new TouchEvent('touchstart',{touches:[touch(200)]}));
    image.dispatchEvent(new TouchEvent('touchend',{changedTouches:[touch(80)]}));
    eq($('#dialog').dataset.photoId,original.id,'Horizontal swipe advances one photo');
    $('#dialog').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
    await until(()=>$('#dialog').dataset.photoId===late.id,'Viewer navigation across days');
    check($('#dialog .photo-added').textContent.includes('June 2, 2028 at 2:05 AM') && $('#dialog-title').textContent===earlier.title,'Dubai addition time and task title');
    $('#dialog .photo-caption .secondary').click();
    await until(()=>!$('#dialog').open && !$('#daily').hidden && $('#hero-date').dateTime===earlier.assignedDate,'Jump to assigned checklist');
    check($('#tasks').innerText.includes(earlier.title) && document.activeElement===$('#list-title'),'Checklist visible and focused');
    await P.removeTask(earlier.id);
    await P.removePicture(source.id,newer.id);
    await P.erasePicture(orphan.id);
    $('#show-photos').click();
    await until(()=>document.querySelectorAll('#photo-timeline .thumb').length===1,'Deleted pictures disappear');
    $('#show-calendar').click();
    $('nav [data-view=Today]').click();
    await until(()=>read().prefs.view==='Today','Return from photo timeline');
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
    U.closeModal();
    $('nav [data-view=Calendar]').click();
    await until(()=>!$('#calendar-switch').hidden,'Open big timeline');
    $('#show-photos').click();
    await until(()=>document.querySelectorAll('#photo-timeline .thumb').length===24,'Bounded timeline');
    const first=$('#photo-timeline .thumb').dataset.id;
    find('Older photos',$('#photo-timeline')).click();
    check($('#photo-timeline .thumb').dataset.id!==first && document.activeElement===$('#photo-timeline .thumb'),'Older timeline page');
    find('Newer photos',$('#photo-timeline')).click();
    eq($('#photo-timeline .thumb').dataset.id,first,'Return to newest page');
    $('#show-calendar').click();
    await P.removeTask(fake.id);
    eq((await P.pictureKeys()).length,1,'Bulk cleanup');
  },
  async streakRules() {
    const mk = (assignedDate, status) => ({ assignedDate, status });
    eq(M.streaks([mk('2030-01-01','completed'),mk('2030-01-02','completed'),mk('2030-01-04','completed'),mk('2030-01-05','todo'),
      mk('2030-01-06','completed'),mk('2030-01-07','todo'),mk('2030-01-09','todo')],'2030-01-07'),{current:1,longest:3},'Rest days skip, unfinished days break, today and future stay open');
    eq(M.streaks([mk('2030-01-01','completed'),mk('2030-01-02','completed'),mk('2030-01-02','completed')],'2030-01-02'),{current:2,longest:2},'Completed today extends the streak');
    eq(M.streaks([],'2030-01-02'),{current:0,longest:0},'No history');
    const legacy = read();
    delete legacy.prefs.celebrations; delete legacy.prefs.hideCompleted;
    for (const t of legacy.templates) delete t.repeat;
    check(M.validate(structuredClone(legacy)),'Saved data without the new optional fields stays valid');
    const combined = () => M.instruction('Complete two 45-minute workouts','Do at least one workout outdoors.');
    const oldTask = { ...M.makeTask(M.instruction('read'),'2030-01-01','75-hard') };
    const starters = { tasks:[oldTask], templates:[{ id:'75-hard', items:[combined(), M.instruction('Read')] }, { id:'mine', items:[combined()] }] };
    M.upgrade(M.upgrade(starters));
    eq(starters.templates[0].items.map(i => i.title),['45-minute indoor workout','45-minute outdoor workout','Read'],'Bundled 75 Hard gets separate workouts once');
    eq(starters.templates[1].items.length,1,'Personal templates are untouched');
    eq(starters.templates[0].items.map(i => i.id),['75-hard:0','75-hard:1','75-hard:2'],'Template steps get stable IDs');
    check(oldTask.templateItemId === '75-hard:2','Older template tasks are linked to their step by name');
    const edited = { tasks:[], templates:[{ id:'75-hard', items:[M.instruction('Complete two 45-minute workouts','My gym plan')] }] };
    eq(M.upgrade(edited).templates[0].items[0].notes,'My gym plan','Edited workout steps are kept');
    check(read().templates.every(t => t.items.every(i => i.id)),'Saved planners get step IDs on read');
    const bad = structuredClone(legacy);
    bad.templates[0].repeat = { start:'2030-01-01', end:null, days:[] };
    await fails(() => M.validate(bad),'Empty schedule rejected');
    bad.templates[0].repeat = { start:'2030-01-05', end:'2030-01-01', days:[1] };
    await fails(() => M.validate(bad),'Backwards range rejected');
    bad.templates[0].repeat = { start:'2030-01-05', end:null, days:[1], challenge:true };
    await fails(() => M.validate(bad),'Challenge needs an end');
    bad.prefs.celebrations = 'yes';
    delete bad.templates[0].repeat;
    await fails(() => M.validate(bad),'Preference type checked');
  },
  async recurring() {
    const RealDate = Date, resume = () => window.dispatchEvent(new Event('pageshow'));
    const extra = [], templates = ['daily-test','weekday-test','challenge-test'];
    let instant = '2033-03-07T21:30:00Z'; // 01:30 on March 8 in the selected Dubai zone
    try {
      window.Date = class extends RealDate {
        constructor(...args){super(...(args.length ? args : [instant]));}
        static now(){return RealDate.parse(instant);}
      };
      $('nav [data-view=Today]').click();
      resume();
      const today = T.dayInZone('Asia/Dubai');
      check(read().prefs.zone==='Asia/Dubai' && today==='2033-03-08' && T.dayInZone('America/New_York')==='2033-03-07','Planner zone decides the day');
      const manual = M.makeTask(M.instruction('Dentist'),today);
      const past = M.makeTask(M.instruction('Finished yesterday'),T.shiftDay(today,-1));
      M.changeStatus(past,'completed');
      extra.push(manual.id,past.id);
      await update(s => {
        s.tasks.push(manual,past);
        s.templates.push({ id:'daily-test', name:'Daily test', items:[M.instruction('Cold shower'),M.instruction('Journal')], repeat:{ start:T.shiftDay(today,-5), end:null, days:[0,1,2,3,4,5,6] } },
          { id:'weekday-test', name:'Weekday test', items:[M.instruction('Team sync')], repeat:{ start:today, end:null, days:[M.weekday(T.shiftDay(today,1))] } },
          { id:'challenge-test', name:'3 day test', items:[M.instruction('Push-ups')], repeat:{ start:today, end:T.shiftDay(today,2), days:[0,1,2,3,4,5,6], challenge:true } });
      });
      const on = (id, day) => read().tasks.filter(t => t.templateId === id && t.assignedDate === day);
      eq(on('daily-test',today).map(t => t.title),['Cold shower','Journal'],'Daily template creates today’s tasks');
      check(!on('daily-test',T.shiftDay(today,-1)).length && !on('daily-test',T.shiftDay(today,-5)).length,'Past days are not backfilled');
      check(!on('weekday-test',today).length,'Unscheduled weekday skipped');
      eq(on('challenge-test',today).length,1,'Challenge day one');
      await until(() => $('#tasks').textContent.includes('Day 1 of 3') && $('#hero-description').textContent.startsWith('Day 1 of 3'),'Challenge progress on tasks and hero');
      await S.reconcileDay(); await update(() => {}); resume();
      eq(on('daily-test',today).length,2,'Repeated saves never duplicate');
      await fails(() => update(s => M.applyTemplate(s,'daily-test',today)),'Manual application cannot duplicate generated tasks');
      for (const t of on('daily-test',today)) await P.removeTask(t.id);
      await update(() => {}); resume();
      check(!on('daily-test',today).length,'Deleted generated tasks stay deleted');
      check(M.taskById(read(),manual.id) && M.taskById(read(),past.id).history.length === 1,'Manual tasks and completion history preserved');
      instant = '2033-03-08T21:30:00Z'; resume();
      const next = T.shiftDay(today,1);
      await until(() => on('daily-test',next).length === 2 && on('weekday-test',next).length === 1,'Next planner day is generated on return');
      await until(() => $('#tasks').textContent.includes('Day 2 of 3'),'Challenge day two');
      instant = '2033-03-10T21:30:00Z'; resume();
      const after = T.shiftDay(today,3);
      await until(() => on('daily-test',after).length === 2,'Daily schedule continues after a gap');
      check(!on('challenge-test',after).length && !on('challenge-test',T.shiftDay(today,2)).length,'Challenge ends on time and missed days are not backfilled');
      E.manageTemplate('daily-test'); find('Duplicate',$('#dialog')).click();
      await until(() => read().templates.some(t => t.name === 'Daily test (copy)'),'Duplicate template');
      const copy = read().templates.find(t => t.name === 'Daily test (copy)');
      check(!copy.repeat,'Duplicates do not inherit the schedule');
      templates.push(copy.id);
    } finally {
      window.Date = RealDate;
      for (const t of read().tasks.filter(t => extra.includes(t.id) || templates.includes(t.templateId))) await P.removeTask(t.id);
      await update(s => { s.templates = s.templates.filter(t => !templates.includes(t.id)); });
      resume();
    }
  },
  async delight() {
    const RealDate = Date, resume = () => window.dispatchEvent(new Event('pageshow'));
    let instant = '2034-05-10T08:00:00Z';
    let day;
    const dayTasks = () => read().tasks.filter(t => t.assignedDate === day);
    const row = title => [...document.querySelectorAll('#tasks .task-row')].find(r => r.querySelector('.title-text').textContent === title);
    const byTitle = title => dayTasks().find(t => t.title === title);
    try {
      window.Date = class extends RealDate {
        constructor(...args){super(...(args.length ? args : [instant]));}
        static now(){return RealDate.parse(instant);}
      };
      $('nav [data-view=Today]').click();
      resume();
      day = T.dayInZone('Asia/Dubai');
      await until(() => $('#hero-date').dateTime === day && !$('#tasks .empty').hidden,'Fresh day shows the empty state');
      const input = $('#new-task');
      for (const title of ['Alpha','Bravo','Charlie']) {
        input.value = title; input.dispatchEvent(new Event('input'));
        $('.composer').requestSubmit();
        await until(() => byTitle(title),'Inline add ' + title);
      }
      eq([...document.querySelectorAll('#tasks .task-list:not(.done-list) .title-text')].map(n => n.textContent),['Alpha','Bravo','Charlie'],'Rows appear in order');
      check(input.value === '' && $('#tasks .empty').hidden,'Composer clears');
      input.value = '   '; $('.composer').requestSubmit(); await later();
      eq(dayTasks().length,3,'Blank titles ignored');

      row('Alpha').querySelector('.task-title').click();
      let field = $('.title-input');
      check(document.activeElement === field,'Rename field focused');
      field.value = 'Nope'; field.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
      check(!$('.title-input') && byTitle('Alpha'),'Escape cancels a rename');
      row('Alpha').querySelector('.task-title').click();
      field = $('.title-input'); field.value = '  Alpha prime '; field.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
      await until(() => byTitle('Alpha prime'),'Inline rename saves trimmed text');
      check(document.activeElement === row('Alpha prime').querySelector('.task-title'),'Focus returns to the title');

      const bravoCheck = row('Bravo').querySelector('.check-button');
      bravoCheck.focus();
      bravoCheck.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',altKey:true,bubbles:true}));
      await until(() => dayTasks()[0].title === 'Bravo' && $('#tasks .task-row .title-text').textContent === 'Bravo','Alt+Up reorders');
      check(document.activeElement === bravoCheck,'Focus stays with the moved task');
      row('Bravo').querySelector('.menu-button').click();
      $('#dialog [aria-label="Move down"]').click();
      await until(() => dayTasks()[1].title === 'Bravo','Menu reorder');
      U.closeModal();

      row('Charlie').querySelector('.check-button').click();
      await until(() => byTitle('Charlie').status === 'completed' && !$('#toast-action').hidden,'Completion offers undo');
      $('#toast-action').click();
      await until(() => byTitle('Charlie').status === 'todo','Undo completion');
      check(!byTitle('Charlie').history.length && byTitle('Charlie').completedAt === null,'Undo leaves no reopen record');
      row('Charlie').querySelector('.check-button').click();
      await until(() => byTitle('Charlie').status === 'completed','Complete again');
      document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,bubbles:true}));
      await until(() => byTitle('Charlie').status === 'todo','Ctrl+Z undoes');

      row('Charlie').querySelector('.check-button').click();
      await until(() => $('.done-list').contains(row('Charlie')) && $('.done-count').textContent === '1','Completed task settles into the completed group');
      $('.done-toggle').click();
      await until(() => read().prefs.hideCompleted === true && $('.done-wrap').hidden && $('.done-toggle').getAttribute('aria-expanded') === 'false','Collapse completed');
      $('.done-toggle').click();
      await until(() => read().prefs.hideCompleted === false && !$('.done-wrap').hidden,'Expand completed');

      const bravoId = byTitle('Bravo').id;
      row('Bravo').querySelector('.menu-button').click();
      find('Move to another day',$('#dialog')).click();
      [...document.querySelectorAll('#dialog .choice')].find(b => b.textContent.startsWith('Tomorrow')).click();
      await until(() => M.taskById(read(),bravoId).assignedDate === T.shiftDay(day,1) && !row('Bravo'),'Move to tomorrow');
      $('#toast-action').click();
      await until(() => M.taskById(read(),bravoId).assignedDate === day && row('Bravo'),'Undo move');

      localStorage.removeItem('dominate.celebrated.v1');
      for (const b of [...document.querySelectorAll('.task-list:not(.done-list) .check-button[aria-checked=false]')]) b.click();
      await until(() => dayTasks().every(t => t.status === 'completed') && $('.stamp-layer'),'Finishing the day stamps it');
      eq($('.stamp-layer').textContent,'DOMINATED','Stamp text');
      check(JSON.parse(localStorage.getItem('dominate.celebrated.v1')).includes(day) && !$('#day-stamp').hidden,'Day remembered and marked');
      check(Number($('#streak-count').textContent) >= 1 && $('#streak').classList.contains('active'),'Streak counts the day');
      $('.stamp-layer').remove();
      const again = byTitle('Bravo').id;
      document.getElementById('check-' + again).click();
      await until(() => M.taskById(read(),again).status === 'todo','Reopen');
      document.getElementById('check-' + again).click();
      await until(() => M.taskById(read(),again).status === 'completed','Finish again');
      await later();
      check(!$('.stamp-layer'),'Revisited days do not celebrate twice');

      instant = '2034-05-11T08:00:00Z'; resume();
      day = T.dayInZone('Asia/Dubai');
      await until(() => !$('canvas.confetti') && !$('.stamp-layer'),'Earlier effects finish');
      await update(s => { s.prefs.celebrations = false; s.tasks.push(M.makeTask(M.instruction('Quiet'),day)); });
      await until(() => row('Quiet'),'Next day task');
      row('Quiet').querySelector('.check-button').click();
      await until(() => byTitle('Quiet').status === 'completed','Complete with celebrations off');
      await later();
      check(!$('.stamp-layer') && !$('canvas.confetti'),'Celebrations can be turned off');
      await update(s => { delete s.prefs.celebrations; });

      const keeper = M.makeTask(M.instruction('With photo'),day);
      await update(s => s.tasks.push(keeper));
      await P.addPicture(keeper.id,await imageFile());
      const photo = M.taskById(read(),keeper.id).attachmentIds[0];
      await until(() => row('With photo'),'Photo task row');
      row('With photo').querySelector('.menu-button').click();
      find('Delete task',$('#dialog')).click();
      check($('#dialog-title').textContent === 'Delete task?','Tasks with pictures confirm first');
      find('Delete task',$('#dialog')).click();
      await until(() => !read().tasks.some(t => t.id === keeper.id) && !$('#toast-action').hidden,'Delete offers undo');
      check(await P.getPicture(photo),'Pictures wait for the undo window');
      $('#toast-action').click();
      await until(() => read().tasks.find(t => t.id === keeper.id)?.attachmentIds[0] === photo,'Undo restores the task and its picture');
      await TA.deleteTask(keeper.id);
      window.dispatchEvent(new Event('pagehide'));
      for (let i = 0; i < 100 && await P.getPicture(photo); i++) await later();
      check(!await P.getPicture(photo) && !read().cleanup.includes(photo),'Picture erased once the deletion is final');
    } finally {
      window.Date = RealDate;
      for (const t of read().tasks.filter(t => t.assignedDate >= '2034-05-10' && t.assignedDate <= '2034-05-12')) await P.removeTask(t.id);
      resume();
    }
  },
  async challenges() {
    const RealDate = Date, resume = () => window.dispatchEvent(new Event('pageshow'));
    const ids = ['gen-10','gen-weeks','gen-short'];
    let instant = '2035-06-04T08:00:00Z';
    const card = id => $('#challenges .challenge-card[data-id="' + id + '"]');
    const on = (id, day) => read().tasks.filter(t => t.templateId === id && t.assignedDate === day);
    try {
      window.Date = class extends RealDate {
        constructor(...args){super(...(args.length ? args : [instant]));}
        static now(){return RealDate.parse(instant);}
      };
      $('nav [data-view=Today]').click();
      resume();
      const today = T.dayInZone('Asia/Dubai');
      const items = ['Walk','Stretch','Read'].map((title, i) => ({ ...M.instruction(title), id:'step-' + i }));
      await update(s => {
        s.templates.push({ id:'gen-10', name:'Ten day test', items, repeat:{ start:today, end:T.shiftDay(today,9), days:[0,1,2,3,4,5,6], challenge:true, restart:true } },
          { id:'gen-weeks', name:'Run plan', items:[M.instruction('Run')], repeat:{ start:today, end:T.shiftDay(today,13), days:[1,3,5], challenge:true } });
      });
      await until(() => card('gen-10') && card('gen-10').textContent.includes('Day 1 of 10'),'Generic challenge card appears');
      eq(on('gen-10',today).map(t => t.templateItemId),['step-0','step-1','step-2'],'Each task records the step it came from');
      check(card('gen-10').querySelectorAll('.challenge-strip li').length === 7 && card('gen-10').querySelector('.challenge-toggle').textContent.includes('Show all 10 days'),'Strip shows the first week and the full overview is one tap away');
      check($('#tasks').textContent.includes('Ten day test · Day 1 of 10'),'Tasks show the challenge they belong to');
      const weeks = read().templates.find(t => t.id === 'gen-weeks');
      eq([M.sessions(weeks.repeat).length, M.sessionUnit(weeks.repeat)],[6,'Session'],'Weekday challenges count sessions');
      check(E.repeatSummary(weeks, today).startsWith('2-week challenge · Mon, Wed, Fri'),'Weekday challenge summary');

      const [walk, stretch, readTask] = on('gen-10',today);
      await TA.renameTask(walk.id,'Long walk');
      await TA.deleteTask(stretch.id);
      await until(() => card('gen-10').querySelector('.challenge-note.missing')?.textContent.includes('1 task missing'),'Missing task is noticed after a deletion');
      check(!card('gen-10').textContent.includes('2 tasks missing'),'A renamed task still belongs to its step');
      find('Add back',card('gen-10')).click();
      await until(() => on('gen-10',today).length === 3,'Add back restores the task');
      eq(on('gen-10',today).map(t => t.templateItemId),['step-0','step-1','step-2'],'Restored task returns to its place without duplicates');
      await until(() => !card('gen-10').querySelector('.challenge-note.missing'),'Notice clears');
      await fails(() => TA.addBack('gen-10',today),'Adding back a complete day is refused');
      await P.removeTask(readTask.id);
      E.pickTemplate(today);
      const choice = $('#dialog [aria-label="Add 1 missing task from Ten day test"]');
      check(choice && !choice.disabled,'Use template offers only the missing task');
      choice.click();
      await until(() => !$('#dialog').open && on('gen-10',today).length === 3,'Missing task added from the template dialog');
      E.pickTemplate(today);
      check($('#dialog [aria-label="Already added Ten day test"]').disabled,'A complete template is marked as added');
      U.closeModal();

      E.editTemplate('gen-10');
      $('#dialog .template-item input').value = 'Brisk walk';
      $('#dialog form').requestSubmit();
      await until(() => read().templates.find(t => t.id === 'gen-10').items[0].title === 'Brisk walk','Edit template');
      eq(read().templates.find(t => t.id === 'gen-10').items.map(i => i.id),['step-0','step-1','step-2'],'Editing a template keeps step IDs');
      check(!M.missingItems(read(),read().templates.find(t => t.id === 'gen-10'),today).length,'Renamed steps are not treated as missing');

      instant = '2035-06-05T08:00:00Z'; resume();
      const next = T.shiftDay(today,1);
      await until(() => on('gen-10',next).length === 3 && card('gen-10').textContent.includes('Day 2 of 10'),'Next day is generated');
      await until(() => card('gen-10').querySelector('.challenge-note.missed')?.textContent.includes('Day 1 was missed'),'A missed day offers to start over');
      find('Start over',card('gen-10')).click();
      await until(() => read().templates.find(t => t.id === 'gen-10').repeat.start === next && card('gen-10').textContent.includes('Day 1 of 10'),'Start over makes today day 1');
      eq(read().templates.find(t => t.id === 'gen-10').repeat.end,T.shiftDay(next,9),'Start over keeps the length');
      check(!card('gen-10').querySelector('.challenge-note.missed'),'Restart notice clears');
      $('#toast-action').click();
      await until(() => read().templates.find(t => t.id === 'gen-10').repeat.start === today,'Start over can be undone');

      card('gen-10').querySelector('.challenge-toggle').click();
      await until(() => !card('gen-10').querySelector('.challenge-detail').hidden,'Overview opens');
      const detail = card('gen-10').querySelector('.challenge-detail');
      const cells = state => detail.querySelectorAll('.challenge-grid .cell.' + state).length;
      eq([cells('missed'), cells('today'), cells('ahead')],[1,1,8],'Overview shows missed, today, and ahead');

      const last = { ...M.instruction('Plank'), id:'plank' };
      const done = day => { const t = M.makeTask(last, day, 'gen-short', 'plank'); M.changeStatus(t,'completed'); return t; };
      await update(s => {
        s.templates.push({ id:'gen-short', name:'Three day plank', items:[last], repeat:{ start:T.shiftDay(next,-2), end:next, days:[0,1,2,3,4,5,6], challenge:true } });
        s.tasks.push(done(T.shiftDay(next,-2)), done(T.shiftDay(next,-1)));
        s.applied.push({ day:T.shiftDay(next,-2), id:'gen-short' }, { day:T.shiftDay(next,-1), id:'gen-short' });
      });
      await S.reconcileDay(); resume();
      await until(() => $('#challenges .challenge-more:not([hidden])')?.textContent === 'Show 1 more challenge','A third challenge is tucked behind one button');
      $('#challenges .challenge-more').click();
      await until(() => card('gen-short')?.textContent.includes('Day 3 of 3'),'Final day of a short challenge');
      const plank = on('gen-short',next)[0];
      document.getElementById('check-' + plank.id).click();
      await until(() => $('#message').textContent === 'Three day plank dominated: 3 of 3 days.','Finishing a perfect challenge is announced');
      await until(() => $('.stamp-layer small')?.textContent === 'Three day plank · 3 of 3','Challenge stamp names the challenge');
    } finally {
      window.Date = RealDate;
      for (const t of read().tasks.filter(t => ids.includes(t.templateId))) await P.removeTask(t.id);
      await update(s => { s.templates = s.templates.filter(t => !ids.includes(t.id)); });
      resume();
    }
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
    $('nav [data-view=Calendar]').click();
    await until(()=>!$('#calendar-switch').hidden,'Calendar offline');
    $('#show-photos').click();
    await until(()=>$('#photo-timeline .thumb img')?.naturalWidth,'Thumbnails offline');
    $('#photo-timeline .thumb').click();
    await until(()=>$('#dialog .full-photo')?.naturalWidth,'Full photo offline');
    U.closeModal();
    $('#show-calendar').click();
  },
  async noMedia() {
    await fails(()=>P.database(),'Unavailable IndexedDB');
    await update(s=>s.tasks.push(M.makeTask(M.instruction('Text without pictures'),T.dayInZone(T.deviceZone()))));
    await until(()=>document.body.innerText.includes('Text without pictures'),'Text still renders');
    $('nav [data-view=Settings]').click();
    await until(()=>document.body.innerText.includes('Picture storage is unavailable'),'Clear picture availability');
    $('nav [data-view=Calendar]').click();
    await until(()=>!$('#calendar-switch').hidden,'Calendar without picture storage');
    $('#show-photos').click();
    await until(()=>$('#photo-timeline').innerText.includes('Photos unavailable'),'Photo timeline explains unavailable storage');
  }
};
