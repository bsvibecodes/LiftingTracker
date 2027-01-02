'use strict';
const DEFAULT_CLIENT_ID = '262356182825-b2fatj36ukhp07o828dggrinstoeea28.apps.googleusercontent.com';
const $ = id => document.getElementById(id);
const el = (tag, text, parent, cls) => {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = text;
  if (cls) node.className = cls;
  if (parent) parent.append(node);
  return node;
};
const button = (text, parent, action, cls) => {
  const b = el('button', text, parent, cls);
  b.type = 'button'; b.onclick = action; return b;
};
// Keep ISO dates for storage and sorting, and show dates consistently in the UI.
const displayDate = value => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ''));
  return m ? m[2]+'/'+m[3]+'/'+m[1] : String(value ?? '');
};
function parseDisplayDate(value) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!m) return '';
  const [,month,day,year] = m, d = new Date(0);
  d.setUTCFullYear(+year,+month-1,+day);
  if (d.getUTCFullYear()!==+year || d.getUTCMonth()!==+month-1 || d.getUTCDate()!==+day) return '';
  return year+'-'+month+'-'+day;
}
const field = (parent, label, type, value) => {
  if (type === 'date') {
    const box = el('div', null, parent, 'date-field');
    const l = el('label', label, box);
    const input = el('input', null, l);
    input.type = 'text'; input.placeholder = 'MM/DD/YYYY'; input.inputMode = 'numeric';
    input.value = displayDate(value); input.autocomplete = 'off';
    const picker = el('input', null, box);
    picker.type = 'date'; picker.value = value ?? ''; picker.className = 'date-picker-native';
    picker.tabIndex = -1; picker.setAttribute('aria-hidden','true');
    input.oninput = () => {
      input.setCustomValidity('');
      picker.value = parseDisplayDate(input.value);
    };
    input.onchange = () => {
      const iso = parseDisplayDate(input.value);
      if (input.value && !iso) {
        input.setCustomValidity('Enter a valid date as MM/DD/YYYY.');
        input.reportValidity(); return;
      }
      picker.value = iso; input.value = displayDate(iso);
      picker.dispatchEvent(new Event('change', {bubbles:true}));
    };
    picker.addEventListener('change', () => { input.value = displayDate(picker.value); input.setCustomValidity(''); });
    const calendar = button('Calendar', box, () => {
      if (picker.showPicker) { try { picker.showPicker(); return; } catch {} }
      picker.focus(); picker.click();
    }, 'date-calendar subtle');
    calendar.setAttribute('aria-label','Open calendar for '+label);
    return picker;
  }
  const l = el('label', label, parent);
  const input = el('input', null, l);
  input.type = type; input.value = value ?? ''; return input;
};
const localDate = (d = new Date()) => [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
const uid = () => crypto.randomUUID ? crypto.randomUUID() : Date.now()+'-'+Math.random().toString(36).slice(2);
const days = Object.keys(P);
const dayNames = {Mon:'Monday',Tue:'Tuesday',Wed:'Wednesday',Thu:'Thursday',Fri:'Friday',Sat:'Saturday',Sun:'Sunday'};
const pages = ['Home','Train','Body','Progress','Settings'];
const icons = {
  Home:'M3 10 12 3l9 7v11h-6v-7H9v7H3z',
  Recipes:'M7 3v8m-3-8v5a3 3 0 0 0 6 0V3M7 11v10M18 3c-3 2-3 8 0 10v8',
  Train:'M3 9v6M6 6v12M18 6v12M21 9v6M6 12h12',
  Body:'M12 4a3 3 0 1 0 0 6 3 3 0 0 0 0-6M5 20c0-4 3-7 7-7s7 3 7 7',
  Progress:'M4 18l6-6 4 4 6-8M15 8h5v5',
  History:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3 3',
  Settings:'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4'
};
let page = 'Home', date = localDate(), day = ['Mon','Mon','Tue','Wed','Fri','Fri','Sat'][new Date().getDay()];
let db, state, writeChain = Promise.resolve(), timerEnd = 0, restSeconds = 240, installPrompt;
let accessToken = '', tokenExpires = 0, googleLoading;
let cloudBaseline = new Map(), cloudTimer, cloudBusy = false, cloudAgain = false, cloudMessage = '';
const emptyState = () => ({version:1,sessions:{},body:{},photos:[],seedHistory:[],planWeights:{},settings:{sheetId:'',clientId:DEFAULT_CLIENT_ID}});
let noticeTimer, activeConfirm=null;
function notify(text,duration=5000) {
  clearTimeout(noticeTimer);
  $('notice').textContent=text||'';
  if(text)noticeTimer=setTimeout(()=>{$('notice').textContent='';},duration);
}
// Confirmations wait for an explicit response.
function askConfirm(message,yes='Continue',no='Cancel') {
  if(activeConfirm)return Promise.resolve(false);
  const dialog=document.createElement('dialog');
  if(typeof dialog.showModal!=='function'){notify('This browser cannot open the confirmation.');return Promise.resolve(false);}
  dialog.className='confirm-dialog';
  const title=el('h2','Please confirm',dialog);title.id='confirm-title';
  const description=el('p',message,dialog);description.id='confirm-description';
  dialog.setAttribute('aria-labelledby',title.id);dialog.setAttribute('aria-describedby',description.id);
  const actions=el('div',null,dialog,'settings-actions');
  return new Promise(resolve=>{
    let done=false;
    function finish(answer) {
      if(done)return;done=true;activeConfirm=null;
      if(dialog.open)dialog.close();dialog.remove();resolve(answer);
    }
    const cancel=button(no,actions,()=>finish(false),'subtle');
    button(yes,actions,()=>finish(true),'primary');
    dialog.addEventListener('cancel',e=>{e.preventDefault();finish(false);});
    dialog.addEventListener('close',()=>finish(false));
    activeConfirm=dialog;document.body.append(dialog);
    try{dialog.showModal();cancel.focus();}
    catch{finish(false);notify('Could not open the confirmation.');}
  });
}
function askText(title,value,type='text'){
  const d=el('dialog',null,document.body,'confirm-dialog'),input=field(el('div',null,d),title,'text',value);
  if(type==='date')input.placeholder='MM/DD/YYYY';
  const row=el('div',null,d,'settings-actions section-gap');
  return new Promise(resolve=>{
    const done=v=>{d.remove();resolve(v);};
    button('Cancel',row,()=>done(null),'subtle');button('OK',row,()=>done(input.value.trim()),'primary');
    d.oncancel=()=>done(null);d.showModal();input.focus();
  });
}
function openDB() {
  return new Promise((resolve,reject) => {
    const request = indexedDB.open('lifting-log',1);
    request.onupgradeneeded = () => request.result.createObjectStore('workspace');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Storage is open in another tab.'));
  });
}
function readDB() {
  return new Promise((resolve,reject) => {
    const r = db.transaction('workspace').objectStore('workspace').get(storeKey);
    r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
  });
}
// Each account keeps its own copy in this browser. 'state' is the signed-out one.
let storeKey='state';
try{storeKey=localStorage.getItem('lifting-store')||'state';}catch{}
function persist() {
  captureCloudChanges();
  window.onWorkspaceChange?.();
  return persistRaw(true);
}
function persistRaw(schedule = false) {
  const snapshot = structuredClone(state);
  const operation = writeChain.catch(()=>{}).then(() => new Promise((resolve,reject) => {
    const tx = db.transaction('workspace','readwrite');
    tx.objectStore('workspace').put(snapshot,storeKey);
    tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Storage transaction aborted.'));
  }));
  writeChain = operation;
  operation.catch(() => notify('Could not save on this device. Export a backup before closing the app.'));
  if(schedule && state.cloud?.enabled) scheduleCloud();
  return operation;
}
function activeSplitId(){
  return state.programSlots?.[state.activeSplit]?.id??state.activeSplit??0;
}
function session() {
  const key = sessionId(date,day);
  return state.sessions[key] ||= {date,day,variants:{},sets:{}};
}
function estimate(w,r) {
  w=Number(w); r=Number(r);
  if (!(w>0 && r>0 && r<=15)) return null;
  if (r===1) return Math.round(w);
  return Math.round(r<=10 ? w*((1+r/30)+36/(37-r)+r**0.1)/3 : 100*w/(52.2+41.9*Math.exp(-.055*r)));
}
function nav() {
  $('navigation').replaceChildren();
  for (const name of pages) {
    const b = button('', $('navigation'), () => {goTo(name,true);});
    const icon=el('span',null,b,'nav-icon');icon.setAttribute('aria-hidden','true');
    icon.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[name]+'"/></svg>';
    el('span',name==='Body'?'Nutrition':name,b);
    if (mainPage()===name) b.setAttribute('aria-current','page');
  }
  $('crumb').textContent=page==='Body'?'Nutrition':page==='Home'?'Today':page;
  updateCloudStatus();
}
function updateCloudStatus() {
  const side=$('workspace-status');
  if(side)side.textContent=state?.cloud?.enabled?'Cloud sync enabled':'Saved on this device';
  const label=$('cloud-status');
  if(label)label.textContent=state?.cloud?.enabled?'Cloud sync enabled. '+(cloudMessage||'Connect Google Sheets to resume syncing.'):'Cloud sync is off.';
}
function hero(kicker,title,desc) {
  const h=el('div',null,$('view'),'hero');
  el('p',kicker,h,'eyebrow'); el('h1',title,h); if(desc) el('p',desc,h);
}
function card(parent, title, cls='') {
  const c=el('section',null,parent,'card '+cls);
  if(title) el('h2',title,c);
  return c;
}
function render() {
  if(!state) return;
  $('once-editor')?.close();
  applyProgram();
  nav(); $('view').replaceChildren();
  sectionNavigation();
  ({Home:todayPage,Train:train,Body:body,Recipes:recipesPage,Progress:progress,Measurements:()=>measurements(bodyDate||localDate()),History:historyPage,Settings:settings,Photos:photoWall}[page])();finishView();
}
const RDL='Romanian Deadlift';
function pullType(name){
  const key=String(name).toLowerCase().replace(/[^a-z]/g,'');
  if(/^(?:barbell|bb)?(?:romanian(?:deadlift|dl)|rdl)s?$/.test(key))return RDL;
  if(/^(?:conventional|barbell)?deadlifts?$/.test(key))return 'Deadlift';
  return null;
}
function variantName(ex,s) {
  const base=pullType(ex.n);
  if(base){
    const choice=s.variants['pull:'+ex.n];
    return choice&&choice!==base?choice:ex.n;
  }
  if(ex.n===flat) return s.variants.bench==='paused' ? pb : flat;
  if(ex.n===fs) return s.variants.squat==='back' ? 'Back squat' : fs;
  return ex.n;
}
function liftGroup(name) {
  if(pullType(name))return pullType(name);
  if(name===flat || name===pb) return 'Bench';
  if(name==='Back squat' || name===fs || name==='Deadlift') return name;
  return name;
}
// Imported history is read-only. A repeated set counts once per occurrence,
// even when Sheets combines several identical sets on one row.
function liftIdentity(n,date,w,r,paused){
  let group=liftGroup(n);
  if(group==='Bench')group=paused||n===pb?pb:flat;
  return JSON.stringify([date,group.trim().toLowerCase(),Math.round(w*10),+r]);
}
function addSheetRecords(records,rows){
  if(!rows?.length)return records;
  const existing=new Map();
  for(const x of records){
    const key=liftIdentity(x.n,x.date,x.w,x.r,x.paused);
    existing.set(key,(existing.get(key)||0)+(+x.count||1));
  }
  for(const [n,date,w,r,count,top,paused] of rows){
    const id=liftIdentity(n,date,w,r,paused);
    const extra=count-(existing.get(id)||0);
    if(extra>0)records.push({n,date,w,r,count:extra,top,paused,id:'sheet-'+id,fromSheet:true,synced:true});
  }
  return records;
}
function readLiftTab(p,group){
  const {grid,cols,header}=p, rows=[];
  const kg=/kg/i.test(grid[header]?.[cols.weight]||'');
  const checked=v=>v===true||/^(true|yes|1|x)$/i.test(String(v).trim());
  const names={'Front Squat':fs,'Back Squat':'Back squat',Bench:flat,Deadlift:'Deadlift',[RDL]:RDL};
  let date='',skipped=0;
  for(const row of grid.slice(header+1)){
    const cell=k=>row?.[cols[k]];
    if(!blank(cell('date')))date=dayOf(cell('date'));
    if(blank(cell('weight'))&&blank(cell('reps'))){if(blank(cell('date')))date='';continue;}
    const reps=Number(cell('reps')),weight=Number(cell('weight')),count=blank(cell('sets'))?1:Number(cell('sets'));
    let n=String(cell('exercise')||names[group]||'').trim();
    if(!date||date>localDate()||!n||!Number.isFinite(weight)||weight<0||!(Number.isInteger(reps)&&reps>0)||!(Number.isInteger(count)&&count>0)){
      skipped++;continue;
    }
    const label=cleanName(n);
    const paused=checked(cell('paused'))||/^(competitionpausedbench|pausedflatbench|pausedbenchpress|pausedbench|comppausedbench)$/.test(label);
    if(group==='Bench'||TAB_NAMES.Bench.includes(label)||paused&&label.includes('bench'))n=paused?pb:flat;
    else if(label==='backsquat')n='Back squat';
    else if(label==='frontsquat')n=fs;
    else n=pullType(n)||n;
    const w=kg?Math.round(weight*22.0462262)/10:weight;
    rows.push([n,date,w,reps,count,hasTop(n)&&checked(cell('top')),n===pb]);
  }
  return {rows,skipped};
}
function combineLiftHistory(oldRows,rows){
  const grouped=new Map();
  for(const row of rows){
    const [n,date,w,r,count,top,paused]=row,key=liftIdentity(n,date,w,r,paused);
    const prev=grouped.get(key);
    if(prev){prev[4]+=count;prev[5]||=top;}else grouped.set(key,[...row]);
  }
  for(const old of oldRows){
    const [n,date,w,r,count,top,paused]=old,key=liftIdentity(n,date,w,r,paused);
    const match=grouped.get(key);
    if(!match)grouped.set(key,old);
    else {match[4]=Math.max(match[4],count);match[5]||=top;}
  }
  return [...grouped.values()].sort((a,b)=>a[1].localeCompare(b[1])||a[0].localeCompare(b[0]));
}
async function importLifts(btn){
  if(!state.settings.sheetId){notify('Choose your tracker sheet first.');return;}
  btn.disabled=true;
  const owner=state,sheet=state.settings.sheetId;
  const sameSheet=()=>state===owner&&sheet===state.settings.sheetId;
  try{
    if(!await ensureGoogle()||!sameSheet())return;
    notify('Reading workout history…');
    const book=await openBook('UNFORMATTED_VALUE'),seen=new Set(),incoming=[];
    let skipped=0;
    for(const group of mappingGroups){
      if(group==='Nutrition')continue;
      if(!sameSheet())throw Error('The linked sheet changed.');
      const named=[...book.tabs.keys()].some(t=>TAB_NAMES[group].includes(cleanName(t)));
      if(!named&&!state.settings.sheetMapping?.groups?.[group]?.tab)continue;
      const p=await locate(book,group);
      if(!p||seen.has(p.tab))continue;
      seen.add(p.tab);
      const result=readLiftTab(p,group);
      incoming.push(...result.rows);skipped+=result.skipped;
    }
    if(!incoming.length){notify('No valid training rows found. Check Match my sheet layout.');return;}
    const before=state.sheetLifts;
    const rows=combineLiftHistory(before?.rows||[],incoming);
    const base=allRecords(false);
    const total=list=>list.reduce((n,x)=>n+(x.count||1),0);
    const added=total(addSheetRecords(base,rows))-total(allRecords());
    if(!added){notify('No new sets to import.'+(skipped?' Skipped '+skipped+' incomplete rows.':''));return;}
    const dates=incoming.map(x=>x[1]).sort();
    const msg='Import '+added+' additional sets from '+seen.size+' tabs for '+displayDate(dates[0])+' – '+displayDate(dates.at(-1))+'? Your sheet stays unchanged.'+(skipped?' Skipping '+skipped+' invalid or incomplete rows.':'');
    if(!await askConfirm(msg))return;
    if(!sameSheet()||state.sheetLifts!==before)throw Error('History changed. Please run the import again.');
    const next={rows,at:Date.now()};
    state.sheetLifts=next;
    try{await persist();}catch(e){if(state.sheetLifts===next)state.sheetLifts=before;throw e;}
    render();notify('Imported '+added+' sets. See Progress and History.');
  }catch(e){notify('Could not import workouts. '+e.message);}
  finally{btn.disabled=false;}
}
function allRecords(includeSheet=true) {
  const records=(state.seedHistory||HIST).map(([name,date,w,r,count],i)=>({id:'import-'+i,n:name,date,w,r,count,imported:true}));
  for(const s of Object.values(state.sessions)) for(const x of Object.values(s.sets)) {
    if(x.done) records.push({...x,date:s.date,day:s.day,count:1});
  }
  return includeSheet?addSheetRecords(records,state.sheetLifts?.rows):records;
}
const hasTop = name => ['Bench',fs,'Back squat','Deadlift'].includes(liftGroup(name));
function previous(name) {
  const group=liftGroup(name);
  return allRecords().filter(x=>!x.once && liftGroup(x.n)===group && (group!=='Bench' || (x.paused===true)===(name===pb)))
    .sort((a,b)=>b.date.localeCompare(a.date))[0];
}
// The date of that weekday in the current Monday-to-Sunday week.
let datePicked=false;
function weekDate(code){
  const d=new Date();d.setDate(d.getDate()-(d.getDay()+6)%7+WEEK.indexOf(code));
  return localDate(d);
}
function trainingTitle(){
  return P[day]?.[0]||'Training';
}
window.addEventListener('training-profile',()=>{
  const heading=$('training-heading');
  if(heading)heading.textContent=trainingTitle();
  if($('welcome-name'))$('welcome-name').textContent=greeting();
});
// One-time accessories live inside the selected session, never the program.
function workoutKey(ex,s,i){
  return (ex.once?'@once:'+ex.once.id:variantName(ex,s))+'|'+i;
}
function sessionPlan(s){
  const plan=(s.variants.layout?.copy||P[s.day][1]).slice();
  for(const item of Object.values(s.variants.once||{})){
    if(item.removed)continue;
    const ex={n:item.name,once:item,s:Array.from({length:item.count},()=>({r:''}))};
    const index=plan.findIndex(e=>!e.once && e.n===item.base);
    if(index<0 || plan[index].s.some((_,i)=>s.sets[workoutKey(plan[index],s,i)]?.done))
      plan.push(ex);
    else plan[index]=ex;
  }
  return arrange(plan,s);
}
function saveAccessory(s,item){
  const items=s.variants.once ||= {};
  item.at=Math.max(Date.now(),(items[item.id]?.at||0)+1);
  items[item.id]=item;
  persist();render();
  if(!item.removed)document.getElementById('once-'+item.id)?.scrollIntoView({block:'nearest'});
}
function accessoryEditor(s,base){
  const d=el('dialog',null,document.body);
  d.id='once-editor';
  d.style.cssText='background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:18px;padding:22px;width:min(390px,92vw);max-height:90dvh;overflow:auto';
  d.onclose=()=>d.remove();
  const form=el('form',null,d,'stack');
  const heading=el('h2',base?'Substitute exercise':'Add exercise',form);
  heading.id='once-heading';d.setAttribute('aria-labelledby',heading.id);
  el('p',(base?'Replacing '+variantName(base,s)+' · ':'')+displayDate(s.date)+' only · Accessories',form,'muted');
  const input=field(form,'Exercise name','text',base?pref('alternatives',{})[base.n]||'':'');
  input.required=true;input.maxLength=80;input.placeholder='Pull-ups';
  const list=el('datalist',null,form);list.id='once-names';input.setAttribute('list',list.id);
  const norm=n=>n.toLowerCase().replace(/[\s\-_.]+/g,'');
  const names=new Map();
  for(const {n} of [...allRecords(),{n:'Pull-ups'}]){
    if(n && groupOf(n)==='Accessories' && !names.has(norm(n))){
      names.set(norm(n),n);el('option',null,list).value=n;
    }
  }
  const count=field(form,'Number of sets','number',base?.s.length||2);
  count.required=true;count.min='1';count.step='1';count.max='50';
  const label=el('label','Weight type',form),mode=el('select',null,label);
  mode.style.width='100%';
  for(const [key,text] of [['lb','Weight (lb)'],['bw','Bodyweight'],['plus','Bodyweight + added pounds']])
    el('option',text,mode).value=key;
  const error=el('p','',form,'muted');error.setAttribute('role','alert');
  const submit=el('button',base?'Substitute':'Add exercise',form,'primary wide');submit.type='submit';
  button('Cancel',form,()=>d.close(),'subtle');
  form.onsubmit=e=>{
    e.preventDefault();
    const raw=input.value.trim().replace(/\s+/g,' ');
    if(!norm(raw)||/^[=+@-]/.test(raw)||raw.includes('|')){
      error.textContent='Enter a plain exercise name.';return;
    }
    let name=names.get(norm(raw))||raw;
    if(base && norm(name)===norm(variantName(base,s))){
      error.textContent='Choose a different exercise.';return;
    }
    // Keep main-lift names out of PR groups and the automatic RDL migration.
    if(groupOf(name)!=='Accessories'||name===fl)name+=' (accessory)';
    if(s!==session()){d.close();return;}
    d.close();
    saveAccessory(s,{id:uid(),name,count:+count.value,mode:mode.value,
      base:base?.n||'',original:base?variantName(base,s):''});
  };
  d.showModal();input.focus();
}
function workoutControls(c,s,ex){
  const item=ex.once;
  if(!item){
    const swap=button('⇄ Substitute',c,()=>accessoryEditor(s,ex),'subtle');
    if(ex.s.some((_,i)=>s.sets[workoutKey(ex,s,i)]?.done)){
      swap.disabled=true;swap.title='This exercise already has logged sets. Use Add exercise instead.';
    }
    return;
  }
  c.id='once-'+item.id;
  const used=ex.s.some((_,i)=>s.sets[workoutKey(ex,s,i)]?.done);
  const detail=item.base?'Replaces '+item.original:'Extra accessory';
  el('p',detail+' · '+displayDate(s.date)+' only',c,'muted');
  if(item.base)button(used?'Restore original and keep logged exercise':'Restore original',c,()=>{
    saveAccessory(s,{...item,base:'',removed:!used});
  },'subtle');
  else if(!used)button('Remove exercise',c,()=>saveAccessory(s,{...item,removed:true}),'subtle');
  else el('p','Logged sets stay in History. Uncheck unsent sets to remove this exercise.',c,'muted');
}
function setWeightLabel(x){
  return x.mode==='bw'?'BW':x.mode==='plus'?'BW + '+x.w+' lb':x.w+' lb';
}
function train() {
  hero('WORKOUT LOG',trainingTitle(),'');
  $('view').querySelector('h1').id='training-heading';
  if(!days.length){
    const c=card($('view'),'Set up your split');
    el('p','You don’t have any workouts yet. Add your training days and exercises in Settings, under Workout program.',c,'muted');
    el('p','Already use this app? Sign in from Settings to bring your log back.',c,'muted');
    button('Go to Settings',c,()=>{page='Settings';notify('');render();},'primary');
    return;
  }
  const switcher=el('nav',null,$('view'),'days');switcher.setAttribute('aria-label','Training days');
  for(const d of days) {
    const b=button(d,switcher,()=>{day=d;date=weekDate(d);datePicked=false;notify('');render();});
    b.setAttribute('aria-pressed',String(day===d)); b.title=dayNames[d]+' · '+P[d][0];
  }
  const dateLine=el('div',null,$('view'),'heading-row');
  const df=field(dateLine,'Session date','date',date);
  df.onchange=()=>{if(df.value){date=df.value;datePicked=true;render();}};
  const missed=state.sessions[sessionId(date,day)]?.variants.layout?.makeup;
  el('p',P[day][0]+' day'+(missed?' · making up '+displayDate(missed):''),dateLine,'muted');
  const layout=el('div',null,$('view'),'workspace section-gap');
  const stack=el('div',null,layout,'stack');
  const support=el('aside',null,layout,'stack support');
  const s=session(), plan=sessionPlan(s);
  plan.forEach((ex,index)=>{
    const name=variantName(ex,s), c=card(stack,null);
    const hd=el('div',null,c,'card-head');
    const marker=el('span',String(index+1),hd,'num');
    const title=el('div',null,hd);el('h2',name,title);
    const ranges=[...new Set(ex.s.map(t=>t.r))];
    el('p',ex.s.length+(ex.s.length===1?' set':' sets')+' · '+(ex.once?
      ({bw:'Bodyweight',plus:'Bodyweight + added weight',lb:'Accessory'})[ex.once.mode]:ranges.join(' then ')+' reps'),title);
    title.style.overflowWrap='anywhere';
    const past=priorSets(name,ex.once?.mode,s.date);const menu=exerciseTools(c,hd,s,ex,index,plan,name,past);
    workoutControls(ex.once?c:menu,s,ex);
    if(ex.n===fl) el('p','Kelso shrugs are your finisher on each set.',c,'muted');
    if(pullType(ex.n)){
      const chips=el('div',null,c,'chips');
      for(const value of ['Deadlift',RDL]){
        const selected=pullType(name)===value;
        const btn=button(value,chips,()=>{
          s.variants['pull:'+ex.n]=value;s.variants.at=Date.now();
          persist();render();
        },selected?'selected':'');
        btn.setAttribute('aria-pressed',String(selected));
        btn.disabled=!selected&&plan.some(other=>other!==ex&&pullType(variantName(other,s))===value);
      }
    }
    if(ex.n===flat || ex.n===fs) {
      const choices=ex.n===flat ? [['touch','Touch and go'],['paused','Competition paused']] : [['front','Front squat'],['back','Back squat']];
      const chips=el('div',null,c,'chips');
      for(const [value,label] of choices) {
        const current=ex.n===flat?(s.variants.bench||'touch'):(s.variants.squat||'front');
        button(label,chips,()=>{
          if(ex.n===flat)s.variants.bench=value;else s.variants.squat=value;
          s.variants.at=Date.now();
          persist();render();
        },current===value?'selected':'');
      }
    }
    const rows=el('div',null,c,'sets section-gap');
    const keys=[];
    ex.s.forEach((target,i)=>{
      const key=workoutKey(ex,s,i);keys.push(key);
      const last=Object.values(state.sessions).filter(p=>p.day===day && p.date<date && p.sets[key]?.done).sort((a,b)=>b.date.localeCompare(a.date))[0]?.sets[key];
      const item=ex.once;
      const x=s.sets[key] ||= item ? {
        id:uid(),n:name,once:true,mode:item.mode,w:item.mode==='bw'?0:target.copyWeight??'',r:target.copyReps??'',
        done:false,top:false,paused:false,synced:false,
        notes:[item.mode==='bw'?'Bodyweight':item.mode==='plus'?'Bodyweight + added lb':'',
          item.original?'Instead of '+item.original:'One-time accessory'].filter(Boolean).join(' · ')
      } : {id:uid(),n:name,w:target.copyWeight??last?.w ?? (activeSplitId()?undefined:state.planWeights?.[day]?.[P[day][1].findIndex(a=>a.n===ex.n)]?.[i]) ?? '',r:target.copyReps??'',done:false,top:false,paused:name===pb,synced:false};
      const row=el('div',null,rows,'set-row');
      el('span','Set '+(i+1),row,'set-label');
      const w=field(row,item?.mode==='plus'?'Added lb':item?.mode==='bw'?'Weight':'Pounds','number',x.w);w.min='0';w.step='0.5';w.inputMode='decimal';
      const r=field(row,'Reps','number',x.r);r.min='1';r.step='1';r.placeholder='Aim '+target.r;r.inputMode='numeric';
      w.disabled=r.disabled=!!x.synced;
      if(item?.mode==='bw'){w.type='text';w.value='BW';w.disabled=true;}
      if(item)r.min='1';
      const check=button('✓',row,()=>{
        if(item && !x.done && (+r.value<1 || (item.mode==='plus' && !(+w.value>0)))){
          notify('Enter positive reps and any added weight.');return;
        }
        if(!x.done && (r.value==='' || !Number.isInteger(+r.value) || +r.value<1 || (item?.mode!=='bw' && (w.value==='' || !Number.isFinite(+w.value) || +w.value<0)))) {
          notify('Enter a valid weight and rep count first.');r.focus();return;
        }
        x.w=item?.mode==='bw'?0:+w.value;x.r=+r.value;x.done=!x.done;x.at=Date.now();
        if(!x.done){x.record=false;if(s.variants.layout){s.variants.layout.end=0;s.variants.layout.at=Date.now();}}
        if(x.done){x.splitLabel=P[day][0];renewOnSave();completed(s,x,plan);}
        persist(); if(x.done){armAlarm();timerEnd=Date.now()+(pref('restBy',{})[name]||restSeconds)*1000;notify(x.record?'Personal record · '+name+' · '+setWeightLabel(x)+' × '+x.r:'Set saved');}
        render();
      },'check');
      check.setAttribute('aria-label','Set '+(i+1)+' done');check.setAttribute('aria-pressed',String(x.done));check.disabled=!!x.synced;
      const update=()=>{x.w=item?.mode==='bw'?0:w.value===''?'':+w.value;x.r=r.value===''?'':+r.value;x.at=Date.now();persist();};
      w.onchange=r.onchange=update;
      setTools(rows,w,r,check,x,i,past[i],name,update);
      const showTop=i===0&&hasTop(name);
      if(!showTop&&!x.synced)return;
      const extras=el('div',null,rows,'set-extra');
      if(showTop){
        const tl=el('label',null,extras);const tc=el('input',null,tl);tc.type='checkbox';tc.checked=!!x.top;tc.disabled=!!x.synced;
        el('span','Top set',tl);tc.onchange=()=>{x.top=tc.checked;x.at=Date.now();persist();};
      }
      if(x.synced)el('span','In your sheet',extras,'muted');
    });
    const updateMark=()=>{const done=keys.every(k=>s.sets[k]?.done);marker.textContent=done?'✓':String(index+1);marker.className='num'+(done?' done':'');};
    updateMark();foldExercise(c,hd,keys.every(k=>s.sets[k]?.done),name);
    
  });
  button('＋ Add exercise',stack,()=>accessoryEditor(s,null),'wide');
  if(state.settings.sheetId&&plan.some(ex=>ex.s.some((_,i)=>{const x=s.sets[workoutKey(ex,s,i)];return x?.done&&!x.synced;})))button('Send completed sets to sheet',stack,()=>syncSets(),'primary wide');
  const overview=card(support,'Session overview','session-panel');
  const done=plan.reduce((n,ex)=>n+ex.s.filter((_,i)=>s.sets[workoutKey(ex,s,i)]?.done).length,0),total=plan.reduce((n,e)=>n+e.s.length,0);
  sessionHeader(s,done,total);
  el('div',done+' / '+total,overview,'stat');
  el('p','Sets logged',overview,'muted');
  const bar=el('div',null,overview,'progress-track');el('i',null,bar).style.width=(total?done/total*100:0)+'%';
    const timer=card(support,'Rest timer','timer-panel');
  const readout=el('div','',timer,'timer');
  readout.id='timer-display';
  readout.setAttribute('role','timer');
  const actions=el('div',null,timer,'timer-actions presets');
  for(const seconds of [90,120,240]) button(clock(seconds),actions,()=>{
    armAlarm();remember('rest',seconds);restSeconds=seconds;timerEnd=Date.now()+seconds*1000;updateTimer();
  });
  const controls=el('div',null,timer,'timer-actions controls');
  button('+30s',controls,()=>{armAlarm();timerEnd=Math.max(Date.now(),timerEnd)+30000;updateTimer();});
  button('Stop',controls,()=>{timerEnd=0;stopAlarm();updateTimer();});
  const plate=card(support,'Plate calculator','plate-panel');
  const input=field(plate,'Total on a 45 lb bar','number','');input.min='45';input.step='0.5';
  const display=el('div',null,plate,'plate');
  const result=el('p','Enter a total to see plates per side.',plate,'muted');
  input.oninput=()=>{
    display.replaceChildren();if(+input.value>5000){result.textContent='Check the weight.';return;}let remaining=(+input.value-45)/2;
    if(input.value===''||remaining<0){result.textContent='Enter at least 45 lb.';return;}
    for(const weight of [45,35,25,10,5,2.5]) while(remaining>=weight){el('span',weight,display);remaining-=weight;}
    result.textContent=remaining?'Unmatched per side: '+remaining+' lb':'Plates per side';
  };
  updateTimer();
}
function clock(seconds) {seconds=Math.max(0,Math.ceil(seconds));return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');}
// Rest alarm. It can only ring while the app is open; the screen is kept awake for that.
let audio=null, alarmTimeout=0, alarmRepeat=0, rungFor=0, wakeLock=null;
let tones=[], previousSession=null;
function armAlarm(){
  try {
    const Ctx=window.AudioContext||window.webkitAudioContext;
    if(!Ctx)return;
    audio ||= new Ctx();
    if(audio.state!=='running')audio.resume().catch(()=>{});
  } catch {}
}
function startAlarm(){
  stopAlarm();
  playChime();
  alarmRepeat=setInterval(()=>{
    if(!timerEnd||timerEnd>Date.now()){stopAlarm();return;}
    playChime();
  },2000);
}
function playChime(){
  try {
    if(navigator.audioSession){
      previousSession=navigator.audioSession.type;
      navigator.audioSession.type='playback';
    }
  } catch {}
  armAlarm();
  alarmTimeout=setTimeout(endChime,1100);
  try { navigator.vibrate?.([180,80,180]); } catch {}
  try {
    if(!audio)return;
    for(const [i,hz] of [784,1046.5].entries()){
      const osc=audio.createOscillator(), gain=audio.createGain(), at=audio.currentTime+i*.19;
      osc.frequency.value=hz;
      gain.gain.setValueAtTime(0,at);
      gain.gain.linearRampToValueAtTime(.32,at+.012);
      gain.gain.exponentialRampToValueAtTime(.0001,at+.62);
      osc.connect(gain).connect(audio.destination);
      osc.start(at);osc.stop(at+.63);tones.push(osc);
    }
  } catch {}
}
function stopAlarm(){
  clearInterval(alarmRepeat);alarmRepeat=0;
  endChime();
}
function endChime(){
  clearTimeout(alarmTimeout);alarmTimeout=0;
  for(const tone of tones)try{tone.stop();tone.disconnect();}catch{}
  tones=[];
  try{navigator.vibrate?.(0);}catch{}
  try{if(previousSession!==null)navigator.audioSession.type=previousSession;}catch{}
  previousSession=null;
}
async function keepAwake(on){
  try{
    if(on&&!wakeLock&&navigator.wakeLock){wakeLock=await navigator.wakeLock.request('screen');wakeLock.onrelease=()=>{wakeLock=null;};}
    else if(!on&&wakeLock){const lock=wakeLock;wakeLock=null;await lock.release();}
  }catch{}
}
function updateTimer() {
  const now=Date.now(), running=timerEnd>now;
  if(document.visibilityState==='visible')keepAwake(running);
  if(running&&alarmRepeat)stopAlarm();
  if(timerEnd&&!running&&rungFor!==timerEnd){
    rungFor=timerEnd;
    if(now-timerEnd<60000)startAlarm();
  }
  floatingTimer(now,running);const d=$('timer-display');if(!d)return;
  const mode=!timerEnd?'idle':running?'running':'complete';
  const panel=d.parentElement;
  if(panel.dataset.mode!==mode)panel.dataset.mode=mode;
  const label=running?clock((timerEnd-now)/1000):timerEnd?'Rest complete':'';
  if(d.textContent!==label)d.textContent=label;
}
setInterval(updateTimer,250);
function usdaMacros(item) {
  const nutrients = new Map((item.foodNutrients || []).map(n => [Number(n.nutrientId), n.value]));
  const values = {
    calories: nutrients.get(1008) ?? nutrients.get(2048) ?? nutrients.get(2047),
    protein: nutrients.get(1003), carbs: nutrients.get(1005), fat: nutrients.get(1004)
  };
  return Object.values(values).every(v => Number.isFinite(v) && v >= 0) ? values : null;
}

function foodPortion(values, grams) {
  if (!Number.isFinite(grams) || grams <= 0) return null;
  const portion = Object.fromEntries(Object.entries(values).map(([k,v]) => [k, Math.round(v * grams / 10) / 10]));
  return Object.values(portion).every(Number.isFinite) ? portion : null;
}

// Keep recently fetched products available for instant filtering during this session.
const foodCache=new Map();
const foodCooldown=new Map();
let pantry=[],pantryRequest;
// USDA FoodData Central SR Legacy, April 2018. Amounts are per 100 g.
function loadPantry(){
  if(!pantryRequest)pantryRequest=fetch('./foods.json').then(response=>{
    if(!response.ok)throw Error('Catalog unavailable');
    return response.json();
  }).then(data=>{
    pantry=data.map(([name,calories,protein,carbs,fat,grams,portion])=>({
      name,words:foodWords(name),source:'USDA',catalog:true,values:{calories,protein,carbs,fat},
      serving:grams?{grams,portion,calories:Math.round(calories*grams/100)}:null
    }));
  }).catch(()=>{pantryRequest=null;});
  return pantryRequest;
}
// Manufacturer label for ShopRite item 00251615000002, 112 g per serving.
const packagedFoods=[{
  name:'Bowl & Basket Boneless Skinless Chicken Breast with Rib Meat · Raw',
  words:foodWords('Bowl and Basket boneless skinless chicken breasts with rib meat raw'),
  source:'Package',serving:{grams:112,calories:140},values:{calories:125,protein:2500/112,carbs:0,fat:400/112}
}];
function foodWords(s){
  return s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f'’]/g,'').match(/[a-z0-9]+/g)||[];
}
const GRAMS_PER_OZ=28.349523125;
function foodServing(item,values){
  const amount=Number(item.servingSize??item.serving_quantity);
  const unit=String(item.servingSizeUnit||item.serving_quantity_unit||'').trim().toLowerCase();
  const label=[item.serving_size,item.householdServingFullText].filter(Boolean).join(' ').toLowerCase();
  let grams=0;
  if(/^(g|grm|grams?)$/.test(unit))grams=amount;
  else if(/^(oz|onz|ounces?)$/.test(unit))grams=amount*GRAMS_PER_OZ;
  if(!(grams>0)){
    const match=label.match(/(?:^|[\s(])(\d+(?:[.,]\d+)?)\s*(?:g|gr|grams?)\b/);
    const oz=label.match(/(?:^|[\s(])(\d+(?:[.,]\d+)?|\d+\/\d+)\s*(?:oz|ounces?)\b/);
    if(match)grams=Number(match[1].replace(',','.'));
    else if(oz&&!/fl(?:uid)?\.?\s*(?:oz|ounces?)/.test(label)){
      const [num,den=1]=oz[1].replace(',','.').split('/');
      grams=Number(num)/Number(den)*GRAMS_PER_OZ;
    }
  }
  if(!(grams>0)){
    const portion=item.foodPortions?.find(p=>p.gramWeight>0&&/serving|portion/i.test(p.modifier||p.portionDescription||''));
    if(portion)grams=Number(portion.gramWeight);
  }
  if(!Number.isFinite(grams)||grams<=0)return null;
  const kcal=item.nutriments?.['energy-kcal_serving'];
  return {grams,calories:Math.round(Number.isFinite(kcal)&&kcal>=0?kcal:values.calories*grams/100)};
}
function servingText(row){
  const s=row.serving;
  if(!s||(!s.portion&&s.grams===100))return Math.round(row.values.calories)+' kcal per 100 g';
  const label=s.portion?'kcal per '+s.portion:'kcal per serving';
  return s.calories+' '+label+' · '+Number(s.grams.toFixed(2))+' g'+(s.portion?.endsWith(' oz')?'':' / '+Number((s.grams/GRAMS_PER_OZ).toFixed(2))+' oz');
}
function foodRows(data,source){
  const rows=[];
  for(const item of (source==='USDA'?data.foods:data.hits||data.products)||[]){
    const n=item.nutriments||{};
    const values=source==='USDA'?usdaMacros(item):{
      calories:n['energy-kcal_100g']??(n['energy-kj_100g']/4.184),
      protein:n.proteins_100g,carbs:n.carbohydrates_100g,fat:n.fat_100g
    };
    if(!values||!Object.values(values).every(v=>Number.isFinite(v)&&v>=0))continue;
    const title=item.description||item.product_name_en||item.product_name||item.generic_name_en||item.generic_name;
    if(source!=='USDA' && (values.calories>910||values.protein+values.fat+values.carbs>105))continue;
    if(!title)continue;
    const brand=item.brandName||item.brandOwner||(Array.isArray(item.brands)?
      item.brands.map(b=>b.replace(/^[a-z]{2}:/,'').replace(/-s$/,"'s").replace(/-/g,' ').replace(/\b\w/g,c=>c.toUpperCase())).join(', '):item.brands);
    const name=brand&&!foodWords(brand).every(w=>foodWords(title).includes(w))?title+' · '+brand:title;
    rows.push({name,title,brand,values,source,serving:foodServing(item,values),words:foodWords(name)});
  }
  return rows;
}
function foodStem(w){
  return w.length>3&&!/(ss|us|is)$/.test(w)?w.replace(/ies$/,'y').replace(/s$/,''):w;
}
function similarFoods(pool,words,raw){
  const terms=[...new Set(words.filter(w=>w.length>1&&!['the','with','of','and','raw','cooked','fresh','organic'].includes(w)).map(foodStem))];
  if(!terms.length)return [];
  const groups=new Map();
  for(const row of pool){
    if(raw&&!row.words.includes('raw')||words.includes('cooked')&&!row.words.includes('cooked'))continue;
    const tokens=row.words.map(foodStem);
    const hits=terms.filter(w=>tokens.includes(w));
    if(!hits.length)continue;
    const key=hits.join(' ');
    if(!groups.has(key))groups.set(key,{hits,rows:[]});
    groups.get(key).rows.push(row);
  }
  return [...groups.values()].sort((a,b)=>b.hits.length-a.hits.length||b.rows.length-a.rows.length)
    .flatMap(({hits,rows})=>rankFoods(rows,hits,raw)).slice(0,6);
}
function productKey(row){
  if(row.catalog&&!/nabisco|kellogg|general mills|kraft|campbell/i.test(row.name))return row.name.toLowerCase();
  const tokens=foodWords(row.title||row.name);
  const brand=foodWords(row.brand||'');
  // Ignore package sizes, word order, and parent-company labels.
  const containsBrand=brand.some(w=>tokens.includes(w));
  const manufacturer=brand.some(w=>['inc','llc','limited','corporation','ltd'].includes(w))?[]:brand.filter(w=>!['nabisco','mondelez','international','inc','llc','company','foods','and'].includes(w));
  const list=[...tokens,...(containsBrand?[]:manufacturer)];
  const parts=list.map(w=>foodStem(w)).filter(w=>
    !/^(?:the|and|nabisco|mondelez|party|family|size|salte|kjek|kjeks|original|classic|box|boxes|pack|packs|package|oz|g|ct|\d+(?:x\d+)?(?:oz|g|ct)?)$/.test(w));
  return [...new Set(parts)].sort().join(' ')||row.name.toLowerCase();
}
function rankFoods(rows,words,raw){
  const unique=new Map(),frequency=new Map(),candidates=[];
  const exact=words.map(w=>foodStem(w)).sort().join(' ');
  for(const row of rows){
    if(raw&&!row.words.includes('raw'))continue;
    const hits=words.map(w=>row.words.some(x=>foodStem(x)===foodStem(w))?3:row.words.some(x=>x.startsWith(w)||(w.endsWith('s')&&x===w.slice(0,-1)))?2:0);
    if(!hits.every(Boolean))continue;
    const key=productKey(row);
    const score=(key===exact?12:0)+hits.reduce((a,b)=>a+b,0)+(hits.every(Boolean)?20:0)
      +(row.words.join(' ').includes(words.join(' '))?5:0)
      +(row.catalog?6:0)+(row.source==='Package'?15:0)+(row.serving?3:0)
      -(row.words.some(w=>['cured','corned','roll','imitation','breaded','canned','smoked'].includes(w)&&!words.includes(w))?8:0);
    const vote=key+'|'+row.serving?.grams+'|'+row.serving?.calories;
    candidates.push({row,key,score,vote});
    if(row.serving)frequency.set(vote,(frequency.get(vote)||0)+1);
  }
  for(const {row,key,score,vote} of candidates){
    const prev=unique.get(key);
    const quality=(row.serving?100:0)+(row.source==='Package'?200:0)+(row.serving?.grams===100?0:5)
      +score+Math.min(20,(frequency.get(vote)||0)*2)-Math.min(3,row.name.length/100);
    if(!prev||quality>prev.quality)unique.set(key,{...row,score,quality});
  }
  return [...unique.values()].sort((a,b)=>b.score-a.score||a.name.length-b.name.length);
}
function foodSearch(parent,save){
  loadPantry();
  const box=el('div',null,parent,'food-search');
  const query=field(box,'Search foods','search','');
  query.autocomplete='off';
  const list=el('div',null,box,'food-list');
  list.id='food-options';list.hidden=true;
  list.setAttribute('role','listbox');
  list.setAttribute('aria-label','Food matches');
  for(const [key,value] of Object.entries({role:'combobox','aria-autocomplete':'list','aria-controls':list.id,'aria-expanded':'false'}))query.setAttribute(key,value);
  const raw=el('input',null,null);
  raw.type='checkbox';raw.style.width='auto';
  el('label',' Raw ingredients only',parent).prepend(raw);
  const status=el('div','',parent,'muted');
  status.setAttribute('role','status');
  const results=el('div',null,parent);
  let timer,request,version=0,items=[],active=-1,selected=false;
  function close(){
    active=-1;list.hidden=true;
    query.setAttribute('aria-expanded','false');
    query.removeAttribute('aria-activedescendant');
    for(const node of list.children)node.setAttribute('aria-selected','false');
  }
  function cancel(){
    version++;clearTimeout(timer);request?.abort();close();
  }
  barcodeLookup(parent,choose);
  function choose(choice){
    if(choice.barcode)raw.checked=false;
    cancel();selected=true;items=[];query.value=choice.name;
    status.textContent='';results.replaceChildren();
    el('p',servingText(choice),results,'muted');
    const weight=field(results,raw.checked?'Raw weight (g)':'Weight (g)','number','');
    weight.step='any';weight.min='0';weight.inputMode='decimal';
    if(choice.serving)weight.placeholder=String(Number(choice.serving.grams.toFixed(2)));
    const units=pick(results,'Unit',['g','oz','cups','servings'],'g',update);
    const conversion=field(results,'Grams per cup or serving (from label)','number','');
    conversion.hidden=true;conversion.parentElement.hidden=true;conversion.oninput=update;
    weight.parentElement.firstChild.textContent=raw.checked?'Raw quantity':'Quantity';
    el('p',/\b(raw|uncooked)\b/i.test(choice.name)?'Raw':/\b(cooked|baked|roasted|boiled|fried)\b/i.test(choice.name)?'Cooked':'Preparation unspecified · check the label',results,'muted');
    const preview=el('p','',results,'muted');
    preview.setAttribute('role','status');
    const add=button('Log weighed food',results,()=>{
      const portion=update();
      if(selected&&portion){selected=false;add.disabled=true;save(portion,false,choice.name+' · '+weight.value+' '+units.value);}
    },'primary');
    function update(){
      const unit=units.value, needs=unit==='cups'||(unit==='servings'&&!choice.serving);
      conversion.hidden=conversion.parentElement.hidden=!needs;
      const factor=needs?+conversion.value:unit==='oz'?GRAMS_PER_OZ:unit==='servings'?choice.serving.grams:1;
      const p=foodPortion(choice.values,+weight.value>0&&factor>0?factor*Number(weight.value):0);
      add.disabled=!p;
      preview.textContent=p?p.calories+' kcal · '+p.protein+' g protein · '+p.carbs+' g carbs · '+p.fat+' g fat':'';
      return p;
    }
    weight.oninput=update;update();weight.focus();
  }
  function show(rows){
    const prev=items[active];
    close();list.replaceChildren();items=rows.slice(0,30);
    if(!items.length||document.activeElement!==query)return;
    list.hidden=false;query.setAttribute('aria-expanded','true');
    items.forEach((row,i)=>{
      const option=el('div',null,list,'food-option');
      option.id='food-choice-'+i;option.setAttribute('role','option');
      el('strong',row.name,option);
      el('small',servingText(row),option);
      option.onmousedown=e=>e.preventDefault();
      option.onclick=()=>choose(row);
    });
    if(prev)highlight(items.findIndex(x=>x.values===prev.values));
  }
  function highlight(i){
    if(i<0)return;
    active=i;
    Array.from(list.children).forEach((node,index)=>node.setAttribute('aria-selected',String(index===i)));
    const current=list.children[i];
    query.setAttribute('aria-activedescendant',current.id);
    current.scrollIntoView({block:'nearest'});
  }
  function search(immediate=false){
    cancel();selected=false;items=[];results.replaceChildren();status.textContent='';
    const words=foodWords(query.value).filter(w=>!['and','the','of'].includes(w)),term=words.join(' ');
    if(term.length<2)return;
    const id=version,onlyRaw=raw.checked;
    const key=Number(onlyRaw)+'_'+term;
    const cached=foodCache.get(key);
    const found=cached?[...cached]:[];
    let local=[],finished=false,failed=false;
    let alternatives=[];
    function refresh(){
      if(id!==version||!query.isConnected)return;
      const ranked=rankFoods([...local,...found],words,onlyRaw);
      if(!ranked.length&&finished){
        alternatives=similarFoods(packagedFoods.concat(pantry,...foodCache.values(),found),words,onlyRaw);
      }
      if(!ranked.length&&finished&&alternatives.length){
        show(alternatives.map(row=>({...row,name:'Similar · '+row.name})));
        status.textContent='No exact match. Showing similar foods.';return;
      }
      show(ranked);
      status.textContent=ranked.length?'':!finished?'Searching…':
        navigator.onLine===false?'No offline matches. Reconnect to search more foods.':
        failed?'No local matches. Online search is temporarily unavailable.':'No matches. Try a shorter name.';
    }
    function matchLocal(){
      if(id!==version||!query.isConnected)return;
      local=rankFoods(packagedFoods.concat(pantry,...foodCache.values()),words,onlyRaw).slice(0,50);

      refresh();
    }
    if(pantry.length)matchLocal();else loadPantry().then(matchLocal);
    if(cached||navigator.onLine===false){finished=true;refresh();return;}
    timer=setTimeout(async()=>{
      if(id!==version||!query.isConnected)return;
      const ctrl=request=new AbortController();
      const deadline=setTimeout(()=>ctrl.abort(),9000);
      const sources=[];
      if(!onlyRaw)sources.push(['Open Food Facts','https://search.openfoodfacts.org/search?'+new URLSearchParams({
        q:term,page_size:'75',fields:'product_name,product_name_en,generic_name,generic_name_en,brands,nutriments,serving_size,serving_quantity,serving_quantity_unit'
      })]);
      if(!local.length||immediate||onlyRaw){
        const params=new URLSearchParams({api_key:'DEMO_KEY',pageSize:'75',query:onlyRaw?term+' raw':term});
        if(onlyRaw)params.set('dataType','SR Legacy');
        // Our server holds the real key. The shared demo key is the backup if that route can't answer.
        sources.push(['USDA','/api/foods?'+new URLSearchParams({q:term,raw:onlyRaw?'1':'0'}),'https://api.nal.usda.gov/fdc/v1/foods/search?'+params]);
      }
      await Promise.all(sources.map(async([source,url,backup])=>{
        if(foodCooldown.get(source)>Date.now()){failed=true;return;}
        try{
          let response=await fetch(url,{signal:ctrl.signal,referrerPolicy:'no-referrer'});
          if(!response.ok&&backup)response=await fetch(backup,{signal:ctrl.signal,referrerPolicy:'no-referrer'});
          if(response.status===429)foodCooldown.set(source,Date.now()+60000);
          if(!response.ok)throw Error('Search failed');
          const rows=foodRows(await response.json(),source);
          if(id!==version||!query.isConnected)return;
          found.push(...rows);refresh();
        }catch{failed=true;}
      }));
      clearTimeout(deadline);
      if(id!==version||!query.isConnected)return;
      if(found.length){
        foodCache.set(key,found);
        if(foodCache.size>40)foodCache.delete(foodCache.keys().next().value);
      }
      finished=true;refresh();
    },immediate?0:650);
  }
  query.oninput=()=>search();
  raw.onchange=()=>{query.focus();search();};
  query.onfocus=()=>{if(selected)query.select();else if(items.length)show(items);};
  query.onblur=()=>setTimeout(()=>{if(document.activeElement!==query)close();},180);
  query.onkeydown=e=>{
    if(e.key==='Escape'){e.preventDefault();cancel();status.textContent='';return;}
    if(e.key==='Enter'){
      e.preventDefault();
      if(!list.hidden&&active>=0)choose(items[active]);else if(!selected)search(true);
    }
    if(items.length&&['ArrowDown','ArrowUp'].includes(e.key)){
      e.preventDefault();if(list.hidden)show(items);
      highlight(e.key==='ArrowDown'?(active+1)%items.length:active<=0?items.length-1:active-1);
    }
  };
}

let bodyDate='',scan=null,scanBusy=false;
const scanKey=()=>'meal-scan:'+storeKey;
function rememberScan(){
  try{
    if(scan)sessionStorage.setItem(scanKey(),JSON.stringify(scan));
    else sessionStorage.removeItem(scanKey());
  }catch{
    try{sessionStorage.removeItem(scanKey());}catch{}
  }
}
function clearScan(){
  scan=null;scanBusy=false;rememberScan();
}
function restoreScan(){
  try{
    const saved=JSON.parse(sessionStorage.getItem(scanKey()));
    if(!saved)return;
    if(Date.now()-saved.at>15*60*1000){clearScan();return;}
    scan=saved;bodyDate=scan.when;page='Body';
    if(!scan.result)scan.message=scan.jpeg?'Scan interrupted. Retry the estimate.':'Camera interrupted. Macros unchanged.';
  }catch{clearScan();}
}
function scanProblem(){
  if(navigator.onLine===false)return 'Reconnect to the internet to scan food.';
  try{return window.photoEstimate?.ready()??'Scanner is loading. Check your connection and try again.';}
  catch{return 'Scanner setup failed. Reload and try again.';}
}
function showScan(){
  if(!scan||page!=='Body'||(bodyDate||localDate())!==scan.when)return;
  render();
  $('meal-scan-heading')?.scrollIntoView({block:'center'});
}
function cancelMealPhoto(job){
  if(scan!==job)return;
  clearScan();
  notify('Macros unchanged.',3000);
}
function scanError(job,message){
  if(scan!==job)return;
  scanBusy=false;job.message=message;rememberScan();showScan();
}
async function estimatePhoto(job){
  if(scan!==job||scanBusy||!job.jpeg)return;
  const problem=scanProblem();
  if(problem){scanError(job,problem);return;}
  scanBusy=true;job.message='Estimating meal…';rememberScan();showScan();
  let timeout;
  try{
    const found=await Promise.race([
      window.photoEstimate.run(job.jpeg,job.grams),
      new Promise((_,reject)=>{timeout=setTimeout(()=>reject(new Error('timeout')),60000);})
    ]);
    if(scan!==job)return;
    if(!found.food){
      delete job.jpeg;
      scanError(job,'No food detected. Try another photo.');return;
    }
    if(!['calories','protein','carbs','fat'].every(k=>Number.isFinite(found[k])&&found[k]>=0))throw Error('incomplete');
    state.aiOk=true;
    job.result={...found,grams:job.grams};
    delete job.jpeg;
    job.message='Estimate ready. Review the numbers and tap Add to day’s total.';
    rememberScan();
    try{await persist();}catch{job.message='Estimate ready, but device storage failed. Check your storage before logging.';}
    if(scan===job){scanBusy=false;showScan();}
  }catch(e){
    const reason=e.message==='timeout'?'The estimate timed out.':e.message==='incomplete'?'The estimate was incomplete.':'Could not estimate this photo.';
    scanError(job,e.message==='timeout'?reason+' Check your allowance before retrying.':e.message||reason);
  }finally{clearTimeout(timeout);}
}
function mealJPEG(source,w,h){
  if(!w||!h)throw Error('No image');
  const scale=Math.min(1,768/Math.max(w,h)),canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
  canvas.getContext('2d').drawImage(source,0,0,canvas.width,canvas.height);
  const url=canvas.toDataURL('image/jpeg',.82);
  if(!url.startsWith('data:image/jpeg;base64,'))throw Error('Image encoding failed');
  return url;
}
function reviewMeal(job,jpeg){
  if(scan!==job||scanBusy)return;
  const dialog=el('dialog',null,document.body,'confirm-dialog');
  dialog.setAttribute('aria-label','Review meal photo');
  const preview=el('img',null,dialog);
  preview.src=jpeg;preview.alt='Meal preview';
  preview.style.cssText='display:block;width:100%;max-height:43dvh;object-fit:contain;border-radius:12px;margin-bottom:12px';
  const weight=field(dialog,'Meal weight (g, optional)','number',job.grams??'');
  weight.min='0.1';weight.step='any';weight.inputMode='decimal';weight.placeholder='Food only';
  const message=el('p','',dialog,'muted');
  const actions=el('div',null,dialog,'settings-actions section-gap');
  function close(){dialog.close();dialog.remove();}
  function readWeight(){
    if(weight.validity.badInput||(weight.value!==''&&!(weight.valueAsNumber>0))){
      message.textContent='Enter a positive weight or leave it blank.';weight.focus();return false;
    }
    job.grams=weight.value===''?null:weight.valueAsNumber;
    return true;
  }
  const send=button('Estimate macros',actions,()=>{
    if(!readWeight()||scan!==job||scanBusy)return;
    send.disabled=true;close();job.jpeg=jpeg;job.at=Date.now();rememberScan();estimatePhoto(job);
  },'primary');
  button('Retake',actions,()=>{
    if(!readWeight())return;
    close();delete job.jpeg;rememberScan();openMealCamera(job);
  });
  function cancel(){close();cancelMealPhoto(job);}
  button('Cancel',actions,cancel);
  dialog.oncancel=e=>{e.preventDefault();cancel();};
  dialog.showModal();
}
function openMealCamera(job){
  return openTrackerCamera({
    label:'Food camera',hint:'Fit the whole meal in the frame.',
    current:()=>job===scan,cancel:()=>cancelMealPhoto(job),
    process:source=>mealJPEG(source,source.videoWidth||source.width,source.videoHeight||source.height),
    accept:jpeg=>reviewMeal(job,jpeg),
    fail:()=>scanError(job,'Unable to open the image. Try taking another photo.')
  });
}
function phoneCapture(options){
  // Keep this input outside the view that cloud sync can redraw.
  const input=el('input',null,document.body);
  input.type='file';input.accept='image/*';input.hidden=true;input.setAttribute('capture','environment');
  input.oncancel=()=>{input.remove();options.cancel();};
  input.onchange=async()=>{
    const file=input.files?.[0];input.remove();
    if(!options.current())return;
    let bitmap;
    try{
      bitmap=await createImageBitmap(file,{resizeQuality:'medium'});
      if(!options.current())return;
      const result=options.process(bitmap);
      bitmap.close?.();bitmap=null;
      options.accept(result);
    }catch{options.fail();}
    finally{bitmap?.close?.();}
  };
  input.click();
}
async function openTrackerCamera(options){
  if(!navigator.mediaDevices?.getUserMedia||!window.HTMLDialogElement){phoneCapture(options);return;}
  const dialog=el('dialog',null,document.body,'confirm-dialog');
  dialog.setAttribute('aria-label',options.label);
  const video=el('video',null,dialog);
  video.autoplay=true;video.muted=true;video.playsInline=true;
  video.style.cssText='display:block;width:100%;max-height:55vh;border-radius:12px;object-fit:contain';
  const info=el('p','Opening camera…',dialog,'muted');
  const actions=el('div',null,dialog,'settings-actions section-gap');
  let stream,closed=false;
  function stop(){stream?.getTracks().forEach(track=>track.stop());video.srcObject=null;}
  function close(){
    closed=true;stop();window.removeEventListener('pagehide',close);
    if(dialog.open)dialog.close();dialog.remove();
  }
  function cancel(){close();options.cancel();}
  dialog.oncancel=e=>{e.preventDefault();cancel();};
  window.addEventListener('pagehide',close);
  const capture=button('Capture',actions,()=>{
    if(!options.current()){close();return;}
    try{
      const result=options.process(video);
      close();options.accept(result);
    }catch{info.textContent='Camera is not ready. Try again.';}
  },'primary');
  capture.disabled=true;
  button('Cancel',actions,cancel);
  button('Use phone camera',actions,()=>{close();phoneCapture(options);});
  try{
    dialog.showModal();
    stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:960}},audio:false});
    if(closed||!options.current()){close();return;}
    video.srcObject=stream;await video.play();
    if(closed)return;
    capture.disabled=false;info.textContent=options.hint;
  }catch{
    stop();capture.remove();video.remove();
    info.textContent='Camera preview unavailable. Use your phone camera instead.';
  }
}
async function saveForm(btn,target,changes,message){
  const previous=Object.keys(changes).map(k=>[k,target[k]]);
  const owner=state;
  Object.assign(target,changes);
  btn.disabled=true;btn.textContent='Saving…';
  try{await persist();}
  catch{
    for(const [k,v] of previous)if(target[k]===changes[k]){
      if(v===undefined)delete target[k];else target[k]=v;
    }
    btn.disabled=false;btn.textContent=btn.dataset.action;
    notify('Could not save. Check device storage and try again.');
    return;
  }
  if(state!==owner)return;
  if(changes.nutritionPlan)planDraft=null;
  render();notify(message);
}
function savedButton(btn,saved,valid=true){
  btn.dataset.action??=btn.textContent;
  btn.disabled=saved||!valid;
  btn.classList.toggle('is-saved',saved);
  btn.textContent=saved?'✓ Saved':btn.dataset.action;
  btn.setAttribute('aria-label',saved?btn.dataset.action+' — saved':btn.dataset.action);
}
function body() {
  const when=bodyDate||localDate();
  hero('DAILY LOG','Nutrition','');

  if(nutritionView==='Plan'){planCard(el('div',null,$('view'),'section-gap'));return;}

  const c=card($('view'),'Daily entry');
  const d=field(c,'Date','date',when);d.onchange=()=>{if(d.value){bodyDate=d.value===localDate()?'':d.value;render();}};
  const data=state.body[when]||{};
  const grid=el('div',null,c,'field-grid');
  const fields={}, goals=dailyMacroGoals();
  for(const [key,label] of [['weight','Weight (lb)'],['calories','Calories'],['protein','Protein (g)'],['carbs','Carbs (g)'],['fat','Fat (g)']]) {
    const input=field(grid,label,'number',data[key]??'');input.min='0';input.step='any';fields[key]=input;
    if(goals && Number.isFinite(goals[key])) {
      const labelElement=input.parentElement, wrap=el('span',null,labelElement,'goal-input');
      wrap.append(input);
      const target=el('span','/'+goals[key],wrap,'goal-suffix');
      target.setAttribute('aria-hidden','true');
      input.placeholder='0';
      input.setAttribute('aria-label',label+', daily goal '+goals[key]);
    }
  }
  const saveEntry=button('Save daily entry',c,()=>{
    if(Object.values(fields).some(i=>i.value!=='' && (+i.value<0 || !Number.isFinite(+i.value)))){notify('Enter valid positive values.');return;}
    const entry=Object.fromEntries(Object.entries(fields).filter(([,i])=>i.value!=='').map(([k,i])=>[k,+i.value]));
    if(!retainDiary(when,entry))return;
    entry.at=Date.now();
    renewOnSave();
    return saveForm(saveEntry,state.body,{[when]:entry},'Daily entry saved on this device.');
  },'primary section-gap');
  const updateEntry=()=>{
    const pairs=Object.entries(fields);
    const valid=pairs.every(([,i])=>i.validity.valid);
    const same=pairs.every(([k,i])=>i.value===''?state.body[when]?.[k]==null||state.body[when]?.[k]==='':state.body[when]?.[k]!=null&&state.body[when][k]!==''&&+i.value===+state.body[when][k]);
    savedButton(saveEntry,valid&&same&&!!state.body[when],valid&&!same);
  };
  for(const input of Object.values(fields))input.addEventListener('input',updateEntry);
  for(const input of Object.values(fields))input.addEventListener('change',()=>{
    if(!Object.values(fields).every(i=>i.validity.valid))return;
    const next=Object.fromEntries(Object.entries(fields).filter(([,i])=>i.value!=='').map(([k,i])=>[k,+i.value]));
    if(!retainDiary(when,next)){input.value=state.body[when]?.[Object.keys(fields).find(k=>fields[k]===input)]??'';return;}
    state.body[when]={...next,at:Date.now()};persist();savedButton(saveEntry,true);
  });
  updateEntry();
  const send = button('Send entry to Nutrition sheet',c,async()=>{
    send.disabled=true; status.textContent='Sending to Nutrition sheet…';
    try { await syncBody(status); } finally { send.disabled=false; }
  },'section-gap');
  const status=el('p','',c,'inline-status'); status.id='nutrition-send-status'; status.setAttribute('role','status');
  const food=card($('view'),'Add food','section-gap');food.id='quick-food';
  pick(food,'Meal',meals,mealSlot,v=>mealSlot=v);
  foodSearch(food,addFood);
  const current=scan?.when===when?scan:null;
  if(current?.message){
    const info=el('p',current.message,food,'inline-status');
    info.setAttribute('role','status');
  }
  const scanner=el('div',null,food,'meal-scanner section-gap');scanner.id='meal-scan-heading';
  const grams=field(scanner,'Meal weight (g, optional)','number',current?.grams??'');
  grams.inputMode='decimal';grams.min='0';grams.step='any';grams.placeholder='Food only';
  const planInfo=el('div',null,scanner,'scan-plan');planInfo.id='scan-plan';planInfo.setAttribute('aria-live','polite');
  window.photoEstimate?.refresh?.();
  const take=button('Take a food photo',scanner,()=>{
    if(scanBusy)return;
    if(grams.validity.badInput||(grams.value!==''&&!(grams.valueAsNumber>0))){
      notify('Use a positive meal weight or leave it blank.');grams.focus();return;
    }
    const problem=scanProblem();
    if(problem){notify(problem);return;}
    scan={when,grams:grams.value===''?null:grams.valueAsNumber,at:Date.now(),message:'Waiting for a photo…'};
    rememberScan();openMealCamera(scan);
  });
  take.disabled=scanBusy;grams.disabled=scanBusy;
  if(current&&!scanBusy){
    if(current.jpeg)button('Review and retry',food,()=>reviewMeal(current,current.jpeg),'section-gap');
    button('Discard scan',food,()=>{clearScan();render();},'subtle section-gap');
  }
  // Typing macros by hand is the rare path, so it stays folded unless a scan filled it in.
  const manual=disclosure(food,'Enter macros manually',!!current?.result||openMenus.has('manual-food'));
  manual.ontoggle=()=>manual.open?openMenus.add('manual-food'):openMenus.delete('manual-food');
  const foodName=field(manual,'Food name (optional)','text','');
  const foodGrid=el('div',null,manual,'field-grid'), meal={};
  for(const [key,label] of [['calories','Calories'],['protein','Protein (g)'],['carbs','Carbs (g)'],['fat','Fat (g)']]) {
    const input=field(foodGrid,label,'number',current?.result?Math.round(current.result[key]):'');input.min='0';input.step='any';meal[key]=input;
  }
  button('Add to day’s total',manual,()=>{
    const added=Object.entries(meal).filter(([,i])=>i.value!=='');
    if(!added.length||added.some(([,i])=>!(+i.value>=0&&Number.isFinite(+i.value)))){notify('Enter at least one positive number.');return;}
    addFood(Object.fromEntries(added.map(([key,input])=>[key,Number(input.value)])),true);
  },'primary section-gap');
  function addFood(portion,manual=false,title='') {
    if(manual&&current===scan&&!scanBusy)clearScan();
    diaryChange(when,[{name:title||foodName.value.trim()||'Manual entry',meal:mealSlot,...portion}]);
  }
  diaryPanel(when,food);
}

function progressPhotos(parent) {
  const p=card(parent,'Progress photos');
  const photoDate=field(p,'Photo date','date',localDate());
  const actions=el('div',null,null,'settings-actions photo-actions section-gap');
  if(!googleConnected()) {
    el('p','Connect Google Drive before opening or uploading photos.',p,'muted');
    button('Connect Google Drive',actions,()=>connectGoogle(),'primary');
  }
  button('View progress photos',actions,()=>openPhotoWall(),'primary');
  p.append(actions);
  const pose=el('select',null,el('label','Photo view',p));
  for(const name of ['Front','Side','Back']){const o=el('option',name,pose);o.value=name;}
  const upload=field(p,'Upload a progress photo','file','');
  upload.accept='image/*';
  upload.onchange=()=>uploadProgress(upload.files[0]);
  upload.disabled=!googleConnected();
  async function uploadProgress(selected){
    if(!selected||upload.disabled)return;
    const when=photoDate.value;
    if(!when){notify('Choose a photo date first.');upload.value='';return;}
    const chosenPose=pose.value;
    upload.disabled=true;pose.disabled=true;
    try {
      await photoUser();
      if(!googleConnected()){notify('Connect Google Drive first.');return;}
      notify('Uploading to Progress Photos…');
      const bitmap=await createImageBitmap(selected);
      const scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));
      const canvas=document.createElement('canvas');canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
      canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
      const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('Could not prepare photo.')),'image/jpeg',.82));
      const photo=await window.progressVault.upload(accessToken,blob,chosenPose,when);
      state.photos.push(photo);await persist();render();notify(photo.organizationPending?'Photo saved. Open the photo wall to finish organizing Drive files.':'Photo saved to Progress Photos in Google Drive.');
    } catch(e){notify(photoError(e));}
    finally{upload.value="";upload.disabled=!googleConnected();pose.disabled=false;}
  };
  if(state.photos.some(x=>!x.driveId) || legacyMigrationMessage) {
    el('p','Older photos move automatically after Google Drive is connected. Previous sheet syncs may still contain copies.',p,'muted');
    const status=el('p','',p,'inline-status');status.id='legacy-photo-status';status.setAttribute('role','status');
    const retry=button('Retry automatic move',p,()=>migrateLegacyPhotos(true),'subtle section-gap');retry.id='legacy-photo-retry';
    updateLegacyStatus();
  }
}
let wallUnlocked=false, wallOpening=false, wallEpoch=0, wallObserver=null;
const wallUrls=new Map(), wallLoads=new Map();
async function photoUser() {
  const {auth}=await import('./sync.js');
  if(!auth.currentUser)throw new Error('Sign in to Lifting Tracker first.');
  return auth.currentUser;
}
function photoError(e) {
  if(e?.name==='NotAllowedError'||e?.name==='AbortError')return 'Device verification was cancelled or unavailable.';
  return e?.message||'Could not open progress photos.';
}
function safePhotoBackup() {
  const copy=structuredClone(state);
  copy.photos=copy.photos.filter(p=>p.driveId);
  if(copy.cloud?.pending)copy.cloud.pending=copy.cloud.pending.filter(e=>{try{return JSON.parse(e.key)[0]!=='photo';}catch{return false;}});
  return copy;
}
function closePhotoWall() {
  wallUnlocked=false;wallEpoch++;wallObserver?.disconnect();wallObserver=null;
  for(const url of wallUrls.values())if(url.startsWith('blob:'))URL.revokeObjectURL(url);
  wallUrls.clear();wallLoads.clear();
}
async function openPhotoWall() {
  if(!googleConnected()&&!await connectGoogle(false))return;
  if(wallOpening)return;
  wallOpening=true;
  const originPage=page;
  try {
    const user=await photoUser();
    await window.progressVault.verify(user);
    if(!googleConnected()){notify('Google Drive connection expired. Connect again, then view photos.');return;}
    const photos=await window.progressVault.inventory(accessToken);
    const current=await photoUser();
    if(current.uid!==user.uid || page!==originPage || document.visibilityState!=='visible')return;
    const ids=new Set(state.photos.filter(p=>p.driveId).map(p=>p.driveId));
    for(const p of photos)if(!ids.has(p.driveId)){state.photos.push(p);ids.add(p.driveId);}
    await persist();
    if(page!==originPage || document.visibilityState!=='visible')return;
    closePhotoWall();wallUnlocked=true;page='Photos';notify('');render();window.scrollTo(0,0);
  } catch(e){notify(photoError(e));} finally{wallOpening=false;}
}
let legacyMigrationBusy=false, legacyMigrationMessage='', legacyRetryTimer, legacyAttempts=0;
function updateLegacyStatus() {
  const status=$('legacy-photo-status'),retry=$('legacy-photo-retry');
  if(status)status.textContent=legacyMigrationMessage;
  if(retry){retry.hidden=!state.photos.some(p=>!p.driveId)||!googleConnected();retry.disabled=legacyMigrationBusy;}
}
async function migrateLegacyPhotos(manual=false) {
  if(legacyMigrationBusy || !state || !googleConnected() || !state.photos.some(p=>!p.driveId))return;
  if(manual)legacyAttempts=0;
  clearTimeout(legacyRetryTimer);
  legacyMigrationBusy=true;legacyMigrationMessage='Moving older photos to Google Drive…';updateLegacyStatus();
  const run=async()=>{
    const user=await photoUser(), key=storeKey, token=accessToken;
    const pending=state.photos.filter(p=>!p.driveId);
    let moved=0;
    for(const photo of pending) {
      if(storeKey!==key || !googleConnected() || accessToken!==token || (await photoUser()).uid!==user.uid)
        throw new Error('Connection changed.');
      if(!state.photos.some(p=>p.id===photo.id&&!p.driveId))continue;
      if(!photo.id || !/^data:image\//i.test(photo.src||''))throw new Error('An older photo could not be read.');
      let uploaded=await window.progressVault.findLegacy(token,String(photo.id));
      if(!uploaded) {
        const blob=await (await fetch(photo.src)).blob();
        uploaded=await window.progressVault.upload(token,blob,photo.pose,photo.date,String(photo.id));
      }
      if(storeKey!==key || (await photoUser()).uid!==user.uid)throw new Error('Account changed.');
      const index=state.photos.findIndex(p=>p.id===photo.id&&!p.driveId);
      if(index>=0) {
        const original=state.photos[index];state.photos[index]=uploaded;
        try{await persist();}catch(e){state.photos[index]=original;throw e;}
        moved++;legacyMigrationMessage='Moved '+moved+' older photo'+(moved===1?'':'s')+' to Google Drive.';updateLegacyStatus();
      }
    }
    legacyAttempts=0;
  };
  try {
    if(navigator.locks?.request) {
      await navigator.locks.request('lifting-photo-migration:'+storeKey,{ifAvailable:true},async lock=>{
        if(!lock)throw new Error('Another tab is moving photos.');
        await run();
      });
    } else await run();
  } catch(e) {
    legacyMigrationMessage='Photo move paused. Local copies are kept until upload succeeds. '+(e.message||'Try again.');
    if(++legacyAttempts<=3 && googleConnected() && navigator.onLine)
      legacyRetryTimer=setTimeout(()=>void migrateLegacyPhotos(),60000);
  } finally {legacyMigrationBusy=false;updateLegacyStatus();}
}
window.addEventListener('online',()=>void migrateLegacyPhotos());
function photoWall() {
  if(!wallUnlocked){hero('PROGRESS','Photos','Open your photo wall from Measurements to verify your identity.');return;}
  wallObserver?.disconnect();wallObserver=null;
  const epoch=wallEpoch;
  hero('PRIVATE PROGRESS','Photo wall','This wall locks when you leave it.');
  button('Lock and return to Progress',$('view'),()=>{closePhotoWall();page='Progress';notify('');render();window.scrollTo(0,0);},'subtle');
  const photos=[...state.photos].sort((a,b)=>b.date.localeCompare(a.date));
  if(!photos.length){el('p','No progress photos yet. Upload one from Progress.', $('view'),'muted section-gap');return;}
  const grid=el('div',null,$('view'),'photo-grid section-gap');
  const load=(photo,img,placeholder)=>{
    if(!wallUnlocked||epoch!==wallEpoch)return;
    if(!photo.driveId){img.src=photo.src;img.hidden=false;placeholder.remove();return;}
    if(!wallLoads.has(photo.id)) {
      const promise=window.progressVault.download(accessToken,photo.driveId).then(blob=>{
        const url=URL.createObjectURL(blob);
        if(!wallUnlocked||epoch!==wallEpoch){URL.revokeObjectURL(url);return '';}
        wallUrls.set(photo.id,url);return url;
      });
      wallLoads.set(photo.id,promise);
    }
    wallLoads.get(photo.id).then(url=>{if(url&&wallUnlocked&&epoch===wallEpoch){img.src=url;img.hidden=false;placeholder.remove();}})
      .catch(()=>{placeholder.textContent='Photo unavailable. Lock and reopen the wall to retry.';});
  };
  comparePhotos(grid,photos,load);
  if('IntersectionObserver' in window)wallObserver=new IntersectionObserver(entries=>{
    for(const e of entries)if(e.isIntersecting){wallObserver?.unobserve(e.target);e.target.loadPhoto?.();}
  },{rootMargin:'200px'});
  for(const photo of photos){
    const box=el('div',null,grid),img=el('img',null,box);img.hidden=true;
    img.alt=photo.pose+' photo from '+displayDate(photo.date);
    const placeholder=el('p','Loading photo…',box,'muted');
    el('p',photo.pose+' · '+displayDate(photo.date),box,'muted');
    if(!photo.driveId)el('p','Waiting to move to Google Drive.',box,'muted');
    box.loadPhoto=()=>load(photo,img,placeholder);
    if(wallObserver)wallObserver.observe(box);else box.loadPhoto();
  }
}
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='hidden' && page==='Photos'){closePhotoWall();page='Progress';render();}
});
window.addEventListener('pagehide',()=>{closePhotoWall();if(page==='Photos'){page='Progress';render();}});
$('auth-btn')?.addEventListener('click',()=>{if(page==='Photos'){closePhotoWall();page='Progress';render();}},{capture:true});

function chart(parent,points,byDate=false) {
  if(points.length<2){el('p',points.length?'Log one more day or widen the date range.':'No records in this range. Log this exercise or choose All.',parent,'muted');return;}
  const values=points.map(p=>p.value),lo=Math.min(...values),hi=Math.max(...values),w=600,h=120;
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 '+w+' '+h);svg.setAttribute('class','chart');svg.setAttribute('role','img');svg.setAttribute('aria-label',byDate?'Bodyweight in pounds over time':'Trend over time');
  const start=Date.parse(points[0].date),span=Date.parse(points.at(-1).date)-start;
  const position=(p,i)=>byDate&&span>0?(Date.parse(p.date)-start)/span:i/(points.length-1);
  const line=document.createElementNS(svg.namespaceURI,'polyline');
  line.setAttribute('points',points.map((p,i)=>(8+position(p,i)*(w-16))+','+(hi===lo?h/2:h-8-(p.value-lo)/(hi-lo)*(h-16))).join(' '));
  line.setAttribute('fill','none');line.setAttribute('stroke','#ffd66e');line.setAttribute('stroke-width','3');line.setAttribute('stroke-linejoin','round');svg.append(line);parent.append(svg);chartCursor(parent,svg,points,position);
  el('p',displayDate(points[0].date)+' – '+displayDate(points.at(-1).date)+(byDate?' · Range ':' · ')+lo+'–'+hi+' lb',parent,'muted');
}
// Calorie and macro plan (pounds). The maths lives in plan.js.
const bmiOf=(lb,inches)=>703*lb/(inches*inches);
let planDraft=null, sheetHistoryLoaded=false;
const AVERAGE_FROM=3;
const daysAgo=n=>{const d=new Date();d.setDate(d.getDate()-n);return localDate(d);};
// Sheet rows fill the gaps; anything saved in the app for the same day wins.
function measurementHistory(){
  const all={};
  for(const source of [state.sheetHistory||{},state.body])
    for(const [date,v] of Object.entries(source))
      for(const k of ['weight','calories'])if(v[k]>0)(all[date]||={})[k]=v[k];
  return all;
}
// The last seven days, today included.
function weekStats(){
  const all=measurementHistory(), mean=a=>a.reduce((t,x)=>t+x,0)/a.length;
  const pick=(from,to,k)=>{const out=[];for(let i=from;i<=to;i++){const v=all[daysAgo(i)]?.[k];if(v>0)out.push(v);}return out;};
  const weights=pick(0,6,'weight'), calories=pick(1,7,'calories');
  return {days:weights.length,weight:weights.length?Math.round(mean(weights)*10)/10:'',calories:calories.length?Math.round(mean(calories)):null};
}
// Maintenance worked out from the last four weeks: average intake minus what the weight trend explains.
function learnedMaintenance(formula){
  const all=measurementHistory(), dayNo=d=>Math.round(Date.parse(d)/86400000), today=dayNo(localDate());
  // A day counts as complete when its calories are at least half the formula estimate. Today is still in progress.
  const full=c=>c>=formula*.5;
  const usable=Object.entries(all).map(([date,v])=>({age:today-dayNo(date),...v})).filter(x=>x.age>=1);
  const recent=usable.filter(x=>x.age<=28);
  const weights=recent.filter(x=>x.weight>0), eaten=recent.filter(x=>full(x.calories));
  const span=weights.length?Math.max(...weights.map(x=>x.age))-Math.min(...weights.map(x=>x.age))+1:0;
  const progress={weighIns:weights.length,calorieDays:eaten.length,span};
  if(span<14||weights.length<8||eaten.length<10)return {progress};
  // Only calories eaten over the same stretch as the weigh-ins.
  const first=Math.max(...weights.map(x=>x.age)), intake=eaten.filter(x=>x.age<=first);
  if(intake.length<Math.max(10,span*.7))return {progress};
  const mean=a=>a.reduce((t,x)=>t+x,0)/a.length;
  const mx=mean(weights.map(x=>-x.age)), my=mean(weights.map(x=>x.weight));
  const slope=weights.reduce((t,x)=>t+(-x.age-mx)*(x.weight-my),0)/weights.reduce((t,x)=>t+(-x.age-mx)**2,0);
  const own=Math.min(formula*1.35,Math.max(formula*.65,mean(intake.map(x=>x.calories))-slope*3500));
  // Trust the logs more for each extra week of history.
  const history_=Math.max(...usable.filter(x=>x.weight>0||full(x.calories)).map(x=>x.age));
  const share=Math.min(.85,.4+.1*Math.floor(Math.max(0,history_-14)/7));
  return {progress,own:Math.round(own),share,blend:Math.round(formula+(own-formula)*share)};
}
// Compares this week's average with where the saved plan expected it to be.
function checkIn(p,week){
  if(p?.v!==2||!p.setOn)return null;
  const elapsed=Math.round((Date.parse(localDate())-Date.parse(p.setOn))/86400000);
  if(elapsed<7)return {text:'Your first check-in is in '+(7-elapsed)+(elapsed===6?' day.':' days.')};
  const start=+p.weight, goal=p.mode==='maintain'?start:+p.goal[p.mode];
  const planned=p.mode==='maintain'?null:planResult(p);
  if(planned?.error)return null;
  const rate=p.mode==='maintain'?0:(goal-start)/planned.weeks;
  const passed=p.mode==='maintain'?0:Math.min(elapsed/7,planned.weeks);
  // The average describes the middle of the week, about half a week ago.
  const expected=start+rate*Math.max(0,passed-3/7);
  const gap=week.weight-expected, slack=Math.max(1,start*.005);
  const summary='This week: '+week.weight+' lb average, plan expected about '+expected.toFixed(1)+' lb.'+(week.calories?' Logged calories averaged '+week.calories+' a day.':'');
  if(p.mode!=='maintain'&&(p.mode==='cut'?week.weight<=goal:week.weight>=goal))return {text:summary+' You reached your goal weight. Pick Maintain or set a new goal.'};
  if(Math.abs(gap)<=slack)return {text:summary+' You are on track.'};
  if(p.mode==='maintain')return {text:summary+' Your weight has moved '+(gap>0?'up.':'down.'),update:{weight:week.weight},label:'Recalculate at '+week.weight+' lb'};
  const behind=p.mode==='cut'?gap>0:gap<0;
  const weeks=Math.max(1,Math.ceil(Math.abs(goal-week.weight)/Math.abs(rate)));
  let text=summary+(behind?' You are behind plan.':' You are ahead of plan.');
  return {text,update:{weight:week.weight,weeks:{...p.weeks,[p.mode]:weeks}},label:'Update plan: '+weeks+(weeks===1?' week':' weeks')+' to go'};
}
function estimateActivity(description){
  const numbers=['zero','one','two','three','four','five','six','seven'];
  const t=description.toLowerCase().replace(/\b(zero|one|two|three|four|five|six|seven)\b/g,w=>numbers.indexOf(w))
    .replace(/weekdays/g,'5 days').replace(/daily|every day/g,'7 days').replace(/twice/g,'2 times').replace(/once/g,'1 time');
  const frequency=x=>Number(x.match(/\b([1-7])\s*(?:days?|times?|x|sessions?)\b/)?.[1]);
  const parts=t.replace(/(\d),(\d{3})/g,'$1$2').split(/[,;\n+]|\b(?:and|then)\b|\.\s/);
  const counts=parts.map(frequency).filter(Boolean);
  const common=counts.length===1?counts[0]:0;
  let hours=0,days=0,unknown=false;
  for(const part of parts){
    if(!/\b(lift|gym|strength|weight training|workouts?|train|wrestl|practice|sport|cardio|run|jog|walk|swim|bike|biking|cycl|football|soccer|basketball|dance|yoga|exercise|hiking)/.test(part))continue;
    if(/\b(no|never|don't|dont|without|little)\b/.test(part))continue;
    const n=frequency(part)||common||0;
    days=Math.max(days,n);
    const duration=part.match(/(\d+(?:\.\d+)?)\s*-?\s*(hours?|hrs?|h|minutes?|mins?|m)\b/);
    if(duration&&(n||/per week|weekly/.test(part)))hours+=+duration[1]*(duration[2][0]==='m'?1/60:1)*(n||1);
    else unknown=true;
  }
  const steps=t.replace(/(\d),(\d{3})/g,'$1$2').match(/(\d+(?:\.\d+)?)\s*(k?)\s*steps/);
  const walking=steps?+steps[1]*(steps[2]?1000:1):0;
  const labor=/physical job|manual labor|construction|warehouse/.test(t);
  const key=labor&&hours>=6?'athlete':hours>=8||days>=6||walking>=15000?'high':
    hours>=3||days>=3||walking>=9000||labor?'moderate':hours||days||walking>=5000||/on my feet/.test(t)?'light':
    !unknown&&(/sedentary|desk|mostly sit|no exercise|inactive/.test(t)||steps)?'sedentary':'';
  const details=[hours?+hours.toFixed(1)+' training hours/week':days?days+' active days/week':'',walking?walking+' steps/day':'',labor?'physical job':'',unknown?'Some durations or frequencies were unclear':''].filter(Boolean);
  return {key,summary:details.join(' · ')};
}
function activityEditor(parent,d,draw){
  const panel=el('div',null,parent,'activity-editor section-gap');
  const input=el('textarea',null,el('label','Weekly activity',panel));
  input.rows=4;input.maxLength=800;input.value=d.activityText||'';
  input.placeholder='Describe a typical week. Include how often and how long you train, daily steps, and time sitting or on your feet.';
  const apply=key=>{
    if(key!==d.activity)delete d.maintenance;
    d.activity=key;draw();
  };
  const estimate=button('Estimate activity',panel,()=>apply(estimateActivity(input.value).key));
  estimate.disabled=!input.value.trim();
  const note=el('p','',panel,'muted');
  const a=Planner.ACTIVITY[d.activity];
  const info=estimateActivity(input.value);
  note.textContent=a?a.label.split(' (')[0]+' · ×'+a.factor+(info.summary?' · '+info.summary:''):
    input.value?'Add training days and durations or choose a multiplier below.':'';
  note.hidden=!note.textContent;
  const manual=el('details',null,panel);
  el('summary','Adjust multiplier',manual);
  for(const [key,item] of Object.entries(Planner.ACTIVITY)){
    button(item.label+' · ×'+item.factor,manual,()=>apply(key),'quiz-answer').setAttribute('aria-pressed',String(key===d.activity));
  }
  input.oninput=()=>{
    d.activityText=input.value;estimate.disabled=!input.value.trim();
    if(d.activity){
      const {selectionStart,selectionEnd}=input;
      apply('');
      const fresh=parent.querySelector('.activity-editor textarea');
      fresh.focus();fresh.setSelectionRange(selectionStart,selectionEnd);
    }
  };
}
function newDraft(){
  const p=state.nutritionPlan;
  if(p?.v===2)return structuredClone(p);
  return {v:2,mode:'maintain',weight:'',height:p?.height||'',age:'',sex:'',activity:'',goal:{cut:'',bulk:''},weeks:{cut:12,bulk:16},custom:{}};
}
function planUser(d){
  return {weight:+d.weight,heightIn:+d.height,age:+d.age,sex:d.sex,activity:d.activity,maintenance:d.maintenance?.value};
}
// Everything shown is worked out from the draft, so calories can never be typed in.
function planResult(d){
  const user=planUser(d);
  if(!(user.weight>0&&user.heightIn>0&&user.age>0&&user.sex&&user.activity))return {error:'Fill in your details to see your calories.'};
  const mode=d.mode, target=mode==='maintain'?0:+d.goal[mode];
  if(mode!=='maintain'&&!(target>0))return {error:'Enter a goal weight for your '+mode+'.'};
  if(mode==='cut'&&(bmiOf(user.weight,user.heightIn)<18.5||bmiOf(target,user.heightIn)<18.5))return {error:'That weight is very low for your height, so no cutting plan is shown.'};
  const r=Planner.calories(mode,user,target,d.weeks[mode]);
  if(r.error)return r;
  let m=Planner.starterMacros(mode,user,r.calories);
  const c=d.custom[mode];
  if(c){
    // A changed calorie goal keeps the chosen protein and rebuilds carbs and fat.
    if(c.calories===r.calories)m={protein:c.protein,carbs:c.carbs,fat:c.fat};
    else{
      const k=Planner.editMacro(m,'protein',c.protein,r.calories,user.weight);
      m=Planner.editMacro(k,'fat',m.fat,r.calories,user.weight);
    }
  }
  return {...r,user,macros:m};
}
function dailyMacroGoals() {
  const p=state.nutritionPlan;
  if(p?.v!==2)return null;
  const r=planResult(p);
  return r.error?null:{calories:r.calories,...r.macros};
}
function maintenancePanel(box,d,user,draw){
  const formula=Planner.tdee({...user,maintenance:undefined}), found=learnedMaintenance(formula);
  const panel=el('div',null,box,'check-in section-gap');
  el('h3',d.maintenance?'Your maintenance: '+d.maintenance.value+' calories':'Starting estimate: '+formula+' calories',panel);
  if(d.maintenance)button('Use the formula instead',panel,()=>{apply(undefined);},'section-gap');
  if(!found.blend){
    const p=found.progress;
    el('p','To learn from your own data: '+Math.min(p.span,14)+' of 14 days, '+Math.min(p.weighIns,8)+' of 8 weigh-ins and '+Math.min(p.calorieDays,10)+' of 10 full calorie days. Log most days.',panel,'muted');
    return;
  }
  const current=d.maintenance?.value||formula;
  const waiting=d.reviewed&&Date.parse(localDate())-Date.parse(d.reviewed)<7*86400000;
  // Move at most 200 calories at a time so one odd week can't swing the plan.
  const next=Math.round(Math.min(current+200,Math.max(current-200,found.blend)));
  if(waiting||Math.abs(next-current)<50){el('p','Your logs agree closely enough for now. Checked weekly.',panel,'muted');return;}
  el('p','Your logs suggest maintenance is about '+found.own+'. Blended with the formula ('+Math.round(found.share*100)+'% your data), the new number is '+next+'.',panel,'muted');
  button('Accept '+next+' calories',panel,()=>apply({value:next}),'primary section-gap');
  button('Keep '+current,panel,()=>apply(d.maintenance,true),'section-gap');
  // Updates the on-screen plan and, if one is saved, the daily goals too.
  function apply(maintenance,kept){
    const change=plan=>{
      if(maintenance)plan.maintenance=maintenance;else delete plan.maintenance;
      if(maintenance||kept)plan.reviewed=localDate();else delete plan.reviewed;
    };
    change(d);
    if(state.nutritionPlan?.v===2){change(state.nutritionPlan);state.nutritionPlan.at=Date.now();persist();}
    draw();notify(kept?'Kept your current number.':'Maintenance updated.');
  }
}
// Compare editable choices and calculated targets, ignoring timestamps and numeric formatting.
function goalKey(d){
  if(d?.v!==2)return '';
  const r=planResult(d),m=r.macros;
  const choices=['cut','bulk'].map(mode=>{
    const target=+d.goal[mode];
    const limit=target>0&&Planner.ACTIVITY[d.activity]?Planner.weekLimits(mode,planUser(d),target):null;
    const min=limit?.min||1;
    return [target,Math.min(Math.max(104,min),Math.max(min,Math.round(d.weeks[mode])||min))];
  });
  return JSON.stringify([d.mode,+d.weight,+d.height,+d.age,d.sex,d.activity,d.activityText||'',d.maintenance?.value,choices,r.calories,m?.protein,m?.carbs,m?.fat]);
}
function planCard(stack){
  const c=card(stack,'Calorie and macro plan');
  const box=el('div',null,c);
  planDraft ||= newDraft();
  // Keep the button mounted when a number field blurs and redraws the planner.
  const goalButton=button('Set as my daily goals',c,()=>{
    const d=planDraft;
    if(!d||planResult(d).error||goalKey(d)===goalKey(state.nutritionPlan))return;
    const nutritionPlan={...structuredClone(d),setOn:localDate(),at:Date.now()};
    return saveForm(goalButton,state,{nutritionPlan},'Daily goals saved.');
  },'primary wide section-gap');
  el('p','Estimates only, not medical advice. Don’t use this planner if you are pregnant, have a medical condition or have had an eating disorder.',c,'muted section-gap');
  const draw=()=>{
    const d=planDraft ||= newDraft();
    box.replaceChildren();
    const week=weekStats(), averaged=week.days>=AVERAGE_FROM;
    if(averaged)d.weight=week.weight;
    else if(!d.weight)d.weight=week.weight;
    const grid=el('div',null,box,'field-grid');
    // Changing your details starts again from the formula.
    const bind=(input,key)=>{input.onchange=()=>{d[key]=input.value;if(key!=='weight')delete d.maintenance;draw();};};
    const weight=field(grid,averaged?'7-day average weight (lb)':'Current weight (lb)','number',d.weight);
    weight.step='0.1';weight.readOnly=averaged;bind(weight,'weight');
    bind(field(grid,'Height (inches)','number',d.height),'height');
    bind(field(grid,'Age','number',d.age),'age');
    const choose=(label,key,options)=>{
      const s=el('select',null,el('label',label,grid));
      for(const [v,t] of [['','Choose…'],...options])el('option',t,s).value=v;
      s.value=d[key];bind(s,key);
    };
    choose('Sex','sex',[['male','Male'],['female','Female']]);
    activityEditor(box,d,draw);
    button('Refresh from my sheet',box,()=>loadSheetHistory(draw),'section-gap');
    const review=averaged&&checkIn(state.nutritionPlan,week);
    if(review){
      const panel=el('div',null,box,'check-in section-gap');
      el('h3','Weekly check-in',panel);el('p',review.text,panel,'muted');
      if(review.update)button(review.label,panel,()=>{
        const next={...structuredClone(state.nutritionPlan),...review.update,setOn:localDate(),at:Date.now()};
        const result=planResult(next);
        if(result.error){notify(result.error);return;}
        if(next.mode!=='maintain')next.weeks[next.mode]=result.weeks;
        state.nutritionPlan=next;planDraft=null;persist();render();notify('Plan updated.');
      },'section-gap');
    }

    const user=planUser(d);
    if(user.weight>0&&user.heightIn>0&&user.age>0&&user.sex&&user.activity)maintenancePanel(box,d,user,draw);
    const modes=el('div',null,box,'plan-modes section-gap');
    const r=planResult(d);
    for(const mode of ['cut','maintain','bulk']){
      const on=d.mode===mode, tile=el('div',null,modes,'plan-mode'+(on?' on':''));
      const pick=button(mode[0].toUpperCase()+mode.slice(1),tile,()=>{d.mode=mode;draw();},on?'selected':'');
      pick.setAttribute('aria-pressed',on);
      if(mode==='maintain'){el('p','Hold your weight.',tile,'muted');continue;}
      const goal=field(tile,'Goal weight (lb)','number',d.goal[mode]);goal.step='0.1';
      goal.onchange=()=>{d.goal[mode]=goal.value;d.mode=mode;draw();};
      // Weeks can never go below the fastest safe pace.
      const ready=user.weight>0&&user.heightIn>0&&user.age>0&&user.sex&&user.activity&&+d.goal[mode]>0;
      const lim=ready?Planner.weekLimits(mode,user,+d.goal[mode]):null;
      const min=lim?.min||1, max=Math.max(104,min);
      d.weeks[mode]=Math.min(max,Math.max(min,Math.round(d.weeks[mode])||min));
      el('label','Weeks to '+mode,tile);
      const step=el('div',null,tile,'plan-weeks');
      const set=v=>{d.weeks[mode]=Math.min(max,Math.max(min,Math.round(v)||min));d.mode=mode;draw();};
      const less=button('−',step,()=>set(d.weeks[mode]-1));less.disabled=d.weeks[mode]<=min;less.setAttribute('aria-label','One week less to '+mode);
      const n=el('input',null,step);n.type='number';n.value=d.weeks[mode];n.min=min;n.max=max;n.setAttribute('aria-label','Weeks to '+mode);
      n.onchange=()=>set(+n.value);
      const more=button('+',step,()=>set(d.weeks[mode]+1));more.disabled=d.weeks[mode]>=max;more.setAttribute('aria-label','One week more to '+mode);
      if(lim?.min)el('p','Shortest allowed: '+lim.min+(lim.min===1?' week':' weeks'),tile,'muted');
    }

    if(r.error)el('p',r.error,box,'muted section-gap');
    else{
      const m=r.macros, w=r.user.weight;
      el('h3','Daily: '+r.calories+' calories',box).classList.add('section-gap');
      let pace=(d.maintenance?'Maintenance from your logs: ':'Starting estimate. Maintenance: ')+Planner.tdee(r.user)+' calories.';
      if(d.mode!=='maintain')pace+=' Pace: '+(Math.abs(w-d.goal[d.mode])/r.weeks).toFixed(1)+' lb per week.';
      el('p',pace,box,'muted');
      const row=el('div',null,box,'field-grid');
      const macroInputs={}, total=el('p','',null,'muted');row.classList.add('macro-rows');
      const floor=Math.max(0,Math.min(Math.round(w*Planner.MIN_FAT_PER_LB),Math.floor((r.calories-4*m.protein)/9)));
      const range={
        protein:[Math.min(m.protein,Math.round(w*.5)),Math.max(m.protein,Math.min(Math.round(w*1.5),Math.floor(r.calories/4)))],
        carbs:[0,Math.max(m.carbs,Math.floor((r.calories-4*m.protein-9*floor)/4))],
        fat:[Math.min(m.fat,floor),Math.max(m.fat,Math.floor((r.calories-4*m.protein)/9))]
      };
      const show=x=>{
        for(const [k,pair] of Object.entries(macroInputs))for(const i of pair)i.value=x[k];
        total.textContent='Suggested protein: '+Math.round(w*(d.mode==='cut'?.9:.7))+'–'+Math.round(w)+' g.';
      };
      for(const [key,label] of [['protein','Protein (g)'],['carbs','Carbs (g)'],['fat','Fat (g)']]){
        const input=field(row,label,'number',m[key]);input.min='0';input.step='1';
        const slider=el('input',null,input.parentElement,'macro-slider');
        slider.type='range';[slider.min,slider.max]=range[key];slider.step='1';slider.value=m[key];slider.setAttribute('aria-label',label+' slider');
        macroInputs[key]=[input,slider];
        const edit=value=>Planner.editMacro(m,key,value,r.calories,w);
        const save=value=>{d.custom[d.mode]={...edit(value),calories:r.calories};draw();};
        input.onchange=()=>save(input.value);
        // Dragging previews all three; letting go keeps them.
        slider.oninput=()=>show(edit(slider.value));
        slider.onchange=()=>save(slider.value);
      }
      box.append(total);show(m);
      if(d.custom[d.mode])button('Reset to recommended macros',box,()=>{delete d.custom[d.mode];draw();},'section-gap');
    }
    goalButton.hidden=!!r.error;
    const dirty=goalKey(d)!==goalKey(state.nutritionPlan);
    savedButton(goalButton,!dirty&&!r.error,!r.error);
    // Preview unsaved typing and slider changes before change/blur commits the draft.
    for(const input of box.querySelectorAll('input[type="number"],input[type="range"]')){
      const original=input.value;
      input.addEventListener('input',()=>{
        savedButton(goalButton,!dirty&&input.value===original&&!input.validity.badInput,!input.validity.badInput&&input.value!=='');
      });
    }
  };
  // planDraft is re-read so a check-in or cloud update replaces it.
  draw();
  if(!sheetHistoryLoaded&&state.settings.sheetId&&accessToken&&Date.now()<tokenExpires)loadSheetHistory(draw,true);
}
// Reads dated weights and calories from the linked Nutrition tab (rows may be out of order).
async function loadSheetHistory(draw,quiet){
  const tell=text=>{if(!quiet)notify(text);};
  if(!state.settings.sheetId){tell('Link a Google Sheet in Settings first.');return;}
  if(!quiet&&!await ensureGoogle()){tell('Connect Google Sheets first.');return;}
  sheetHistoryLoaded=true;
  try{
    const owner=state,sheetId=state.settings.sheetId, p=await locate(await openBook('UNFORMATTED_VALUE'),'Nutrition');
    if(!p||p.cols.weight===undefined||p.cols.date===undefined){tell('No date and weight columns found on a Nutrition tab.');return;}
    const kg=/kg/i.test(String(p.grid[p.header]?.[p.cols.weight]??'')), today=localDate(), found={};
    for(const r of p.grid.slice(p.header+1)){
      const date=dayOf(r?.[p.cols.date]??''), w=Number(r?.[p.cols.weight]), c=Number(r?.[p.cols.calories]);
      if(!date||date>today)continue;
      const entry={};
      if(w>0)entry.weight=kg?Math.round(w*22.0462)/10:w;
      if(c>0)entry.calories=c;
      if(Object.keys(entry).length)found[date]={...found[date],...entry};
    }
    if(owner!==state||sheetId!==state.settings.sheetId)return;
    state.sheetHistory=found;await persist();draw();tell('Sheet history loaded.');
  }catch(e){tell('Could not read your sheet. '+e.message);}
}

let benchView=null,deadliftView=null;
function liftTrend(records,lift,paused){
  const by={};
  for(const x of records){
    if(liftGroup(x.n)!==lift)continue;
    if(lift==='Bench'&&(x.n===pb||x.paused===true)!==paused)continue;
    const v=estimate(x.w,x.r);
    if(v!==null)by[x.date]=Math.max(by[x.date]||0,v);
  }
  return Object.entries(by).sort(([a],[b])=>a.localeCompare(b)).map(([date,value])=>({date,value}));
}
function bodyweightGraph(stack){
  const panel=card(stack,'Bodyweight');
  const stats=el('div',null,panel);
  function draw(){
    const today=localDate();
    const points=Object.entries(measurementHistory())
      .map(([date,row])=>({date,value:Number(row.weight)}))
      .filter(p=>inRange(p.date)&&p.date<=today&&Number.isFinite(Date.parse(p.date))&&Number.isFinite(p.value)&&p.value>0)
      .sort((a,b)=>a.date.localeCompare(b.date));
    stats.replaceChildren();
    const last=points.at(-1);
    if(last){
      const start=Date.parse(last.date)-6*86400000;
      const recent=points.filter(p=>Date.parse(p.date)>=start);
      const average=recent.reduce((sum,p)=>sum+p.value,0)/recent.length;
      if(recent.length>=2){
        el('div',average.toFixed(1)+' lb',stats,'stat');
        el('p','7-day average · '+recent.length+' weigh-ins through '+displayDate(last.date),stats,'muted');
        el('p','Latest weigh-in · '+last.value+' lb on '+displayDate(last.date),stats,'muted');
      }else{
        el('div',last.value+' lb',stats,'stat');
        el('p','Latest weigh-in · '+displayDate(last.date),stats,'muted');
      }
    }
    if(points.length<2)el('p',last?'Log one more day to see your trend.':'Log your weight on two dates in Nutrition to see your trend.',stats,'muted');
    else chart(stats,points,true);
  }
  draw();
  if(state.settings.sheetId){
    button('Refresh from my sheet',panel,()=>loadSheetHistory(draw),'section-gap');
    if(accessToken&&Date.now()<tokenExpires)loadSheetHistory(draw,true);
  }
}
function progress() {
  hero('LIFTING TRENDS','Progress','Estimated one-rep maximums and bodyweight over time.');
  const stack=el('div',null,$('view'),'stack');
  insights(stack);
  const records=allRecords().filter(x=>!x.once&&inRange(x.date));
  for(const lift of LIFTS){
    const c=card(stack,lift);
    const bench=lift==='Bench',dead=lift==='Deadlift';
    const normal=liftTrend(records,lift,false);
    const alternate=bench?liftTrend(records,lift,true):dead?liftTrend(records,RDL,false):[];
    const switches=bench||dead?el('div',null,c,'chips'):null;
    const stats=el('div',null,c);
    const controls=[];
    function draw(useAlternate){
      const points=useAlternate?alternate:normal;
      for(const [mode,btn] of controls){
        btn.classList.toggle('selected',mode===useAlternate);
        btn.setAttribute('aria-pressed',String(mode===useAlternate));
      }
      stats.replaceChildren();
      el('div',points.length?Math.max(...points.map(p=>p.value))+' lb':'—',stats,'stat');
      el('p','Best estimated max',stats,'muted');
      chart(stats,points);
    }
    if(switches){
      const labels=bench?['Touch and go','Competition paused']:['Deadlift',RDL];
      labels.forEach((label,i)=>{
        const mode=!!i;
        controls.push([mode,button(label,switches,()=>{
          if(bench)benchView=mode;else deadliftView=mode;
          draw(mode);
        })]);
      });
    }
    draw(!!switches&&((bench?benchView:deadliftView)??(!normal.length&&alternate.length>0)));
  }
  bodyweightGraph(stack);
  progressPhotos(stack);
}
function historyTable(records) {
  const c=card($('view'),'Logged sets'),wrap=el('div',null,c,'table-wrap'),table=el('table',null,wrap);
  const head=el('tr',null,el('thead',null,table));for(const h of ['Date','Exercise','Weight','Reps','Sets','Source'])el('th',h,head);
  const tb=el('tbody',null,table);
  const groups=new Map();
  for(const x of records.sort((a,b)=>b.date.localeCompare(a.date))) {
    const key=[x.date,x.n,x.mode||'lb',+x.w,+x.r].join('|');
    const g=groups.get(key)||groups.set(key,{...x,count:0,sources:new Set()}).get(key);
    g.count+=+x.count||1;g.sources.add(x.imported?'Import':x.synced?'Sheet':'Local');
  }
  for(const x of groups.values()) {
    const tr=el('tr',null,tb);
    for(const v of [displayDate(x.date),x.n,setWeightLabel(x),x.r,x.count+(x.count===1?' set':' sets'),[...x.sources].join(' + ')])el('td',v,tr);
  }
}
function download(name,content,type) {
  const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a');
  a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function settings() {
  hero('WORKSPACE','Settings','Manage local backups, installation and Google Sheets connection.');
  const stack=el('div',null,$('view'),'stack');
  programEditor(stack);
  const c=card(stack,'Google Sheets');
  el('p',state.settings.sheetId?'Linked sheet: '+(state.settings.sheetName||'your tracker'):'Link a sheet from your Google Drive, or have one made for you.',c,'muted');
  button('Choose from Google Drive',c,()=>chooseSheet(),'primary section-gap');
  button('Create a new tracker sheet',c,()=>createSheet(),'section-gap');
  button('Connect Google Sheets',c,()=>connectGoogle(true),'section-gap');
  loadGoogle().catch(()=>{});loadPicker().catch(()=>{});
  el('p',connectionLabel(),c,'notice-inline').id='google-connection-label';
  const importButton=button('Import workout history',c,()=>importLifts(importButton),'section-gap');
  if(state.sheetLifts?.rows?.length)el('p','Workout history imported '+displayDate(localDate(new Date(state.sheetLifts.at)))+'. Reimport to include new sets.',c,'muted');
  button('Check for tracker updates',c,async()=>{
    if(!state.settings.sheetId){notify('Link a Google Sheet in Settings first.');return;}
    try{
      if(!await ensureGoogle())return;
      if(await upgradeRDL()===undefined)notify('No automatic updates found. Custom layouts may need manual review.');
    }catch(e){notify('Tracker update stopped. '+e.message);}
  },'section-gap');
  button('Match my sheet layout',c,()=>openSheetMapping(c),'section-gap');
  if(state.settings.sheetMapping) el('p','Custom column mapping is saved on this device.',c,'muted');
  const cloud=card(stack,'Sheet sync');
  el('p','Optional. Shares your log between devices through an App Sync tab in your sheet. Signing in with Google already syncs your account.',cloud,'muted');
  el('p','',cloud,'notice-inline').id='cloud-status';
  updateCloudStatus();
  if(state.cloud?.enabled) {
    button('Sync now',cloud,async()=>{if(await ensureGoogle())await cloudSync();}, 'primary section-gap');
    button('Pause cloud sync',cloud,()=>{state.cloud.enabled=false;persist();notify('Cloud sync paused on this device.');render();},'section-gap');
  } else button('Enable cloud sync',cloud,enableCloud,'primary section-gap');
  const backup=card(stack,'Backup and transfer');
  el('p','Export a backup of your log.',backup,'muted');
  const actions=el('div',null,backup,'settings-actions');
  button('Export backup',actions,()=>download('lifting-log-'+localDate()+'.json',JSON.stringify(safePhotoBackup(),null,2),'application/json'));
  const imp=field(backup,'Import backup','file','');imp.accept='.json,application/json';
  imp.onchange=async()=>{
    if(!imp.files[0])return;
    try {
      const data=JSON.parse(await imp.files[0].text());
      const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
      if(data.version!==1||!isObj(data.sessions)||!isObj(data.body)||!Array.isArray(data.photos)||!isObj(data.settings))throw new Error();
      if(!await askConfirm('Replace this device’s current local log with the backup?'))return;
      const base=emptyState();state={...base,...data,settings:{...base.settings,...data.settings,clientId:data.settings.clientId||DEFAULT_CLIENT_ID}};accessToken='';await persist();notify('Backup imported.');render();
    }catch{notify('That backup could not be imported.');}
  };
  const csv=card(stack,'Spreadsheet export');
  button('Download workout CSV',csv,()=>{
    const rows=[['Date','Exercise','Weight (lb)','Reps','Sets','Top set','Paused']];
    for(const x of allRecords())rows.push([x.date,x.n,x.w,x.r,x.count,hasTop(x.n)?!!x.top:'',!!x.paused]);
    download('lifting-log-'+localDate()+'.csv',rows.map(r=>r.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(',')).join('\n'),'text/csv');
  },'section-gap');
  const install=card(stack,'Install on your phone');
  el('p','Open the hosted site in Chrome or Safari. Use the browser’s Install app or Add to Home Screen option. Installation requires HTTPS or localhost.',install,'muted');
}
function loadGoogle() {
  if(window.google?.accounts?.oauth2)return Promise.resolve();
  if(!googleLoading)googleLoading=new Promise((resolve,reject)=>{
    const script=document.createElement('script');script.src='https://accounts.google.com/gsi/client';
    script.onload=resolve;script.onerror=()=>{googleLoading=null;reject(new Error('Could not load Google connection.'));};document.head.append(script);
  });
  return googleLoading;
}
const DRIVE_SCOPE='https://www.googleapis.com/auth/drive.file';
const googleConnected=()=>!!accessToken && Date.now()<tokenExpires;
let googleRequest=null,nextAutoConnect=0;
function connectionLabel(){
  if(googleConnected())return 'Google Sheets connected.';
  return state.settings.sheetId?'Sheet linked. Google access renews on your next Sheets action.':'Choose or create a sheet to link it.';
}
function refreshGoogleStatus(){
  const label=$('google-connection-label');
  if(label)label.textContent=connectionLabel();
  if(state?.cloud?.enabled&&!googleConnected()){
    cloudMessage='Changes stay queued until Google access resumes.';
    updateCloudStatus();
  }
}
function expireDrive(){accessToken='';tokenExpires=0;refreshGoogleStatus();}
window.addEventListener('drive-authorization-expired',expireDrive);
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible'&&state)refreshGoogleStatus();
});
window.addEventListener('online',()=>{
  if(state?.cloud?.enabled&&googleConnected())scheduleCloud();
});
function connectGoogle(interactive=true){
  if(googleRequest)return googleRequest;
  if(!interactive&&googleConnected())return Promise.resolve(true);
  googleRequest=requestDriveAccess(interactive).finally(()=>{googleRequest=null;});
  return googleRequest;
}
// GIS needs a user gesture. Renew during a sync-enabled save, never from a timer.
function renewOnSave(){
  if(!state.cloud?.enabled||!state.settings.sheetId||googleConnected()||googleRequest||
    !navigator.userActivation?.isActive||navigator.onLine===false||Date.now()<nextAutoConnect||
    !window.google?.accounts?.oauth2)return;
  nextAutoConnect=Date.now()+10*60*1000;
  void connectGoogle(false).then(ok=>{if(ok)nextAutoConnect=0;});
}
function requestDriveAccess(interactive) {
  if(!DEFAULT_CLIENT_ID){notify('Google connection is not configured.');return Promise.resolve(false);}
  // GIS must open its popup directly from a click. Loading the library or
  // waiting for device verification first can consume the browser gesture.
  if(!window.google?.accounts?.oauth2) {
    notify('Loading Google connection. Please tap Connect again when it is ready.');
    loadGoogle().then(()=>notify('Google connection is ready. Tap Connect again.'))
      .catch(e=>notify(e.message||'Could not load Google connection.'));
    return Promise.resolve(false);
  }
  return new Promise(resolve=>{
    try {
      const client=google.accounts.oauth2.initTokenClient({
        client_id:DEFAULT_CLIENT_ID,scope:DRIVE_SCOPE,
        callback:response=>{
          if(response.error||!response.access_token){notify('Google connection was not completed.');resolve(false);return;}
          if(!google.accounts.oauth2.hasGrantedAllScopes(response,DRIVE_SCOPE)) {
            notify('Google Drive permission was not granted. Tap Connect and allow Drive access.');resolve(false);return;
          }
          accessToken=response.access_token;tokenExpires=Date.now()+Number(response.expires_in||3600)*1000-60000;
          notify('Google connected.');refreshGoogleStatus();if(interactive)render();resolve(true);
          void migrateLegacyPhotos();
          if(state.cloud?.enabled)scheduleCloud();
        },
        error_callback:error=>{
          notify(error?.type==='popup_failed_to_open'
            ?'Google could not open its sign-in window. Allow popups for this site, then tap Connect again.'
            :'Google sign-in was closed. Tap Connect to try again.');
          resolve(false);
        }
      });
      client.requestAccessToken({prompt:interactive?'select_account':''});
    } catch(e){notify(e.message||'Could not connect to Google.');resolve(false);}
  });
}
async function ensureGoogle() {
  if(accessToken && Date.now()<tokenExpires)return true;
  if(!state.settings.sheetId){notify('Link a Google Sheet in Settings first.');return false;}
  return connectGoogle(false);
}
async function sheetsAPI(path,method='GET',data) {
  const url='https://sheets.googleapis.com/v4/spreadsheets/'+encodeURIComponent(state.settings.sheetId)+path;
  const token=accessToken;
  const response=await fetch(url,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(data?{body:JSON.stringify(data)}:{})});
  if(response.status===401){
    if(accessToken===token)expireDrive();
    throw Error('Google access expired. Repeat this action to renew it.');
  }
  const result=await response.json();
  if(!response.ok)throw new Error(result.error?.message||'Google Sheets request failed.');
  return result;
}
const rangeName = (sheet,range) => "'"+sheet.replace(/'/g,"''")+"'!"+range;
const readRange = async (sheet,range) => {
  const q=encodeURIComponent(rangeName(sheet,range));
  return (await sheetsAPI('/values/'+q+'?valueRenderOption=UNFORMATTED_VALUE')).values||[];
};
const boldHeader=sheetId=>({repeatCell:{range:{sheetId,startRowIndex:0,endRowIndex:1},cell:{userEnteredFormat:{textFormat:{bold:true}}},fields:'userEnteredFormat.textFormat.bold'}});
// Writes into the person's own layout: finds tabs and columns by their headers and only fills empty cells.
const TAB_NAMES={Bench:['bench','benchpress','flatbench'],'Front Squat':['frontsquat','frontsquats'],'Back Squat':['backsquat','backsquats','squat','squats'],
  Deadlift:['deadlift','deadlifts'],[RDL]:['romaniandeadlift','romaniandeadlifts','rdl','rdls'],Accessories:['accessories','accessory','assistance'],Nutrition:['nutrition','diet','macros','bodyweight']};
const HEADER_NAMES={date:['date','sessiondate','day'],exercise:['exercise','exercisename','movement','lift'],weight:['weight','load','lbs','lb','kg','pounds','morningweight','bodyweight'],
  reps:['reps','rep','repetitions'],sets:['sets','set','setcount'],e1rm:['e1rm','1rm','estimated1rm','est1rm'],volume:['volume','tonnage'],top:['topset','top'],paused:['paused','pause','pausedbench','comppaused','competitionpaused'],
  notes:['notes','note','comments','comment'],calories:['calories','kcal','cals'],protein:['protein'],carbs:['carbs','carbohydrates'],fat:['fat','fats']};
const cleanName=v=>String(v??'').toLowerCase().replace(/\(.*?\)/g,'').replace(/[^a-z0-9]/g,'');
const blank=v=>v===undefined||v===null||v===''||v===false;
const groupOf=name=>{const g=liftGroup(name);return g===fs?'Front Squat':g==='Back squat'?'Back Squat':g==='Bench'||g==='Deadlift'||g===RDL?g:'Accessories';};
const headerColumns=row=>Object.fromEntries(Object.entries(HEADER_NAMES).map(([f,names])=>[f,row.findIndex(h=>names.includes(cleanName(h)))]).filter(([,i])=>i>=0));
function findHeader(grid,needed){
  for(let i=0;i<Math.min(grid.length,20);i++){const cols=headerColumns(grid[i]||[]);if(needed(cols))return {header:i,cols};}
  return null;
}
async function openBook(renderOption='FORMULA'){
  const meta=await sheetsAPI('?fields=sheets.properties');
  const tabs=new Map(meta.sheets.map(s=>[s.properties.title,s.properties])), grids=new Map();
  const grid=async title=>{
    if(!grids.has(title))grids.set(title,(await sheetsAPI('/values/'+encodeURIComponent("'"+title.replace(/'/g,"''")+"'")+'?valueRenderOption='+renderOption)).values||[]);
    return grids.get(title);
  };
  return {tabs,grid};
}
// Returns where a category lives, or null when the sheet has nowhere for it.
async function locate(book,group){
  const food=group==='Nutrition';
  const needed=food?c=>'date' in c&&['weight','calories','protein'].some(f=>f in c)
    :c=>'date' in c&&'weight' in c&&'reps' in c&&(group!=='Accessories'||'exercise' in c);
  const saved=state.settings.sheetMapping?.groups?.[group];
  if(saved?.tab){
    if(!book.tabs.has(saved.tab))throw new Error('The tab “'+saved.tab+'” is gone. Redo Match my sheet layout.');
    const grid=await book.grid(saved.tab), header=state.settings.sheetMapping.headerRow-1, found=headerColumns(grid[header]||[]);
    const cols=Object.fromEntries(Object.entries(saved.columns).filter(([,c])=>c).map(([f,c])=>[f,columnIndex(c)]));
    for(const [f,i] of Object.entries(cols))if(Object.entries(found).some(([other,j])=>j===i&&other!==f))throw new Error('Columns on “'+saved.tab+'” have moved. Redo Match my sheet layout.');
    return {tab:saved.tab,grid,header,cols};
  }
  const named=[...book.tabs.keys()].filter(t=>TAB_NAMES[group].includes(cleanName(t)));
  for(const tab of named){const grid=await book.grid(tab), hit=findHeader(grid,needed);if(hit)return {tab,grid,...hit};}
  if(named.length)throw new Error('Could not read the headers on “'+named[0]+'”. Use Match my sheet layout.');
  if(food)return null;
  // One combined log with an Exercise column also works.
  const logs=[];
  for(const tab of book.tabs.keys()){
    if(tab==='App Sync'||Object.values(TAB_NAMES).some(n=>n.includes(cleanName(tab))))continue;
    const grid=await book.grid(tab), hit=findHeader(grid,c=>'date' in c&&'exercise' in c&&'weight' in c&&'reps' in c);
    if(hit)logs.push({tab,grid,...hit});
  }
  if(logs.length>1)throw new Error('Several tabs could hold '+group+'. Choose one in Match my sheet layout.');
  return logs[0]||null;
}
// Columns that hold formulas are never written to.
function formulaColumns({grid,header,cols}){
  return new Set(Object.values(cols).filter(i=>/^=.*(ARRAYFORMULA|\{)/i.test(String(grid[header]?.[i]??''))||grid.slice(header+1).some(r=>String(r?.[i]??'').startsWith('='))));
}
async function places(groups, {createMissing=false}={}){
  let book=await openBook();const found=new Map(), missing=[];
  for(const g of groups){const p=await locate(book,g);if(p)found.set(g,p);else missing.push(g);}
  if(missing.length){
    if(!createMissing && !await askConfirm('Your sheet has no place for: '+missing.join(', ')+'. Add new tabs for these? Your existing tabs stay as they are.'))return null;
    for(const g of missing){
      const header=g==='Nutrition'?['Date','Weight','Calories','Protein','Carbs','Fat']:['Date','Exercise','Weight','Reps','Sets','Top Set',...(g==='Bench'?['Paused']:[]),'Notes'];
      if(g==='Accessories'||g===RDL)header.splice(5,1);
      const added=await sheetsAPI(':batchUpdate','POST',{requests:[{addSheet:{properties:{title:g}}}]});
      await sheetsAPI('/values:batchUpdate','POST',{valueInputOption:'RAW',data:[{range:rangeName(g,'A1'),values:[header]}]});
      await sheetsAPI(':batchUpdate','POST',{requests:[boldHeader(added.replies[0].addSheet.properties.sheetId)]});
    }
    book=await openBook();
    for(const g of missing)found.set(g,await locate(book,g));
  }
  return {book,found};
}
async function writeCells(book,data,lastRows){
  const requests=[];
  for(const [tab,row] of lastRows){
    const p=book.tabs.get(tab), have=p.gridProperties?.rowCount||1000;
    if(row>have)requests.push({appendDimension:{sheetId:p.sheetId,dimension:'ROWS',length:row-have}});
  }
  if(requests.length)await sheetsAPI(':batchUpdate','POST',{requests});
  await sheetsAPI('/values:batchUpdate','POST',{valueInputOption:'USER_ENTERED',data});
}
function lastUsedRow({grid,header,cols},keys,skip){
  let last=header;
  const used=keys.map(k=>cols[k]).filter(i=>i!==undefined&&!skip.has(i));
  for(let i=header+1;i<grid.length;i++)if(used.some(c=>!blank(grid[i]?.[c])))last=i;
  return last;
}
// Move only recognized lift rows, keeping the rest of each source row intact.
async function rdlPlan(book,needed){
  const named=g=>[...book.tabs.keys()].find(t=>TAB_NAMES[g].includes(cleanName(t)));
  const mapped=g=>state.settings.sheetMapping?.groups?.[g]?.tab;
  const sourceTab=mapped('Accessories')||named('Accessories');
  const targetTab=mapped(RDL)||named(RDL);
  if(!sourceTab&&!needed)return null;
  if(sourceTab&&!mapped('Accessories')&&!needed){
    const grid=await book.grid(sourceTab);
    if(!findHeader(grid,c=>['date','exercise','weight','reps'].every(k=>k in c)))return null;
  }
  const src=sourceTab?await locate(book,'Accessories'):null;
  const matches=[];
  if(src)for(let i=src.header+1;i<src.grid.length;i++){
    if(pullType(src.grid[i]?.[src.cols.exercise])===RDL)matches.push(i);
  }
  if(!needed&&!matches.length)return null;
  if(targetTab===sourceTab&&targetTab)throw Error('Map Romanian Deadlift to a separate tab first.');
  if(targetTab&&!matches.length)return null;
  const requests=[];
  let dst,id;
  if(targetTab){
    dst=await locate(book,RDL);
    id=book.tabs.get(dst.tab).sheetId;
  }else{
    id=Math.max(0,...[...book.tabs.values()].map(p=>p.sheetId))+1;
    if(id>2147483647)throw Error('Choose a Romanian Deadlift tab in Settings.');
    requests.push({addSheet:{properties:{sheetId:id,title:RDL,gridProperties:{rowCount:1000,columnCount:26,frozenRowCount:1}}}});
    requests.push(...(await templateRequests(id)).requests);
    requests.push(boldHeader(id));
    dst={tab:RDL,header:0,grid:[['Date','Weight','Reps','Sets','','Volume','Notes']],cols:{date:0,weight:1,reps:2,sets:3,notes:6}};
  }
  const skip=formulaColumns(dst);
  const change=(sheetId,rowIndex,columnIndex,v)=>{
    const cell=v==null||v===''?{}:{userEnteredValue:{[typeof v==='number'?'numberValue':typeof v==='boolean'?'boolValue':'stringValue']:v}};
    requests.push({updateCells:{start:{sheetId,rowIndex,columnIndex},rows:[{values:[cell]}],fields:'userEnteredValue'}});
  };
  const capacity=book.tabs.get(dst.tab)?.gridProperties?.rowCount||1000;
  let next=lastUsedRow(dst,Object.keys(dst.cols),skip)+1,moved=0,skipped=0;
  const kg=p=>/kg/i.test(p.grid[p.header][p.cols.weight]);
  for(const index of matches){
    const row=src.grid[index],values={};
    const fields=['date','exercise','weight','reps','sets','notes','top'].filter(f=>src.cols[f]!=null);
    for(const f of fields)values[f]=row[src.cols[f]];
    const invalid=fields.some(f=>String(values[f]??'').startsWith('=')||
      (f!=='exercise'&&!blank(values[f])&&(dst.cols[f]==null||skip.has(dst.cols[f]))));
    if(invalid||blank(values.date)||blank(values.weight)||blank(values.reps)||kg(src)!==kg(dst)){
      skipped++;continue;
    }
    if(blank(values.sets))values.sets=1;
    if(Number.isFinite(+values.weight)&&Number.isFinite(+values.reps)&&Number.isFinite(+values.sets)){
      values.e1rm=estimate(+values.weight,+values.reps);
      values.volume=+values.weight*+values.reps*+values.sets;
    }
    for(const [f,v] of Object.entries(values)){
      const col=dst.cols[f];
      if(col!=null&&!skip.has(col)&&v!=null&&v!=='')change(id,next,col,v);
    }
    for(const f of fields)if(row[src.cols[f]]!=null)change(book.tabs.get(src.tab).sheetId,index,src.cols[f],null);
    next++;moved++;
  }
  if(next>capacity)requests.splice(targetTab?0:1,0,{appendDimension:{sheetId:id,dimension:'ROWS',length:next-capacity}});
  return {requests,moved,skipped,sourceTab,targetTab,signature:JSON.stringify([src?.grid,dst.grid,requests])};
}
// Upgrade recognized tracker layouts only. Leave custom mappings and occupied rows intact.
async function trackerUpdate(book,needed){
  const dashboard=book.tabs.has('Dashboard')?await book.grid('Dashboard'):[];
  const standard=cleanName(dashboard[0]?.[0])==='lift'&&['beste1rm','e1rm'].includes(cleanName(dashboard[0]?.[1]))&&
    book.tabs.has('Bench')&&book.tabs.has('Deadlift');
  const add=standard&&!state.settings.sheetMapping?.groups?.[RDL]?.tab&&
    ![...book.tabs.keys()].some(t=>TAB_NAMES[RDL].includes(cleanName(t)));
  const move=await rdlPlan(book,needed||add);
  const requests=move?.requests.slice()||[],changes=[];
  if(move&&!move.targetTab)changes.push('add the Romanian Deadlift tab');
  if(move?.moved)changes.push('move '+move.moved+' Romanian deadlift entries from “'+move.sourceTab+'” to “'+(move.targetTab||RDL)+'”');
  const bench=book.tabs.has('Bench')?await book.grid('Bench'):[];
  const h=bench[0]||[],cols=headerColumns(h);
  const known=cols.date===0&&cols.weight===1&&cols.reps===2&&cols.paused===7&&
    (cols.e1rm===4||/^=.*e1rm/i.test(h[4]||''));
  const b=standard?dashboard.findIndex(r=>cleanName(r[0])==='bench'||cleanName(r[0])==='benchpress'):-1;
  const free=standard&&(add||book.tabs.has(RDL))&&!dashboard.some(r=>TAB_NAMES[RDL].includes(cleanName(r[0])))&&
    (dashboard[5]||[]).slice(0,4).every(v=>v==null||v==='');
  const legacy=v=>typeof v==='string'&&v.startsWith('=')&&/MAX\s*\(/i.test(v)&&!/<>\s*TRUE/i.test(v);
  const header=known&&legacy(h[4])&&/e1rm/i.test(h[4]);
  const summary=known&&b>0&&legacy(dashboard[b][1])&&/bench'?\s*!\s*\$?E/i.test(dashboard[b][1]);
  if(header||summary||free){
    const template=(await templateRequests()).requests;
    const rows=title=>{
      const id=template.find(r=>r.addSheet?.properties.title===title).addSheet.properties.sheetId;
      return template.find(r=>r.updateCells?.start.sheetId===id&&r.updateCells.start.rowIndex===0).updateCells.rows;
    };
    const write=(tab,rowIndex,columnIndex,values)=>requests.push({updateCells:{
      start:{sheetId:book.tabs.get(tab).sheetId,rowIndex,columnIndex},rows:[{values}],fields:'userEnteredValue'}});
    if(header)write('Bench',0,4,[rows('Bench')[0].values[4]]);
    if(summary)write('Dashboard',b,1,[rows('Dashboard')[3].values[1]]);
    if(header||summary)changes.push('update the bench e1RM formulas to prefer touch and go');
    if(free){write('Dashboard',5,0,rows('Dashboard')[5].values);changes.push('add Romanian Deadlift to the dashboard');}
  }
  if(!move&&!requests.length)return null;
  return {requests,changes,skipped:move?.skipped||0,signature:JSON.stringify([move?.signature,requests,h,dashboard])};
}
let movingRDL=false;
async function upgradeRDL(needed=false){
  if(movingRDL)throw Error('A sheet update is in progress.');
  movingRDL=true;
  try{
    const sheet=state.settings.sheetId;
    const plan=await trackerUpdate(await openBook(),needed);
    if(!plan)return;
    const warning=plan.skipped?' '+plan.skipped+' rows need manual review and will stay in Accessories.':'';
    if(!plan.requests.length){notify('No rows moved.'+warning);return true;}
    const message='Update this tracker? This will '+plan.changes.join(', ')+'.'+warning;
    if(!await askConfirm(message))return false;
    const check=await trackerUpdate(await openBook(),needed);
    if(sheet!==state.settings.sheetId||check?.signature!==plan.signature)throw Error('Sheet changed. Review the update again.');
    // A single Sheets batch commits the destination and source changes together.
    await sheetsAPI(':batchUpdate','POST',{requests:plan.requests});
    notify('Tracker updated.'+warning);
    return true;
  }finally{movingRDL=false;}
}
async function syncSets() {
  if(!await ensureGoogle())return;
  const pending=[];
  for(const s of Object.values(state.sessions))for(const x of Object.values(s.sets))
    if(x.done && !x.synced)pending.push({x,date:s.date,group:x.once?'Accessories':groupOf(x.n)});
  try{
    const upgraded=await upgradeRDL(pending.some(p=>p.group===RDL));
    if(upgraded===false)return;
    if(!pending.length){if(upgraded!==true)notify('There are no unsent sets.');return;}
  }catch(e){notify('Sheet update stopped. '+e.message);return;}
  notify('Reading your sheet…');
  try {
    const where=await places([...new Set(pending.map(p=>p.group))]);
    if(!where){notify('Nothing was sent.');return;}
    const data=[], next=new Map(), lastRows=new Map(), plan=new Map();
    for(const {x,date,group} of pending) {
      const p=where.found.get(group), skip=formulaColumns(p);
      const kg=p.cols.weight!==undefined&&/kg/i.test(String(p.grid[p.header]?.[p.cols.weight]??''));
      const w=kg?Math.round(Number(x.w)*4.5359237)/10:Number(x.w);
      const values={date,exercise:x.n,weight:w,reps:Number(x.r),sets:1,e1rm:estimate(w,x.r),volume:w*Number(x.r),
        top:group==='Accessories'||group===RDL?undefined:!!x.top,paused:group==='Bench'?(x.n===pb||!!x.paused):undefined,notes:x.notes||undefined};
      const writes=Object.entries(p.cols).filter(([f,i])=>!skip.has(i)&&values[f]!==undefined&&values[f]!==null);
      let row=next.get(p.tab)??lastUsedRow(p,['date','exercise','weight','reps'],skip)+1;
      while(writes.some(([,i])=>!blank(p.grid[row]?.[i])))row++;
      next.set(p.tab,row+1);lastRows.set(p.tab,row+1);
      if(!plan.has(p.tab))plan.set(p.tab,row+1);
      for(const [f,i] of writes)data.push({range:rangeName(p.tab,columnName(i)+(row+1)),values:[[values[f]]]});
    }
    const summary=[...plan].map(([tab,row])=>'“'+tab+'” starting at row '+row).join(', ');
    if(!await askConfirm('Add '+pending.length+' completed sets to '+summary+'? Existing entries are not changed.')){notify('Nothing was sent.');return;}
    await writeCells(where.book,data,lastRows);
    for(const {x} of pending){x.synced=true;x.at=Date.now();}
    await persist();render();notify('Added '+pending.length+' sets to '+[...plan.keys()].join(', ')+'.');
  }catch(e){notify('Sync could not be confirmed. Check the sheet before retrying to avoid duplicates. '+e.message);}
}
const dayOf=v=>{
  if(typeof v==='number')return new Date(Date.UTC(1899,11,30)+v*86400000).toISOString().slice(0,10);
  const t=Date.parse(v);return /^\d{4}-\d{2}-\d{2}$/.test(v)?v:Number.isNaN(t)?'':localDate(new Date(t));
};
async function syncBody(status) {
  const report = message => { ($('nutrition-send-status') || status).textContent=message; };
  if(!await ensureGoogle()){report('Connect Google Sheets to send your entry.');return;}
  const when=bodyDate||localDate(), entry=state.body[when];
  if(!entry||!Object.keys(entry).length){report('Save a daily entry first.');return;}
  try {
    const where=await places(['Nutrition'], {createMissing:true});
    if(!where){report('Nothing was sent.');return;}
    const p=where.found.get('Nutrition'), skip=formulaColumns(p);
    let row=p.grid.findIndex((r,i)=>i>p.header&&dayOf(r?.[p.cols.date]??'')===when);
    const isNew=row<0;
    if(isNew)row=lastUsedRow(p,['date','weight','calories','protein','carbs','fat'],skip)+1;
    const data=[];
    const kg=/kg/i.test(String(p.grid[p.header]?.[p.cols.weight]??''));
    for(const f of ['date','weight','calories','protein','carbs','fat']){
      const i=p.cols[f];let v=f==='date'?when:entry[f];
      if(i===undefined||skip.has(i)||v===undefined||v===''||v===null)continue;
      if(f==='weight'&&kg)v=Math.round(Number(v)*4.5359237)/10;
      const old=p.grid[row]?.[i];
      if(!blank(old)){
        if(f==='date'||Number(old)===Number(v))continue;
      }
      data.push({range:rangeName(p.tab,columnName(i)+(row+1)),values:[[v]]});
    }
    if(data.length&&['weight','calories','protein','carbs','fat'].some(f=>entry[f]!=null&&!blank(p.grid[row]?.[p.cols[f]])&&Number(p.grid[row][p.cols[f]])!==(f==='weight'&&kg?Math.round(entry[f]*4.5359237)/10:+entry[f]))&&!await askConfirm('Your sheet has different numbers for '+displayDate(when)+'. Replace them?','Replace','Keep sheet')){report('Nothing was sent.');return;}
    if(!data.length){report('Your sheet is already up to date for '+displayDate(when)+'.');return;}
    await writeCells(where.book,data,new Map([[p.tab,row+1]]));
    report('Daily entry sent to “'+p.tab+'”.');
  }catch(e){report('Could not confirm the daily sync. Check your sheet. '+e.message);}
}
function cloudEntities() {
  const map=new Map(),key=(...parts)=>JSON.stringify(parts);
  if(state.seedHistory?.length)map.set(key('history'),state.seedHistory);
  if(Object.keys(state.planWeights||{}).length)map.set(key('weights'),state.planWeights);
  for(const [sid,s] of Object.entries(state.sessions)) {
    if(Object.keys(s.variants||{}).length)map.set(key('variants',sid),{date:s.date,day:s.day,variants:s.variants});
    for(const [sk,x] of Object.entries(s.sets||{})) {
      if(x.once || x.done || x.r!=='' || x.top || x.synced)map.set(key('set',sid,sk),{date:s.date,day:s.day,set:x});
    }
  }
  for(const [day,value] of Object.entries(state.body))map.set(key('body',day),value);
  return map;
}
const sameValue=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const snapshotEntities=map=>new Map([...map].map(([k,v])=>[k,structuredClone(v)]));
const newer=(a,b)=>!b || a.stamp>b.stamp || (a.stamp===b.stamp && a.id>b.id);
function queueCloud(key,value,deleted=false) {
  const c=state.cloud,previous=c.versions[key];
  const event={id:uid(),key,stamp:Math.max(Date.now(),(previous?.stamp||0)+1),deleted,value:deleted?null:structuredClone(value)};
  c.versions[key]={id:event.id,stamp:event.stamp};c.pending.push(event);
}
function captureCloudChanges() {
  const current=cloudEntities(),c=state.cloud;
  if(c?.initialized) {
    for(const [key,value] of current)if(!sameValue(value,cloudBaseline.get(key)))queueCloud(key,value);
    for(const key of cloudBaseline.keys())if(!current.has(key))queueCloud(key,null,true);
  }
  cloudBaseline=snapshotEntities(current);
}
function applyCloudEvent(event) {
  const [kind,a,b]=JSON.parse(event.key),v=event.value;
  if(kind==='history'){state.seedHistory=event.deleted?[]:v;return;}
  if(kind==='weights'){state.planWeights=event.deleted?{}:v;return;}
  if(kind==='body'){if(event.deleted)delete state.body[a];else state.body[a]=v;return;}
  if(kind==='photo')return; // Photo contents never enter the shared sheet.

  if(kind==='variants'){
    if(event.deleted){if(state.sessions[a])state.sessions[a].variants={};return;}
    const s=state.sessions[a]||={date:v.date,day:v.day,sets:{},variants:{}};
    s.variants=v.variants;return;
  }
  if(kind==='set'){
    if(event.deleted){if(state.sessions[a])delete state.sessions[a].sets[b];return;}
    const s=state.sessions[a]||={date:v.date,day:v.day,sets:{},variants:{}};
    s.sets[b]=v.set;
  }
}
function encodeEvent(event) {
  const bytes=new TextEncoder().encode(JSON.stringify(event));
  let binary='';
  for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(binary);
}
function decodeEvent(payload) {
  const binary=atob(payload),bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}
async function readCloudEvents() {
  const rows=await readRange('App Sync','A:F'),parts=new Map();
  for(const row of rows.slice(1)) {
    const [id,stamp,key,index,total,payload]=row;
    if(typeof id!=='string'||typeof payload!=='string')continue;
    if(!parts.has(id))parts.set(id,{stamp:Number(stamp),key,total:Number(total),chunks:[]});
    parts.get(id).chunks[Number(index)]=payload;
  }
  const events=new Map();
  for(const [id,p] of parts) {
    if(p.chunks.filter(x=>typeof x==='string').length!==p.total)continue;
    try {
      const e=decodeEvent(p.chunks.join(''));
      if(e.id===id&&e.key===p.key&&e.stamp===p.stamp)events.set(id,e);
    }catch{}
  }
  return events;
}
// App Sync is for the app, not the person: keep it hidden and warn before edits.
async function lockSyncTab() {
  const meta=await sheetsAPI('?fields=sheets(properties,protectedRanges)');
  const tab=meta.sheets.find(s=>s.properties.title==='App Sync');
  if(!tab)return;
  const {sheetId,hidden}=tab.properties, requests=[];
  if(!hidden)requests.push({updateSheetProperties:{properties:{sheetId,hidden:true},fields:'hidden'}});
  if(!tab.protectedRanges?.length)requests.push({addProtectedRange:{protectedRange:{range:{sheetId},description:'Used by the app. Do not edit.',warningOnly:true}}});
  if(requests.length)await sheetsAPI(':batchUpdate','POST',{requests});
}
async function ensureCloudTab() {
  const meta=await sheetsAPI('?fields=sheets.properties');
  if(meta.sheets.some(s=>s.properties.title==='App Sync')) {
    const header=await readRange('App Sync','A1:F1');
    if(!header.length && !(await readRange('App Sync','A:F')).length) {
      await sheetsAPI('/values:batchUpdate','POST',{valueInputOption:'RAW',data:[{range:rangeName('App Sync','A1:F1'),values:[['Event ID','Time','Key','Part','Parts','Data']]}]});
    } else if(header[0]?.[0]!=='Event ID'||header[0]?.[5]!=='Data')throw new Error('The App Sync tab has an unexpected format.');
    return;
  }
  try {
    const added=await sheetsAPI(':batchUpdate','POST',{requests:[{addSheet:{properties:{title:'App Sync'}}}]});
    await sheetsAPI('/values:batchUpdate','POST',{valueInputOption:'RAW',data:[{range:rangeName('App Sync','A1:F1'),values:[['Event ID','Time','Key','Part','Parts','Data']]}]});
    await sheetsAPI(':batchUpdate','POST',{requests:[boldHeader(added.replies[0].addSheet.properties.sheetId)]});
  }catch(e){
    const check=await sheetsAPI('?fields=sheets.properties');
    if(!check.sheets.some(s=>s.properties.title==='App Sync'))throw e;
  }
}
async function appendCloudEvents(events) {
  events=events.filter(e=>{try{return JSON.parse(e.key)[0]!=='photo';}catch{return false;}});
  const rows=[];
  for(const e of events) {
    const encoded=encodeEvent(e),chunks=encoded.match(/.{1,30000}/g)||[''];
    chunks.forEach((chunk,i)=>rows.push([e.id,e.stamp,e.key,i,chunks.length,chunk]));
  }
  if(!rows.length)return;
  const range=encodeURIComponent(rangeName('App Sync','A:F'));
  for(let i=0;i<rows.length;i+=20)
    await sheetsAPI('/values/'+range+':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS','POST',{values:rows.slice(i,i+20)});
}
async function enableCloud() {
  if(!await ensureGoogle())return;
  if(!await askConfirm('Enable cloud sync to your connected Google Sheet? Workout history and daily entries will be readable by anyone who can access that sheet. Existing cloud entries win on conflicts.'))return;
  state.cloud={enabled:true,initialized:false,versions:{},pending:[]};
  cloudBaseline=snapshotEntities(cloudEntities());
  await persistRaw(false);
  await cloudSync();
}
function scheduleCloud() {
  clearTimeout(cloudTimer);
  cloudTimer=setTimeout(()=>cloudSync(),1200);
}
async function cloudSync() {
  if(!state.cloud?.enabled)return;
  if(cloudBusy){cloudAgain=true;return;}
  if(!googleConnected()){refreshGoogleStatus();return;}
  cloudBusy=true;
  try {
    await ensureCloudTab();
    await lockSyncTab().catch(e=>console.warn(e));
    const remote=await readCloudEvents();
    const latestByKey=new Map();
    for(const e of remote.values())if(newer(e,latestByKey.get(e.key)))latestByKey.set(e.key,e);
    let applied=false;
    for(const [key,e] of latestByKey) {
      const local=state.cloud.versions[key];
      if(!local || newer(e,local)){applied=true;applyCloudEvent(e);state.cloud.versions[key]={id:e.id,stamp:e.stamp};}
    }
    const toSend=[],pendingNow=new Set((state.cloud.pending||[]).map(e=>e.id));
    for(const e of state.cloud.pending||[]) {
      const cur=latestByKey.get(e.key);
      if(!cur || newer(e,cur)){toSend.push(e);latestByKey.set(e.key,e);}
    }
    if(toSend.length)await appendCloudEvents(toSend);
    state.cloud.pending=(state.cloud.pending||[]).filter(e=>!pendingNow.has(e.id));
    state.cloud.initialized=true;
    cloudBaseline=snapshotEntities(cloudEntities());
    cloudMessage='Synced at '+new Date().toLocaleTimeString();
    await persistRaw(false);
    if(applied&&!/INPUT|TEXTAREA/.test(document.activeElement?.tagName))render();else updateCloudStatus();
  }catch(e){
    cloudMessage='Sync error: '+(e.message||'could not reach Google Sheets.');
    updateCloudStatus();
  }finally{
    cloudBusy=false;
    if(cloudAgain){cloudAgain=false;scheduleCloud();}
  }
}

// Each person can replace the built-in split with their own.
const WEEK=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const DEFAULT_PROGRAM=structuredClone(P);
function applyProgram(){
  // People who already logged workouts keep the original split. Everyone else starts empty.
  const hasLogged=(state.seedHistory||[]).length>0||Object.values(state.sessions).some(s=>s.day!=='extra'&&Object.values(s.sets).some(x=>x.done));
  const plan=state.program||(hasLogged?DEFAULT_PROGRAM:{});
  for(const d of Object.keys(P))delete P[d];
  for(const d of WEEK)if(plan[d])P[d]=plan[d];
  days.length=0;days.push(...Object.keys(P));
  const todayCode=WEEK[(new Date().getDay()+6)%7];
  if(!P[day])day=P[todayCode]?todayCode:days[0];
}
const planText=list=>list.map(ex=>{
  const groups=[];
  for(const t of ex.s){const last=groups.at(-1);if(last&&last.r===t.r)last.n++;else groups.push({r:t.r,n:1});}
  return ex.n+': '+groups.map(x=>x.n+'x'+x.r).join(', ');
}).join('\n');
function parseDay(text,label){
  return text.split('\n').map(line=>line.trim()).filter(Boolean).map(line=>{
    const at=line.lastIndexOf(':');
    const name=line.slice(0,at).trim(), groups=line.slice(at+1).split(',').map(x=>x.trim().match(/^(\d{1,2})\s*[x×]\s*(\d+(-\d+)?|AMRAP)$/i));
    if(at<1||!name||groups.some(x=>!x||!+x[1]))throw new Error(label+': check the line “'+line+'”. Example: Flat bench: 1x2-4, 2x5-7');
    return {n:name,s:groups.flatMap(x=>Array.from({length:+x[1]},()=>({w:null,r:x[2].toUpperCase()})))};
  });
}
function starterPlan([frequency,equipment,goal,length,sports]){
  const result=programData.plans[[frequency,equipment,length].join('-')];
  return {plan:structuredClone(result.plan),macros:programData.macros[[frequency,sports].join('-')],description:result.description};
}
function splitDay(parent,dayCode,name,prefix){
  const row=el('div',null,parent,'quiz-day');
  const toggle=button(dayNames[dayCode]+' · '+name,row,()=>{
    panel.hidden=!panel.hidden;
    toggle.setAttribute('aria-expanded',String(!panel.hidden));
  },'quiz-answer');
  const panel=el('div',null,row);
  panel.id=prefix+'-'+dayCode;panel.hidden=true;
  toggle.setAttribute('aria-controls',panel.id);
  toggle.setAttribute('aria-expanded','false');
  return {toggle,panel};
}
function splitQuiz(save,renamed){
  const questions=[
    ['How many days can you lift each week?',['2 days','3 days','4 days','5 days']],
    ['What equipment do you have?',['Full gym','Dumbbells']],
    ['What is your main goal?',['Build strength','Build muscle','Bulk up','Lose fat']],
    ['How long can you train?',['About 30 minutes','About 45 minutes','An hour or more']],
    ['Describe your typical week'],
    ['What are your current measurements?'],
    ['What weight are you aiming for?']
  ];
  const dialog=el('dialog',null,document.body,'confirm-dialog split-quiz');
  dialog.setAttribute('aria-labelledby','split-title');
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  const answers=[];
  const original=state,stamp=state.programAt,nutritionStamp=state.nutritionPlan?.at;
  const draft=newDraft(),week=weekStats(),averaged=week.days>=AVERAGE_FROM;
  if(averaged||!draft.weight)draft.weight=week.weight;
  const explanations=[
    'Practice heavier compound lifts for fewer reps to improve how much you can lift.',
    'Use moderate rep ranges and extra sets to build muscle size.',
    'Pair muscle-building workouts with a calorie surplus to gain weight gradually.',
    'Keep lifting to maintain muscle while working toward a lower weight.'
  ];
  function draw(i){
    dialog.replaceChildren();
    const mode=answers[2]===2?'bulk':answers[2]===3?'cut':null;
    const count=mode?questions.length:5,review=i===count;
    if(mode)draft.mode=mode;
    const top=el('div',null,dialog,'quiz-head');
    el('span',review?'YOUR PLAN':i<=2?'WORKOUT · '+(i+1)+' OF 5':'QUESTION '+(i+1)+' OF '+count,top,'eyebrow');
    button('Cancel',top,()=>dialog.close(),'subtle');
    const title=el('h2',review?'Your weekly split':questions[i][0],dialog);
    title.id='split-title';title.tabIndex=-1;
    function next(validate){
      const error=el('p','',dialog,'muted');
      error.setAttribute('role','alert');
      return button('Next',dialog,()=>{
        const message=validate?.();
        if(message){error.textContent=message;return;}
        draw(i+1);
      },'primary section-gap');
    }
    function number(parent,label,obj,key,step='any'){
      const input=field(parent,label,'number',obj[key]??'');
      input.min=step==='1'?'1':'0.1';input.step=step;
      input.required=true;input.inputMode=step==='1'?'numeric':'decimal';
      input.oninput=()=>{obj[key]=input.value;if(obj===draft&&key!=='weight')delete draft.maintenance;};
      return input;
    }
    if(review){
      const result=starterPlan(answers);
      el('p',result.description,dialog,'quiz-highlight');
      for(const [d,[name,ex]] of Object.entries(result.plan)){
        const {panel}=splitDay(dialog,d,name,'quiz');
        el('p',planText(ex),panel,'quiz-exercises');
      }
      const summary=el('div',null,dialog,'quiz-nutrition');
      el('p','Activity ×'+Planner.ACTIVITY[draft.activity].factor,summary,'muted');
      if(mode){
        const r=planResult(draft);
        if(r.error){draw(6);return;}
        const m=r.macros;
        el('strong',r.calories+' kcal/day',summary);
        el('p',m.protein+' g protein · '+m.carbs+' g carbs · '+m.fat+' g fat',summary);
        el('small',draft.weight+' → '+draft.goal[mode]+' lb · '+r.weeks+' weeks',summary);
      }else{
        el('strong','Suggested macro balance',summary);
        el('p',result.macros,summary);
      }
      el('p','Learn each movement first. Once your form is consistent, aim for one rep in reserve (RIR) on compound lifts. On the last set of a stable isolation exercise, you can stop at technical failure, when another clean rep is no longer possible.',dialog,'muted');
      const saveSplit=button(mode?'Save split and nutrition goals':'Save this split',dialog,()=>{
        if(state!==original||stamp!==state.programAt||(mode&&nutritionStamp!==state.nutritionPlan?.at)){
          dialog.close();notify('Your plan changed. Reopen the builder to review it.');return;
        }
        dialog.close();
        save(result.plan,mode?null:{macros:result.macros},mode?draft:null);
      },'primary section-gap');
      const splitKey=p=>JSON.stringify(WEEK.map(d=>p?.[d]?[p[d][0],planText(p[d][1])]:null));
      const sameNutrition=mode?goalKey(draft)===goalKey(state.nutritionPlan):state.splitGuide?.macros===result.macros;
      savedButton(saveSplit,!renamed&&sameNutrition&&splitKey(state.program)===splitKey(result.plan));
    }else if(i===5){
      const grid=el('div',null,dialog,'field-grid section-gap');
      const weight=number(grid,averaged?'7-day average (lb)':'Current weight (lb)',draft,'weight');
      weight.readOnly=averaged;
      const height=number(grid,'Height (inches)',draft,'height');
      const age=number(grid,'Age',draft,'age','1');
      const sex=el('select',null,el('label','Sex',grid));
      for(const [v,t] of [['','Choose…'],['male','Male'],['female','Female']])el('option',t,sex).value=v;
      sex.value=draft.sex;sex.required=true;
      sex.onchange=()=>{draft.sex=sex.value;delete draft.maintenance;};
      next(()=>[weight,height,age,sex].every(f=>f.checkValidity())?'':'Complete all four fields with valid values.');
    }else if(i===4){
      activityEditor(dialog,draft,()=>draw(i));
      const proceed=next(()=>{
        answers[4]=['high','athlete'].includes(draft.activity)?2:draft.activity==='moderate'?1:0;
      });
      proceed.disabled=!Planner.ACTIVITY[draft.activity];
    }else if(i===6){
      el('p',(mode==='bulk'?'Bulk up':'Lose fat')+' · Starting at '+draft.weight+' lb',dialog,'muted');
      const grid=el('div',null,dialog,'field-grid section-gap');
      const target=number(grid,'Goal weight (lb)',draft.goal,mode);
      const weeks=number(grid,'Time (weeks)',draft.weeks,mode,'1');
      next(()=>{
        if(!target.checkValidity()||!weeks.checkValidity())return 'Enter a goal weight and a whole number of weeks.';
        const r=planResult(draft);
        if(r.error)return r.error;
        if(r.weeks!==+draft.weeks[mode])return 'Choose at least '+r.weeks+' weeks for this goal or adjust your target.';
        if(r.weeks>Math.max(104,r.minWeeks))return 'Choose a shorter timeframe or an intermediate goal.';
        draft.weeks[mode]=r.weeks;
      });
    }else if(i===2){
      const options=questions[i][1].map((label,j)=>{
        const option=button(label,dialog,()=>{
          answers[i]=j;
          options.forEach((b,k)=>b.setAttribute('aria-pressed',String(k===j)));
          hint.textContent=explanations[j];proceed.disabled=false;
        },'quiz-answer');
        option.setAttribute('aria-pressed',String(answers[i]===j));return option;
      });
      const hint=el('p',explanations[answers[i]]||'',dialog,'muted');
      hint.setAttribute('aria-live','polite');
      const proceed=next();proceed.disabled=answers[i]===undefined;
    }else{
      questions[i][1].forEach((label,j)=>{
        const option=button(label,dialog,()=>{answers[i]=j;draw(i+1);},'quiz-answer');
        option.setAttribute('aria-pressed',String(answers[i]===j));
      });
    }
    if(i)button('Back',dialog,()=>draw(i-1),'subtle section-gap');
    dialog.scrollTop=0;
    if(dialog.open)title.focus();
  }
  draw(0);dialog.showModal();
}
function splitName(i){return i?'My Split '+i:'My Split';}
function emptySplit(slots){
  let i=0;
  while(slots.some(slot=>slot.name===splitName(i)))i++;
  return {id:uid(),name:splitName(i),program:{},guide:null};
}
function withoutSplit(slots,index){
  const next=slots.filter((_,i)=>i!==index);
  if(!next.length)next.push(emptySplit(next));
  return selectSplit(next,Math.min(index,next.length-1));
}
function savedSplits(){
  const slots=Array.isArray(state.programSlots)?state.programSlots.slice(0,4).map((slot,i)=>({...slot,id:slot.id??i})):[];
  const index=slots[state.activeSplit]?state.activeSplit:0;
  slots[index]={id:slots[index]?.id??index,name:slots[index]?.name||splitName(index),program:state.program||structuredClone(P),guide:state.splitGuide||null};
  return {slots,index};
}
function selectSplit(slots,index){
  const chosen=slots[index];
  return {programSlots:slots,activeSplit:index,program:chosen.program,splitGuide:chosen.guide||null,programAt:Date.now()};
}
function programEditor(stack){
  const c=card(stack,'Workout program');
  const {slots,index}=savedSplits(),stamp=state.programAt;
  const tabs=el('div',null,c,'chips split-tabs');
  let switching=false;
  async function switchTo(i,btn){
    if(switching||i===index||i>slots.length||i>=4)return;
    switching=true;
    try{
      if(programValues()!==baseline&&!await askConfirm('Switch splits and discard unsaved edits to this split?'))return;
      if(stamp!==state.programAt){render();notify('Your splits have changed. Please choose again.');return;}
      const next=slots.slice();
      if(i===next.length)next.push(emptySplit(next));
      btn.dataset.action=btn.textContent;
      await saveForm(btn,state,selectSplit(next,i),next[i].name+' selected.');
    }finally{switching=false;}
  }
  slots.forEach((slot,i)=>{
    const btn=button(slot.name,tabs,()=>switchTo(i,btn),i===index?'selected':'');
    btn.setAttribute('aria-pressed',String(i===index));
  });
  if(slots.length<4){
    const add=button('+',tabs,()=>switchTo(slots.length,add),'add-split');
    add.setAttribute('aria-label','Add another split');
  }
  const splitTitle=field(c,'Split name','text',slots[index].name);
  splitTitle.maxLength=40;splitTitle.placeholder=splitName(index);
  if(state.splitGuide){
    const guide=el('details',null,c,'section-gap');
    el('summary','Suggested macro balance',guide);
    el('p',state.splitGuide.macros,guide,'quiz-highlight');

  }
  el('p','Open a day to edit exercises. Save your program below.',c,'muted');
  const inputs=WEEK.map(d=>{
    const {toggle:title,panel:box}=splitDay(c,d,P[d]?.[0]||'Rest','program');
    const name=field(box,'Day name','text',P[d]?.[0]||'');
    const list=el('textarea',null,box);list.rows=8;list.value=P[d]?planText(P[d][1]):'';list.setAttribute('aria-label',d+' exercises');
    list.style.cssText='width:100%;box-sizing:border-box;font:inherit;padding:8px';
    name.oninput=list.oninput=()=>{title.textContent=dayNames[d]+' · '+(name.value.trim()||(list.value.trim()?'Workout':'Rest'));};
    return {d,name,list};
  });
  buildDays(inputs);
  const save=(plan,guide=null,nutrition=null)=>{
    if(switching||stamp!==state.programAt)return;
    const next=slots.slice();
    next[index]={id:slots[index].id,name:splitTitle.value.trim()||splitName(index),program:plan,guide};
    const changes=selectSplit(next,index);
    if(nutrition)changes.nutritionPlan={...structuredClone(nutrition),setOn:localDate(),at:changes.programAt};
    return saveForm(saveProgram,state,changes,nutrition?'Split and nutrition goals saved.':'Program saved.');
  };
  const actions=el('div',null,c,'settings-actions section-gap');
  const saveProgram=button('Save program',actions,()=>{
    try{
      const plan={};
      for(const {d,name,list} of inputs){const ex=parseDay(list.value,d);if(ex.some(x=>/^[=+@-]|\|/.test(x.n))||new Set(ex.map(x=>x.n.toLowerCase())).size!==ex.length)throw Error(d+': Use unique plain exercise names.');if(ex.length)plan[d]=[name.value.trim()||'Workout',ex];}
      if(!Object.keys(plan).length&&Object.keys(P).length)throw new Error('Add at least one exercise first.');
      save(plan,state.splitGuide);
    }catch(e){notify(e.message);}
  },'primary');
  const programValues=()=>JSON.stringify([splitTitle.value.trim()||splitName(index),...inputs.map(({name,list})=>[name.value.trim(),list.value.trim()])]);
  const baseline=programValues();
  function updateProgram(){
    const changed=programValues()!==baseline;
    savedButton(saveProgram,!changed&&!!state.program,changed&&(inputs.some(({list})=>list.value.trim())||!Object.keys(P).length));
  }
  for(const {name,list} of inputs)for(const input of [name,list])input.addEventListener('input',updateProgram);
  splitTitle.addEventListener('input',updateProgram);
  updateProgram();
  button('Help me build a split',actions,()=>splitQuiz(save,(splitTitle.value.trim()||splitName(index))!==slots[index].name));
  if(slots.length>1||Object.keys(slots[index].program).length||slots[index].name!==splitName(0)){
    const remove=button('Delete split',actions,async()=>{
      if(switching)return;
      switching=true;
      const owner=state;
      try{
        const edits=programValues()!==baseline?' Unsaved edits will also be lost.':'';
        const last=slots.length===1?' You’ll start with a blank split.':'';
        if(!await askConfirm('Delete “'+slots[index].name+'”?'+edits+last+' Your logged workouts will be kept.'))return;
        if(owner!==state||stamp!==state.programAt){render();notify('Your splits changed. Please choose again.');return;}
        remove.dataset.action=remove.textContent;
        await saveForm(remove,owner,withoutSplit(slots,index),'Split deleted. Workout history kept.');
      }finally{switching=false;}
    },'danger');
  }
}

// Linking a sheet: drive.file only grants access to files the person picks or this app creates.
const PICKER_KEY='AIzaSyCQHcnx6WNcm1aVuoT4JfeWesG5-H7woBs', PROJECT_NUMBER='262356182825';
let pickerLoading;
function loadPicker(){
  return pickerLoading||=new Promise((resolve,reject)=>{
    const script=document.createElement('script');script.src='https://apis.google.com/js/api.js';
    script.onload=()=>gapi.load('picker',resolve);
    script.onerror=()=>{pickerLoading=null;reject(new Error('Could not load Google Drive.'));};
    document.head.append(script);
  });
}
const signedIn=async()=>googleConnected() || await connectGoogle(false);
function useSheet(id,name){
  if(state.settings.sheetId!==id){state.cloud=null;delete state.settings.sheetMapping;state.sheetHistory={};sheetHistoryLoaded=false;}
  state.settings={...state.settings,sheetId:id,sheetName:name,clientId:state.settings.clientId||DEFAULT_CLIENT_ID};
  persist();render();
}
async function chooseSheet(){
  if(!await signedIn())return;
  try{
    await loadPicker();
    new google.picker.PickerBuilder()
      .setOAuthToken(accessToken).setDeveloperKey(PICKER_KEY).setAppId(PROJECT_NUMBER)
      .addView(new google.picker.DocsView(google.picker.ViewId.SPREADSHEETS))
      .setCallback(async data=>{
        if(data.action!==google.picker.Action.PICKED)return;
        const file=data.docs[0];useSheet(file.id,file.name);
        notify('Linked '+file.name+'. Choose Match my sheet layout to use your existing tabs.');
      }).build().setVisible(true);
  }catch(e){notify(e.message||'Could not open Google Drive.');}
}
async function createSheet(){
  if(state.settings.sheetId && !await askConfirm('Create a new empty sheet and link it instead of “'+(state.settings.sheetName||'your current sheet')+'”?'))return;
  if(!await signedIn())return;
  notify('Creating your sheet…');
  try{
    const response=await fetch('https://sheets.googleapis.com/v4/spreadsheets',{method:'POST',headers:{Authorization:'Bearer '+accessToken,'Content-Type':'application/json'},body:JSON.stringify({properties:{title:'Lifting Tracker'}})});
    const made=await response.json();
    if(!response.ok)throw new Error(made.error?.message||'Google Sheets request failed.');
    useSheet(made.spreadsheetId,'Lifting Tracker');
    await buildTemplate();
    notify('Created “Lifting Tracker” in your Google Drive.');
  }catch(e){notify('Could not finish setting up the sheet. '+e.message);}
}
const mappingFields = {
  lift:['date','weight','reps','sets','e1rm','volume','top','paused','notes'],
  accessory:['date','exercise','weight','reps','sets','notes'],
  nutrition:['date','weight','calories','protein','carbs','fat']
};
const mappingLabels = {
  date:'Date',weight:'Weight',reps:'Reps',sets:'Sets',e1rm:'e1RM',volume:'Volume',
  top:'Top Set',paused:'Paused',notes:'Notes',exercise:'Exercise',calories:'Calories',
  protein:'Protein',carbs:'Carbs',fat:'Fat'
};
const mappingGroups = ['Bench','Front Squat','Back Squat','Deadlift',RDL,'Accessories','Nutrition'];
const fieldsFor = group => mappingFields[group==='Nutrition'?'nutrition':group==='Accessories'?'accessory':'lift'].filter(f=>(f!=='paused'||group==='Bench')&&(f!=='top'||group!==RDL));
const requiredFor = group => group==='Nutrition'?['date']:group==='Accessories'?['date','weight','reps','exercise']:['date','weight','reps'];
function columnName(index) {
  let result='';
  for(let n=index+1;n>0;n=Math.floor((n-1)/26))result=String.fromCharCode(65+(n-1)%26)+result;
  return result;
}
function columnIndex(name) {
  if(!/^[A-Z]+$/.test(name||''))return -1;
  return [...name].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)-1;
}
function guessColumn(headers,field) {
  const aliases={date:['date','sessiondate'],weight:['weight','weightlb','pounds','morningweight'],
    reps:['reps','repetitions'],sets:['sets','setcount'],e1rm:['e1rm','estimated1rm'],
    volume:['volume'],top:['topset','top'],paused:['paused'],notes:['notes','note'],
    exercise:['exercise','movement'],calories:['calories','kcal'],protein:['protein'],carbs:['carbs','carbohydrates'],fat:['fat']};
  const index=headers.findIndex(h=>aliases[field].includes(String(h||'').toLowerCase().replace(/[^a-z0-9]/g,'')));
  return index<0?'':columnName(index);
}
async function openSheetMapping(parent) {
  if(!state.settings.sheetId){notify('Link your spreadsheet first.');return;}
  if(!await ensureGoogle())return;
  const panel=el('div',null,parent,'section-gap');
  const load=button('Load sheet tabs',panel,()=>loadMappingHeaders(),'primary section-gap');
  const rowInput=field(panel,'Header row number','number',state.settings.sheetMapping?.headerRow||1);
  rowInput.min='1';rowInput.max='100';rowInput.step='1';
  const content=el('div',null,panel);
  async function loadMappingHeaders() {
    if(!await ensureGoogle())return;
    const headerRow=Number(rowInput.value);
    if(!Number.isInteger(headerRow)||headerRow<1||headerRow>100){notify('Choose a header row from 1 to 100.');return;}
    load.disabled=true;content.replaceChildren();notify('Reading spreadsheet headers…');
    try {
      const meta=await sheetsAPI('?fields=sheets.properties');
      const tabs=meta.sheets.map(s=>s.properties).filter(s=>s.title!=='App Sync');
      if(!tabs.length)throw new Error('No spreadsheet tabs found.');
      const headers=new Map();
      for(const tab of tabs) {
        const last=columnName(Math.max(1,Math.min(tab.gridProperties?.columnCount||26,200))-1);
        const rows=await readRange(tab.title,'A'+headerRow+':'+last+headerRow);
        headers.set(tab.title,rows[0]||[]);
      }
      const draft={headerRow,groups:{}};
      el('p','Match each tracker category to a tab and its header columns. Unmapped optional fields are skipped.',content,'muted');
      for(const group of mappingGroups) {
        const section=card(content,group);
        const tabLabel=el('label','Spreadsheet tab',section);
        const tabSelect=el('select',null,tabLabel);
        const option=(select,label,value)=>{const o=el('option',label,select);o.value=value;};
        option(tabSelect,'Choose a tab','');
        for(const tab of tabs)option(tabSelect,tab.title,tab.title);
        const saved=state.settings.sheetMapping?.groups?.[group];
        tabSelect.value=saved&&headers.has(saved.tab)?saved.tab:headers.has(group)?group:'';
        const columns=el('div',null,section);
        function showColumns() {
          columns.replaceChildren();
          const tab=tabSelect.value, mapping={};
          draft.groups[group]={tab,columns:mapping};
          if(!tab)return;
          const head=headers.get(tab)||[];
          for(const f of fieldsFor(group)) {
            const label=el('label',mappingLabels[f]+(requiredFor(group).includes(f)?' *':''),columns);
            const select=el('select',null,label);
            option(select,'Skip field','');
            head.forEach((h,i)=>option(select,columnName(i)+' — '+(String(h||'').trim()||'(blank header)'),columnName(i)));
            const previous=saved?.tab===tab?saved.columns?.[f]:null;
            select.value=previous===''?'':previous&&columnIndex(previous)<head.length?previous:guessColumn(head,f);
            mapping[f]=select.value;
            select.onchange=()=>{mapping[f]=select.value;};
          }
        }
        tabSelect.onchange=showColumns;showColumns();
      }
      const mappingKey=m=>JSON.stringify([+m?.headerRow,mappingGroups.map(group=>{
        const entry=m?.groups?.[group];
        return entry?.tab?[entry.tab,...fieldsFor(group).map(f=>entry.columns?.[f]||'')]:null;
      })]);
      const updateMap=()=>{
        const ready=+rowInput.value===headerRow;
        savedButton(saveMapBtn,ready&&mappingKey(draft)===mappingKey(state.settings.sheetMapping),ready);
      };
      const saveMapBtn=button('Save sheet mapping',content,async()=>{
        saveMapBtn.disabled=true;
        try{
        for(const group of mappingGroups) {
          const entry=draft.groups[group];
          if(!entry.tab)continue;
          if(requiredFor(group).some(f=>!entry.columns[f])){notify(group+' needs all required columns.');return;}
          const selected=Object.values(entry.columns).filter(Boolean);
          if(new Set(selected).size!==selected.length){notify(group+' maps multiple fields to one column.');return;}
        }
        if(!Object.values(draft.groups).some(g=>g.tab)){notify('Choose at least one tab.');return;}
        await saveForm(saveMapBtn,state.settings,{sheetMapping:structuredClone(draft)},'Sheet mapping saved on this device.');
        }finally{updateMap();}
      },'primary section-gap');
      content.onchange=updateMap;rowInput.oninput=updateMap;updateMap();
    }catch(e){notify('Could not load sheet headers. '+e.message);}
    finally{load.disabled=false;}
  }
  await loadMappingHeaders();
}
// Builds a blank copy of the Strength Tracker layout in a newly created spreadsheet.
// Ignore empty formula cells when deciding whether a touch-and-go estimate exists.
async function templateRequests(id){
  const response=await fetch('/api/tracker'+(id===undefined?'':'?id='+id),{cache:'no-store'});
  if(!response.ok)throw Error('Unable to load the tracker template. Try again.');
  return response.json();
}
async function buildTemplate(){
  const {requests,style}=await templateRequests();
  const meta=await sheetsAPI('?fields=sheets.properties');
  const index=requests.findIndex(r=>!r.addSheet);
  if(index<1||!Array.isArray(style))throw Error('Invalid tracker template.');
  requests.splice(index,0,...meta.sheets.map(s=>({deleteSheet:{sheetId:s.properties.sheetId}})));
  await sheetsAPI(':batchUpdate','POST',{requests});
  await sheetsAPI(':batchUpdate','POST',{requests:style}).catch(e=>console.warn(e));
}

// Merge cloud data into this device; the newer edit of each set or day wins.
window.workspace={
  // Returns true when the page is reloading into another account's copy.
  async switchAccount(uid){
    const next=uid?'state:'+uid:'state';
    if(next===storeKey)return false;
    try{localStorage.setItem('lifting-store',next);}catch{return false;}
    await writeChain.catch(()=>{});
    if(uid&&storeKey==='state'){
      const run=(mode,action)=>new Promise((resolve,reject)=>{const tx=db.transaction('workspace',mode),r=action(tx.objectStore('workspace'));tx.oncomplete=()=>resolve(r?.result);tx.onerror=()=>reject(tx.error);});
      const mine=await run('readonly',s=>s.get(next));
      const used=Object.values(state.sessions).some(s=>Object.values(s.sets).some(x=>x.done))||Object.keys(state.body).length||state.program||state.photos.length||state.settings.sheetId;
      if(!mine&&used&&await askConfirm('Move the log saved in this browser into this account? Only move it if it is yours.','Move my log','Keep separate'))
        await run('readwrite',s=>{s.put(structuredClone(state),next);s.put(emptyState(),'state');});
    }
    clearScan();location.reload();
    return true;
  },
  export:()=>({preferences:state.preferences||{},photos:state.photos.filter(p=>p.driveId).map(({id,driveId,pose,date,name})=>({id,driveId,pose,date,name})),sessions:Object.fromEntries(Object.entries(state.sessions).map(([k,s])=>[k,{...s,sets:Object.fromEntries(Object.entries(s.sets).filter(([,x])=>x.done||x.at||x.once))}])),sheet:state.settings.sheetId?{sheetId:state.settings.sheetId,sheetName:state.settings.sheetName,sheetMapping:state.settings.sheetMapping}:null,body:state.body,sheetLifts:state.sheetLifts||null,nutritionPlan:state.nutritionPlan||null,recipeRatings:state.recipeRatings||null,program:state.program||null,programSlots:state.programSlots||null,activeSplit:state.activeSplit||0,splitGuide:state.splitGuide||null,programAt:state.programAt||0}),
  merge(remote){
    let changed=false;
    const take=(to,key,v)=>{if(v && (!to[key] || (v.at||0)>(to[key].at||0))){to[key]=v;changed=true;}};
    for(const [id,v] of Object.entries(remote.preferences||{}))take(state.preferences||={},id,v);
    for(const [id,s] of Object.entries(remote.sessions||{})){
      const mine=state.sessions[id]||={date:s.date,day:s.day,variants:s.variants||{},sets:{}};
      const newerChoice=(s.variants?.at||0)>(mine.variants.at||0);
      for(const [k,v] of Object.entries(s.variants||{}))if((k==='bench'||k==='squat'||k.startsWith('pull:'))&&mine.variants[k]!==v&&(newerChoice||mine.variants[k]===undefined)){mine.variants[k]=v;changed=true;}
      if(newerChoice)mine.variants.at=s.variants.at;
      if(s.variants?.layout)take(mine.variants,'layout',s.variants.layout);
      if(s.variants?.once){
        const items=(mine.variants ||= {}).once ||= {};
        for(const [id,item] of Object.entries(s.variants.once))take(items,id,item);
      }
      for(const [k,x] of Object.entries(s.sets||{}))take(mine.sets,k,x);
    }
    for(const [d,v] of Object.entries(remote.body||{}))take(state.body,d,v);
    for(const [id,v] of Object.entries(remote.recipeRatings||{}))take(state.recipeRatings||={},id,v);
    for(const p of remote.photos||[])if(p.driveId&&!state.photos.some(x=>x.driveId===p.driveId)){state.photos.push({id:p.driveId,driveId:p.driveId,pose:p.pose,date:p.date,name:p.name});changed=true;}
    if(remote.sheet&&!state.settings.sheetId){Object.assign(state.settings,remote.sheet);changed=true;}
    if(remote.preferences?.rest)restSeconds=pref('rest',240);
    if((remote.sheetLifts?.at||0)>(state.sheetLifts?.at||0)){state.sheetLifts=remote.sheetLifts;changed=true;}
    if((remote.nutritionPlan?.at||0)>(state.nutritionPlan?.at||0)){state.nutritionPlan=remote.nutritionPlan;planDraft=null;changed=true;}
    if((remote.programAt||0)>(state.programAt||0)){state.program=remote.program;state.programSlots=remote.programSlots||null;state.activeSplit=remote.activeSplit||0;state.splitGuide=remote.splitGuide||null;state.programAt=remote.programAt;changed=true;}
    if(changed){captureCloudChanges();persistRaw(true);render();}
  }
};
async function start(){
  try{
    db=await openDB();
    const base=emptyState(), saved=(await readDB())||{};
    state={...base,...saved,settings:{...base.settings,...(saved.settings||{})}};
    applyProgram();
    const todayCode=WEEK[(new Date().getDay()+6)%7];if(P[todayCode])day=todayCode;
    initExtras();restoreScan();if(!scan)chooseLanding();
    const billing=new URLSearchParams(location.search).get('billing');
    if(billing){
      window.history.replaceState(null,'',location.pathname);
      page='Body';nutritionView='Diary';
    }
    render();
    if(scan)$('meal-scan-heading')?.scrollIntoView({block:'center'});
    if(billing==='success')notify('Checkout complete. Your scan allowance shows under Add food.');
    if(billing==='cancel')notify('Checkout canceled. You were not charged.');
    loadGoogle().catch(()=>{});
    window.workspaceReady=true;
    window.dispatchEvent(new Event('workspace-ready'));
  }catch(e){notify('Could not open storage on this device. '+(e?.message||''));}
}
// A page left open or resumed on a later day moves to that day's workout.
let openedOn=localDate();
function rollOver(){
  const today=localDate();
  if(!state||today===openedOn||document.visibilityState!=='visible')return;
  if(!datePicked||page==='Home'){datePicked=false;date=today;const code=WEEK[(new Date().getDay()+6)%7];if(P[code])day=code;render();}

  openedOn=today;
}
document.addEventListener('visibilitychange',rollOver);
window.addEventListener('pageshow',rollOver);
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('install').hidden=false;});
const installBtn=$('install');
if(installBtn)installBtn.onclick=async()=>{await installPrompt?.prompt();installBtn.hidden=true;};
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
start();
