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
const field = (parent, label, type, value) => {
  const l = el('label', label, parent);
  const input = el('input', null, l);
  input.type = type; input.value = value ?? ''; return input;
};
const localDate = (d = new Date()) => [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
const uid = () => crypto.randomUUID ? crypto.randomUUID() : Date.now()+'-'+Math.random().toString(36).slice(2);
const days = Object.keys(P);
const dayNames = {Mon:'Monday',Tue:'Tuesday',Wed:'Wednesday',Thu:'Thursday',Fri:'Friday',Sat:'Saturday',Sun:'Sunday'};
const pages = ['Train','Body','Progress','History','Settings'];
const icons = {Train:'▦',Body:'◉',Progress:'↗',History:'◷',Settings:'⚙'};
let page = 'Train', date = localDate(), day = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][new Date().getDay()];
let db, state, writeChain = Promise.resolve(), timerEnd = 0, restSeconds = 240, installPrompt;
let accessToken = '', tokenExpires = 0, googleLoading;
let cloudBaseline = new Map(), cloudTimer, cloudBusy = false, cloudAgain = false, cloudMessage = '';
const emptyState = () => ({version:1,sessions:{},body:{},photos:[],seedHistory:[],planWeights:{},settings:{sheetId:'',clientId:DEFAULT_CLIENT_ID}});
function notify(text) { $('notice').textContent = text || ''; }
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
    const r = db.transaction('workspace').objectStore('workspace').get('state');
    r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
  });
}
function persist() {
  captureCloudChanges();
  window.onWorkspaceChange?.();
  return persistRaw(true);
}
function persistRaw(schedule = false) {
  const snapshot = structuredClone(state);
  const operation = writeChain.catch(()=>{}).then(() => new Promise((resolve,reject) => {
    const tx = db.transaction('workspace','readwrite');
    tx.objectStore('workspace').put(snapshot,'state');
    tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Storage transaction aborted.'));
  }));
  writeChain = operation;
  operation.catch(() => notify('Could not save on this device. Export a backup before closing the app.'));
  if(schedule && state.cloud?.enabled) scheduleCloud();
  return operation;
}
function session() {
  const key = date+'_'+day;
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
    const b = button('', $('navigation'), () => {page=name;notify('');render();window.scrollTo(0,0);});
    el('span',icons[name],b,'nav-icon').setAttribute('aria-hidden','true');
    el('span',name,b);
    if (page===name) b.setAttribute('aria-current','page');
  }
  $('crumb').textContent=page;
  updateCloudStatus();
}
function updateCloudStatus() {
  const side=$('workspace-status');
  if(side)side.textContent=state?.cloud?.enabled?'Cloud sync enabled':'Saved on this device';
  const label=$('cloud-status');
  if(label)label.textContent=state.cloud?.enabled?'Cloud sync enabled. '+(cloudMessage||'Connect Google Sheets to resume syncing.'):'Cloud sync is off.';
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
  applyProgram();
  nav(); $('view').replaceChildren();
  ({Train:train,Body:body,Progress:progress,History:historyPage,Settings:settings}[page])();
}
function variantName(ex,s) {
  if(ex.n===flat) return s.variants.bench==='paused' ? pb : flat;
  if(ex.n===fs||/^back squat$/i.test(ex.n)) {
    const variant=s.variants.squat||(ex.n===fs?'front':'back');
    return variant==='back'?'Back squat':fs;
  }
  return ex.n;
}
function liftGroup(name) {
  if(name===flat || name===pb) return 'Bench';
  if(name==='Back squat' || name===fs || name==='Deadlift') return name;
  return name;
}
function allRecords() {
  const records=(state.seedHistory||HIST).map(([name,date,w,r,count],i)=>({id:'import-'+i,n:name,date,w,r,count,imported:true}));
  for(const s of Object.values(state.sessions)) for(const x of Object.values(s.sets)) {
    if(x.done) records.push({...x,date:s.date,day:s.day,count:1});
  }
  return records;
}
const hasTop = name => ['Bench',fs,'Back squat','Deadlift'].includes(liftGroup(name));
function previous(name) {
  const group=liftGroup(name);
  return allRecords().filter(x=>liftGroup(x.n)===group && (group!=='Bench' || (x.paused===true)===(name===pb)))
    .sort((a,b)=>b.date.localeCompare(a.date))[0];
}
function train() {
  hero('WORKOUT LOG','Training','Log your sets, take a rest, and review your session.');
  const switcher=el('nav',null,$('view'),'days');switcher.setAttribute('aria-label','Training days');
  for(const d of WEEK) {
    if(!P[d]?.[1]?.length)continue;
    const label=P[d][0];
    const b=button(dayNames[d]+' · '+label,switcher,()=>{
      const selected=new Date(date+'T12:00:00');
      selected.setDate(selected.getDate()+WEEK.indexOf(d)-(selected.getDay()+6)%7);
      date=localDate(selected);day=d;notify('');render();
    });
    b.setAttribute('aria-pressed',String(day===d)); b.title=dayNames[d]+' · '+label;
  }
  const dateLine=el('div',null,$('view'),'heading-row');
  const df=field(dateLine,'Session date','date',date);
  df.onchange=()=>{if(df.value){date=df.value;day=WEEK[(new Date(date+'T12:00:00').getDay()+6)%7];render();}};
  el('p',P[day]?P[day][0]+' day':'Rest day',dateLine,'muted');
  if(!P[day]){
    const rest=card($('view'),dayNames[day]+' · Rest');
    el('p','This is a rest day in your saved workout program.',rest,'muted');
    return;
  }
  const layout=el('div',null,$('view'),'workspace section-gap');
  const stack=el('div',null,layout,'stack');
  const support=el('aside',null,layout,'stack support');
  const s=session(), plan=P[day][1];
  plan.forEach((ex,index)=>{
    const name=variantName(ex,s), c=card(stack,null);
    const hd=el('div',null,c,'card-head');
    const marker=el('span',String(index+1),hd,'num');
    const title=el('div',null,hd);el('h2',name,title);
    const ranges=[...new Set(ex.s.map(t=>t.r))];
    el('p',ex.s.length+' sets · '+ranges.join(' then ')+' reps',title);
    if(ex.n===fl) el('p','Kelso shrugs are your finisher on each set.',c,'muted');
    if(ex.n===flat || ex.n===fs || /^back squat$/i.test(ex.n)) {
      const choices=ex.n===flat ? [['touch','Touch and go'],['paused','Competition paused']] : [['front','Front squat'],['back','Back squat']];
      const chips=el('div',null,c,'chips');
      for(const [value,label] of choices) {
        const current=ex.n===flat?(s.variants.bench||'touch'):(s.variants.squat||(ex.n===fs?'front':'back'));
        button(label,chips,()=>{
          if(ex.n===flat)s.variants.bench=value;else s.variants.squat=value;
          persist();render();
        },current===value?'selected':'');
      }
    }
    const rows=el('div',null,c,'sets section-gap');
    const keys=[];
    ex.s.forEach((target,i)=>{
      const key=name+'|'+i;keys.push(key);
      const last=Object.values(state.sessions).filter(p=>p.day===day && p.date<date && p.sets[key]?.done).sort((a,b)=>b.date.localeCompare(a.date))[0]?.sets[key];
      const x=s.sets[key] ||= {id:uid(),n:name,w:last?.w ?? state.planWeights?.[day]?.[index]?.[i] ?? '',r:'',done:false,top:false,paused:name===pb,synced:false};
      const row=el('div',null,rows,'set-row');
      el('span','Set '+(i+1),row,'set-label');
      const w=field(row,'Pounds','number',x.w);w.min='0';w.step='0.5';w.inputMode='decimal';
      const r=field(row,'Reps','number',x.r);r.min='0';r.step='1';r.placeholder=target.r;r.inputMode='numeric';
      w.disabled=r.disabled=!!x.synced;
      const check=button('✓',row,()=>{
        if(!x.done && (r.value==='' || !Number.isInteger(+r.value) || +r.value<0 || w.value==='' || +w.value<0)) {
          notify('Enter a valid weight and rep count first.');r.focus();return;
        }
        x.w=+w.value;x.r=+r.value;x.done=!x.done;x.at=Date.now();
        persist(); if(x.done){timerEnd=Date.now()+restSeconds*1000;notify('Set logged on this device.');}
        render();
      },'check');
      check.setAttribute('aria-label','Set '+(i+1)+' done');check.setAttribute('aria-pressed',String(x.done));check.disabled=!!x.synced;
      const update=()=>{x.w=w.value===''?'':+w.value;x.r=r.value===''?'':+r.value;x.at=Date.now();persist();};
      w.onchange=r.onchange=update;
      const extras=el('div',null,rows,'set-extra');
      if(hasTop(name)){
        const tl=el('label',null,extras);const tc=el('input',null,tl);tc.type='checkbox';tc.checked=!!x.top;tc.disabled=!!x.synced;
        el('span','Top set',tl);tc.onchange=()=>{x.top=tc.checked;x.at=Date.now();persist();};
      }
      if(x.synced)el('span','In your sheet',extras,'muted');
    });
    const updateMark=()=>{const done=keys.every(k=>s.sets[k]?.done);marker.textContent=done?'✓':String(index+1);marker.className='num'+(done?' done':'');};
    updateMark();
    const last=previous(name);if(last)el('p','Last logged: '+last.w+' lb × '+last.r+' · '+last.date,c,'meta');
  });
  const overview=card(support,'Session overview','session-panel');
  const done=plan.reduce((n,ex)=>n+ex.s.filter((_,i)=>s.sets[variantName(ex,s)+'|'+i]?.done).length,0),total=plan.reduce((n,e)=>n+e.s.length,0);
  el('div',done+' / '+total,overview,'stat');
  el('p','Sets logged',overview,'muted');
  const bar=el('div',null,overview,'progress-track');el('i',null,bar).style.width=(done/total*100)+'%';
  const sync=card(support,'Google Sheets','session-panel');
  el('p','Send completed sets when you are ready.',sync,'muted');
  button('Add sets to sheet',sync,()=>syncSets(), 'primary wide section-gap');
  const timer=card(support,'Rest timer','timer-panel');
  el('div','0:00',timer,'timer').id='timer-display';
  const actions=el('div',null,timer,'timer-actions');
  for(const seconds of [90,120,240]) button(clock(seconds),actions,()=>{
    restSeconds=seconds;timerEnd=Date.now()+seconds*1000;updateTimer();
  });
  button('+30s',actions,()=>{timerEnd=Math.max(Date.now(),timerEnd)+30000;updateTimer();});
  button('Stop',actions,()=>{timerEnd=0;updateTimer();});
  const plate=card(support,'Plate calculator','plate-panel');
  const input=field(plate,'Total on a 45 lb bar','number','');input.min='45';input.step='0.5';
  const display=el('div',null,plate,'plate');
  const result=el('p','Enter a total to see plates per side.',plate,'muted');
  input.oninput=()=>{
    display.replaceChildren();let remaining=(+input.value-45)/2;
    if(input.value===''||remaining<0){result.textContent='Enter at least 45 lb.';return;}
    for(const weight of [45,35,25,10,5,2.5]) while(remaining>=weight){el('span',weight,display);remaining-=weight;}
    result.textContent=remaining?'Unmatched per side: '+remaining+' lb':'Plates per side';
  };
  updateTimer();
}
function clock(seconds) {seconds=Math.max(0,Math.ceil(seconds));return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');}
function updateTimer() {
  const d=$('timer-display');if(!d)return;
  const left=timerEnd?Math.max(0,Math.ceil((timerEnd-Date.now())/1000)):0;
  d.textContent=timerEnd && !left?'Rest complete':clock(left);
}
setInterval(updateTimer,250);
function body() {
  hero('DAILY LOG','Body','Keep optional daily notes and measurements on this device.');
  const c=card($('view'),'Daily entry');
  const d=field(c,'Date','date',date);d.onchange=()=>{if(d.value){date=d.value;render();}};
  const data=state.body[date]||{};
  const grid=el('div',null,c,'field-grid');
  const fields={};
  for(const [key,label] of [['weight','Weight (lb)'],['calories','Calories'],['protein','Protein (g)'],['carbs','Carbs (g)'],['fat','Fat (g)']]) {
    const input=field(grid,label,'number',data[key]??'');input.min='0';input.step='any';fields[key]=input;
  }
  button('Save daily entry',c,()=>{
    if(Object.values(fields).some(i=>i.value!=='' && (+i.value<0 || !Number.isFinite(+i.value)))){notify('Enter valid positive values.');return;}
    state.body[date]=Object.fromEntries(Object.entries(fields).filter(([,i])=>i.value!=='').map(([k,i])=>[k,+i.value]));
    state.body[date].at=Date.now();
    persist();notify('Daily entry saved on this device.');
  },'primary section-gap');
  button('Send entry to Nutrition sheet',c,()=>syncBody(),'section-gap');
  const p=card($('view'),'Progress photos','section-gap');
  el('p','Optional photos stay in this device’s browser storage and are included in your backup.',p,'muted');
  const pose=el('select',null,el('label','Photo view',p));
  for(const name of ['Front','Side','Back']){const o=el('option',name,pose);o.value=name;}
  const file=field(p,'Choose a photo','file','');file.accept='image/*';
  file.onchange=async()=>{
    if(!file.files[0])return;
    try {
      const bitmap=await createImageBitmap(file.files[0]), scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));
      const canvas=document.createElement('canvas');canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
      canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
      state.photos.push({id:uid(),date,pose:pose.value,src:canvas.toDataURL('image/jpeg',.82)});
      await persist();notify('Photo saved locally.');render();
    } catch {notify('Could not save the photo. Check available device storage.');}
  };
  const photos=el('div',null,p,'photo-grid');
  for(const photo of [...state.photos].sort((a,b)=>b.date.localeCompare(a.date))) {
    const box=el('div',null,photos),img=el('img',null,box);img.src=photo.src;img.alt=photo.pose+' photo from '+photo.date;
    el('p',photo.pose+' · '+photo.date,box,'muted');
    button('Remove photo',box,()=>{if(confirm('Remove this photo from this device?')){state.photos=state.photos.filter(x=>x.id!==photo.id);persist();render();}});
  }
}
function chart(parent,points) {
  if(points.length<2){el('p','Log at least two dates to see a chart.',parent,'muted');return;}
  const values=points.map(p=>p.value),lo=Math.min(...values),hi=Math.max(...values),w=600,h=120;
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 '+w+' '+h);svg.setAttribute('class','chart');svg.setAttribute('role','img');svg.setAttribute('aria-label','Trend over time');
  const line=document.createElementNS(svg.namespaceURI,'polyline');
  line.setAttribute('points',points.map((p,i)=>(8+i*(w-16)/(points.length-1))+','+(h-8-(p.value-lo)/(hi-lo||1)*(h-16))).join(' '));
  line.setAttribute('fill','none');line.setAttribute('stroke','#ffd66e');line.setAttribute('stroke-width','3');line.setAttribute('stroke-linejoin','round');svg.append(line);parent.append(svg);
  el('p',points[0].date+' – '+points.at(-1).date+' · '+lo+'–'+hi+' lb',parent,'muted');
}
function progress() {
  hero('LIFTING TRENDS','Progress','Estimated one-rep maximums from your logged sets.');
  const stack=el('div',null,$('view'),'stack');
  const records=allRecords();
  for(const lift of LIFTS) {
    const by={};
    for(const x of records.filter(x=>liftGroup(x.n)===lift)) {
      const v=estimate(x.w,x.r);if(v!==null)by[x.date]=Math.max(by[x.date]||0,v);
    }
    const points=Object.entries(by).sort(([a],[b])=>a.localeCompare(b)).map(([date,value])=>({date,value}));
    const c=card(stack,lift);el('div',points.length?Math.max(...points.map(p=>p.value))+' lb':'—',c,'stat');el('p','Best estimated max',c,'muted');chart(c,points);
  }
  const c=card(stack,'Log another lift');
  const sel=el('select',null,el('label','Lift',c));
  for(const n of ['Back squat',fs,'Bench','Deadlift']){const o=el('option',n,sel);o.value=n;}
  const g=el('div',null,c,'field-grid'),w=field(g,'Pounds','number',''),r=field(g,'Reps','number','');
  w.min='0';r.min='0';r.step='1';const d=field(c,'Date','date',date);
  button('Save lift',c,()=>{
    if(!d.value||w.value===''||r.value===''||+w.value<0||+r.value<0||!Number.isInteger(+r.value)){notify('Enter a date, weight and whole-number reps.');return;}
    const key=d.value+'_extra';const s=state.sessions[key]||={date:d.value,day:'extra',variants:{},sets:{}};
    const id=uid();s.sets[id]={id,n:sel.value,w:+w.value,r:+r.value,done:true,top:true,paused:false,synced:false,at:Date.now()};
    persist();notify('Lift saved on this device.');render();
  },'primary');
}
function historyPage() {
  hero('TRAINING RECORDS','History','Review imported history and sets logged on this device.');
  const c=card($('view'),'Logged sets'),wrap=el('div',null,c,'table-wrap'),table=el('table',null,wrap);
  const head=el('tr',null,el('thead',null,table));for(const h of ['Date','Exercise','Weight','Reps','Sets','Source'])el('th',h,head);
  const tb=el('tbody',null,table);
  for(const x of allRecords().sort((a,b)=>b.date.localeCompare(a.date))) {
    const tr=el('tr',null,tb);
    for(const v of [x.date,x.n,x.w+' lb',x.r,x.count,x.imported?'Claude import':x.synced?'Sheet':'Local'])el('td',v,tr);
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
  button('Connect Google Sheets',c,()=>connectGoogle(),'section-gap');
  loadGoogle().catch(()=>{});loadPicker().catch(()=>{});
  el('p',accessToken && Date.now()<tokenExpires?'Connected for this browser session.':'Not connected. No data is sent until you choose to sync.',c,'notice-inline');
  button('Match my sheet layout',c,()=>openSheetMapping(c),'section-gap');
  if(state.settings.sheetMapping) el('p','Custom column mapping is saved on this device.',c,'muted');
  const cloud=card(stack,'Cross-device cloud sync');
  el('p','Use an App Sync tab in your Google Sheet to share your log between devices. Anyone with access to the sheet can read the synced entries and photos.',cloud,'muted');
  el('p','',cloud,'notice-inline').id='cloud-status';
  updateCloudStatus();
  if(state.cloud?.enabled) {
    button('Sync now',cloud,()=>cloudSync(), 'primary section-gap');
    button('Pause cloud sync',cloud,()=>{state.cloud.enabled=false;persist();notify('Cloud sync paused on this device.');render();},'section-gap');
  } else button('Enable cloud sync',cloud,enableCloud,'primary section-gap');
  const backup=card(stack,'Backup and transfer');
  el('p','Export a backup to move your local log and photos between devices.',backup,'muted');
  const actions=el('div',null,backup,'settings-actions');
  button('Export backup',actions,()=>download('lifting-log-'+localDate()+'.json',JSON.stringify(state,null,2),'application/json'));
  const imp=field(backup,'Import backup','file','');imp.accept='.json,application/json';
  imp.onchange=async()=>{
    if(!imp.files[0])return;
    try {
      const data=JSON.parse(await imp.files[0].text());
      if(data.version!==1||!data.sessions||!data.body||!Array.isArray(data.photos)||!data.settings)throw new Error();
      if(!confirm('Replace this device’s current local log with the backup?'))return;
      state=data;state.settings.clientId=state.settings.clientId||DEFAULT_CLIENT_ID;accessToken='';await persist();notify('Backup imported.');render();
    }catch{notify('That backup could not be imported.');}
  };
  const csv=card(stack,'Spreadsheet export');
  button('Download workout CSV',csv,()=>{
    const rows=[['Date','Exercise','Weight (lb)','Reps','Sets','Top set','Paused']];
    for(const x of allRecords())rows.push([x.date,x.n,x.w,x.r,x.count,hasTop(x.n)&&!!x.top,!!x.paused]);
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
async function connectGoogle() {
  const clientId=DEFAULT_CLIENT_ID;
  if(!clientId){notify('Google Sheets connection is not configured.');return false;}
  try {
    await loadGoogle();
    return await new Promise(resolve=>{
      const client=google.accounts.oauth2.initTokenClient({
        client_id:clientId,scope:'https://www.googleapis.com/auth/drive.file',
        callback:response=>{
          if(response.error||!response.access_token){notify('Google connection was not completed.');resolve(false);return;}
          accessToken=response.access_token;tokenExpires=Date.now()+Number(response.expires_in||3600)*1000-60000;
          notify('Google Sheets connected.');render();resolve(true);
          if(state.cloud?.enabled)cloudSync();
        },
        error_callback:()=>{notify('Google connection was closed or could not open.');resolve(false);}
      });
      client.requestAccessToken();
    });
  }catch(e){notify(e.message||'Could not connect to Google Sheets.');return false;}
}
async function ensureGoogle() {
  if(accessToken && Date.now()<tokenExpires)return true;
  notify('Connect Google Sheets in Settings before syncing.');return false;
}
async function sheetsAPI(path,method='GET',data) {
  const url='https://sheets.googleapis.com/v4/spreadsheets/'+encodeURIComponent(state.settings.sheetId)+path;
  const response=await fetch(url,{method,headers:{Authorization:'Bearer '+accessToken,'Content-Type':'application/json'},...(data?{body:JSON.stringify(data)}:{})});
  const result=await response.json();
  if(!response.ok)throw new Error(result.error?.message||'Google Sheets request failed.');
  return result;
}
const rangeName = (sheet,range) => "'"+sheet.replace(/'/g,"''")+"'!"+range;
const readRange = async (sheet,range) => {
  const q=encodeURIComponent(rangeName(sheet,range));
  return (await sheetsAPI('/values/'+q+'?valueRenderOption=UNFORMATTED_VALUE')).values||[];
};
const ACCESSORY_HEADER=['Date','Exercise','Weight','Reps','Sets','Notes'];
const boldHeader=sheetId=>({repeatCell:{range:{sheetId,startRowIndex:0,endRowIndex:1},cell:{userEnteredFormat:{textFormat:{bold:true}}},fields:'userEnteredFormat.textFormat.bold'}});
// Combine matching sets within the same workout date and exercise.
function groupedSheetSets(pending,groupFor) {
  const grouped=new Map();
  for(const {x,date} of pending) {
    const group=groupFor(x),weight=Number(x.w),reps=Number(x.r);
    const key=JSON.stringify([date,group,x.n,weight,reps]);
    let entry=grouped.get(key);
    if(!entry) {
      entry={group,values:{date,exercise:x.n,weight,reps,sets:0,e1rm:estimate(weight,reps),volume:0,
        top:group==='Accessories'?undefined:false,paused:group==='Bench'?false:undefined,notes:''}};
      grouped.set(key,entry);
    }
    const v=entry.values;
    v.sets++;v.volume=weight*reps*v.sets;
    if(group!=='Accessories')v.top=v.top||!!x.top;
    if(group==='Bench')v.paused=v.paused||!!x.paused;
    const note=String(x.notes||'').trim();
    if(note&&!v.notes.split('\n').includes(note))v.notes+=(v.notes?'\n':'')+note;
  }
  return [...grouped.values()];
}
async function syncSets() {
  if(!await ensureGoogle())return;
  const pending=[];
  for(const s of Object.values(state.sessions))for(const x of Object.values(s.sets))
    if(x.done&&!x.synced)pending.push({x,date:s.date});
  if(!pending.length){notify('There are no unsent sets.');return;}
  if(!confirm('Add '+pending.length+' completed sets to your connected spreadsheet?'))return;
  const groupFor=x=>{
    const group=liftGroup(x.n);
    return group==='Bench'?'Bench':group===fs?'Front Squat':group==='Back squat'?'Back Squat':group==='Deadlift'?'Deadlift':'Accessories';
  };
  notify('Checking the sheet layout…');
  try {
    const {catalog,mapping}=await resolveLayout([...new Set(pending.map(({x})=>groupFor(x)))]);
    const entries=groupedSheetSets(pending,groupFor).sort((a,b)=>b.values.date.localeCompare(a.values.date));
    await insertMappedRows(catalog,mapping,entries);
    for(const {x} of pending){x.synced=true;x.at=Date.now();}
    await persist();render();notify('Added '+pending.length+' sets. Existing rows were preserved.');
  }catch(e){notify('Sync could not be confirmed. Check your sheet before retrying. '+e.message);}
}
async function syncBody() {
  if(!await ensureGoogle())return;
  const entry=state.body[date];
  if(!entry||!['weight','calories','protein','carbs','fat'].some(k=>entry[k]!==undefined)){
    notify('Save a daily entry first.');return;
  }
  if(!confirm('Add this daily entry as a new row in your mapped Nutrition tab?'))return;
  try {
    const {catalog,mapping}=await resolveLayout(['Nutrition']);
    const values={date};
    for(const key of ['weight','calories','protein','carbs','fat'])if(entry[key]!==undefined)values[key]=entry[key];
    await insertMappedRows(catalog,mapping,[{group:'Nutrition',values}]);
    notify('Daily entry added as a new row.');
  }catch(e){notify('Could not confirm the daily sync. Check your sheet. '+e.message);}
}

function cloudEntities() {
  const map=new Map(),key=(...parts)=>JSON.stringify(parts);
  if(state.seedHistory?.length)map.set(key('history'),state.seedHistory);
  if(Object.keys(state.planWeights||{}).length)map.set(key('weights'),state.planWeights);
  for(const [sid,s] of Object.entries(state.sessions)) {
    if(Object.keys(s.variants||{}).length)map.set(key('variants',sid),{date:s.date,day:s.day,variants:s.variants});
    for(const [sk,x] of Object.entries(s.sets||{})) {
      if(x.done || x.r!=='' || x.top || x.synced)map.set(key('set',sid,sk),{date:s.date,day:s.day,set:x});
    }
  }
  for(const [day,value] of Object.entries(state.body))map.set(key('body',day),value);
  for(const photo of state.photos)map.set(key('photo',photo.id),photo);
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
  if(kind==='photo'){
    state.photos=state.photos.filter(p=>p.id!==a);
    if(!event.deleted)state.photos.push(v);return;
  }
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
  if(!confirm('Enable cloud sync to your connected Google Sheet? Workout history, daily entries and photos will be readable by anyone who can access that sheet. Existing cloud entries win on conflicts.'))return;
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
  if(!accessToken || Date.now()>=tokenExpires){cloudMessage='Connect Google Sheets to resume syncing.';updateCloudStatus();return;}
  cloudBusy=true;
  try {
    await ensureCloudTab();
    await lockSyncTab().catch(e=>console.warn(e));
    const remote=await readCloudEvents();
    const latestByKey=new Map();
    for(const e of remote.values())if(newer(e,latestByKey.get(e.key)))latestByKey.set(e.key,e);
    for(const [key,e] of latestByKey) {
      const local=state.cloud.versions[key];
      if(!local || newer(e,local)){applyCloudEvent(e);state.cloud.versions[key]={id:e.id,stamp:e.stamp};}
    }
    const toSend=[];
    for(const e of state.cloud.pending||[]) {
      const cur=latestByKey.get(e.key);
      if(!cur || newer(e,cur)){toSend.push(e);latestByKey.set(e.key,e);}
    }
    if(toSend.length){await appendCloudEvents(toSend);state.cloud.pending=[];}
    state.cloud.initialized=true;
    cloudBaseline=snapshotEntities(cloudEntities());
    cloudMessage='Synced at '+new Date().toLocaleTimeString();
    await persistRaw(false);
    render();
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
  const plan=state.program??DEFAULT_PROGRAM;
  for(const d of Object.keys(P))delete P[d];
  for(const d of WEEK)if(plan[d])P[d]=plan[d];
  days.length=0;days.push(...Object.keys(P));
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
function programEditor(stack){
  const c=card(stack,'Workout program');
  el('p','One exercise per line, such as “Flat bench: 1x2-4, 2x5-7”. Leave rest days empty.',c,'muted');
  const inputs=WEEK.map(d=>{
    const box=el('details',null,c,'section-gap');el('summary',d+(P[d]?' · '+P[d][0]:' · Rest'),box);
    const name=field(box,'Day name','text',P[d]?.[0]||'');
    const list=el('textarea',null,box);list.rows=8;list.value=P[d]?planText(P[d][1]):'';list.setAttribute('aria-label',d+' exercises');
    list.style.cssText='width:100%;box-sizing:border-box;font:inherit;padding:8px';
    return {d,name,list};
  });
  const save=plan=>{state.program=plan;state.programAt=Date.now();persist();render();notify('Program saved.');};
  button('Save program',c,()=>{
    try{
      const plan={};
      for(const {d,name,list} of inputs){const ex=parseDay(list.value,d);if(ex.length)plan[d]=[name.value.trim()||'Workout',ex];}
      if(!Object.keys(plan).length)throw new Error('Add at least one exercise first.');
      save(plan);
    }catch(e){notify(e.message);}
  },'primary section-gap');
  button('Restore the original split',c,()=>{if(confirm('Replace your program with the original split? Logged workouts stay.'))save(null);},'section-gap');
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
const signedIn=async()=>(accessToken && Date.now()<tokenExpires) || await connectGoogle();
function useSheet(id,name){
  if(state.settings.sheetId!==id)state.cloud=null;
  state.settings={sheetId:id,sheetName:name,clientId:DEFAULT_CLIENT_ID};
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
  if(state.settings.sheetId && !confirm('Create a new empty sheet and link it instead of “'+(state.settings.sheetName||'your current sheet')+'”?'))return;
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
// Discover each tab's own header row and columns. Never assume the template
// layout for an existing spreadsheet.
const mappingFields = {
  lift:['date','exercise','weight','reps','sets','e1rm','volume','top','paused','notes'],
  accessory:['date','exercise','weight','reps','sets','notes'],
  nutrition:['date','weight','calories','protein','carbs','fat']
};
const mappingLabels = {
  date:'Date',exercise:'Exercise',weight:'Weight',reps:'Reps',sets:'Sets',
  e1rm:'e1RM',volume:'Volume',top:'Top Set',paused:'Paused',notes:'Notes',
  calories:'Calories',protein:'Protein',carbs:'Carbs',fat:'Fat'
};
const mappingGroups=['Bench','Front Squat','Back Squat','Deadlift','Accessories','Nutrition'];
const fieldsFor=g=>mappingFields[g==='Nutrition'?'nutrition':g==='Accessories'?'accessory':'lift']
  .filter(f=>f!=='paused'||g==='Bench');
const requiredFor=g=>g==='Nutrition'?['date']:g==='Accessories'?['date','exercise','weight','reps']:['date','weight','reps'];
const normalizeHeader=v=>String(v??'').toLowerCase().replace(/[^a-z0-9]/g,'');
const headerAliases={
  date:['date','sessiondate','workoutdate','day'],
  exercise:['exercise','exercisename','movement','lift','liftname'],
  weight:['weight','weightlb','weightlbs','weightpounds','pounds','lbs','load','loadlb','morningweight','bodyweight','bw'],
  reps:['reps','repetitions','rep'],sets:['sets','setcount','numberofsets'],
  e1rm:['e1rm','estimated1rm','estimatedmax'],volume:['volume','totalvolume'],
  top:['topset','top','istopset'],paused:['paused','pause'],notes:['notes','note','comments'],
  calories:['calories','kcal'],protein:['protein','proteing'],carbs:['carbs','carbohydrates','carbsg'],fat:['fat','fatg']
};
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
  const matches=headers.map((h,i)=>headerAliases[field]?.includes(normalizeHeader(h))?i:-1).filter(i=>i>=0);
  return matches.length===1?columnName(matches[0]):'';
}
function detectHeader(rows,group,title='') {
  let best=null;
  for(let i=0;i<rows.length;i++) {
    const columns=Object.fromEntries(fieldsFor(group).map(f=>[f,guessColumn(rows[i],f)]));
    // The built-in lift template also has a trailing Date helper column.
    if(!columns.date && titleMatches(title,group) && normalizeHeader(rows[i][0])==='date')columns.date='A';
    if(requiredFor(group).some(f=>!columns[f]))continue;
    if(group==='Nutrition'&&!['weight','calories','protein','carbs','fat'].some(f=>columns[f]))continue;
    const score=Object.values(columns).filter(Boolean).length;
    if(!best||score>best.score)best={headerRow:i+1,columns,score};
  }
  return best;
}
function titleMatches(title,group) {
  const t=normalizeHeader(title).replace(/^(my|personal)/,'').replace(/(workout|training|strength)?(log|tracker|history)$/,'');
  const names={
    Bench:['bench','benchpress','flatbench','barbellbench'],
    'Front Squat':['frontsquat','frontsquats','fs'],
    'Back Squat':['backsquat','backsquats','squat','bs'],
    Deadlift:['deadlift','deadlifts','dl'],
    Accessories:['accessories','accessory','accessorywork','otherlifts'],
    Nutrition:['nutrition','nutritionlog','nutritiontracker','nutritionandweight','bodyweight','dailylog']
  };
  return (names[group]||[]).includes(t);
}
async function layoutCatalog() {
  const meta=await sheetsAPI('?fields=sheets.properties');
  const tabs=meta.sheets.map(s=>s.properties).filter(t=>t.title!=='App Sync'&&t.gridProperties);
  const catalog=[];
  for(const tab of tabs) {
    const width=Math.min(tab.gridProperties.columnCount,200);
    const height=Math.min(tab.gridProperties.rowCount,100);
    if(!width||!height)continue;
    const rows=await readRange(tab.title,'A1:'+columnName(width-1)+height);
    catalog.push({title:tab.title,sheetId:tab.sheetId,grid:tab.gridProperties,width,rows});
  }
  return catalog;
}
function suggestedMapping(catalog) {
  const groups={};
  for(const group of mappingGroups) {
    const candidates=catalog.map(t=>({tab:t.title,match:detectHeader(t.rows,group,t.title)})).filter(x=>x.match);
    const named=candidates.filter(c=>titleMatches(c.tab,group));
    const shared=candidates.filter(c=>c.match.columns.exercise && !titleMatches(c.tab,'Dashboard') &&
      /^(workout(log|s)?|training(log|s)?|lifting(log|tracker)?|exercise(log|s)?|log|workouts)$/i.test(normalizeHeader(c.tab)));
    const chosen=named.length===1?named[0]:named.length===0&&group!=='Nutrition'&&shared.length===1?shared[0]:null;
    if(chosen)groups[group]={tab:chosen.tab,headerRow:chosen.match.headerRow,columns:chosen.match.columns};
  }
  return {groups};
}
function validateMapping(mapping,catalog,needed=Object.keys(mapping.groups||{})) {
  const used=new Map();
  for(const group of needed) {
    const entry=mapping.groups?.[group],tab=catalog.find(t=>t.title===entry?.tab);
    if(!entry?.tab||!tab)throw new Error('Map a tab for '+group+' in Settings.');
    const row=entry.headerRow||mapping.headerRow||1,cols=entry.columns||{};
    if(!Number.isInteger(row)||row<1||row>100||!tab.rows[row-1])throw new Error('Check the header row for '+group+'.');
    if(requiredFor(group).some(f=>!cols[f]))throw new Error('Map all required columns for '+group+'.');
    const selected=Object.entries(cols).filter(([,c])=>c);
    if(new Set(selected.map(([,c])=>c)).size!==selected.length)throw new Error('Two fields use the same column in '+group+'.');
    for(const [field,col] of selected) {
      const i=columnIndex(col),heading=tab.rows[row-1][i];
      if(i<0||i>=tab.width||!String(heading??'').trim())throw new Error('Missing header for '+group+' '+field+'.');
      if(entry.headers?.[field]!==undefined && normalizeHeader(entry.headers[field])!==normalizeHeader(heading))
        throw new Error('Headers changed in '+entry.tab+'. Match your sheet layout again.');
    }
    const prev=used.get(entry.tab);
    if(prev && (prev.row!==row||!cols.exercise||!prev.exercise||cols.exercise!==prev.exercise||cols.date!==prev.date))
      throw new Error('Groups sharing '+entry.tab+' need the same header row and Exercise column.');
    used.set(entry.tab,{row,exercise:cols.exercise,date:cols.date});
  }
}
function stampHeaders(mapping,catalog) {
  const copy=structuredClone(mapping);
  for(const entry of Object.values(copy.groups)) {
    if(!entry.tab)continue;
    const tab=catalog.find(t=>t.title===entry.tab),row=entry.headerRow||copy.headerRow||1;
    entry.headerRow=row;
    entry.headers=Object.fromEntries(Object.entries(entry.columns).filter(([,c])=>c)
      .map(([f,c])=>[f,tab.rows[row-1]?.[columnIndex(c)]]));
  }
  return copy;
}
async function openSheetMapping(parent) {
  if(!state.settings.sheetId){notify('Link your spreadsheet first.');return;}
  if(!await ensureGoogle())return;
  const panel=el('div',null,parent,'section-gap');
  notify('Reading spreadsheet headers…');
  try {
    const catalog=await layoutCatalog(),suggested=suggestedMapping(catalog);
    const saved=state.settings.sheetMapping;
    const draft=structuredClone(saved||suggested);
    for(const group of mappingGroups)draft.groups[group]||={tab:'',headerRow:1,columns:{}};
    el('p','Review the detected tabs and columns. Each tab can use a different header row. Existing rows are preserved.',panel,'muted');
    for(const group of mappingGroups) {
      const section=card(panel,group),entry=draft.groups[group];
      const tabSelect=el('select',null,el('label','Spreadsheet tab',section));
      const option=(select,label,value)=>{const o=el('option',label,select);o.value=value;};
      option(tabSelect,'Not mapped','');
      for(const tab of catalog)option(tabSelect,tab.title,tab.title);
      tabSelect.value=entry.tab||'';
      const rowInput=field(section,'Header row number','number',entry.headerRow||saved?.headerRow||1);
      rowInput.min='1';rowInput.max='100';rowInput.step='1';
      const columns=el('div',null,section);
      function show(reset=false) {
        columns.replaceChildren();
        entry.tab=tabSelect.value;entry.headerRow=Number(rowInput.value);
        const tab=catalog.find(t=>t.title===entry.tab);
        if(!tab||!Number.isInteger(entry.headerRow)||entry.headerRow<1||entry.headerRow>100)return;
        const head=tab.rows[entry.headerRow-1]||[];
        const old=reset?{}:entry.columns||{};
        entry.columns={};delete entry.headers;
        for(const f of fieldsFor(group)) {
          const select=el('select',null,el('label',mappingLabels[f]+(requiredFor(group).includes(f)?' *':''),columns));
          option(select,'Skip field','');
          head.forEach((h,i)=>{if(String(h??'').trim())option(select,columnName(i)+' — '+h,columnName(i));});
          const previous=old[f];
          select.value=previous&&head[columnIndex(previous)]!==undefined?previous:guessColumn(head,f);
          entry.columns[f]=select.value;
          select.onchange=()=>{entry.columns[f]=select.value;};
        }
      }
      tabSelect.onchange=()=>{
        const tab=catalog.find(t=>t.title===tabSelect.value);
        const found=tab&&detectHeader(tab.rows,group,tab.title);
        rowInput.value=found?.headerRow||1;show(true);
      };
      rowInput.onchange=()=>show(true);
      show();
    }
    button('Save sheet mapping',panel,async()=>{
      try {
        const active=mappingGroups.filter(g=>draft.groups[g]?.tab);
        if(!active.length)throw new Error('Choose at least one tab.');
        validateMapping(draft,catalog,active);
        draft.groups=Object.fromEntries(active.map(g=>[g,draft.groups[g]]));
        state.settings.sheetMapping=stampHeaders(draft,catalog);
        await persist();render();notify('Sheet mapping saved on this device.');
      }catch(e){notify(e.message);}
    },'primary section-gap');
    notify('');
  }catch(e){notify('Could not read the sheet layout. '+e.message);}
}
async function resolveLayout(needed) {
  const catalog=await layoutCatalog();
  const saved=state.settings.sheetMapping;
  if(saved && needed.some(g=>!saved.groups?.[g]?.headers))
    throw new Error('Your saved mapping needs review. Open Match my sheet layout and save it again.');
  const mapping=saved||stampHeaders(suggestedMapping(catalog),catalog);
  const targetTabs=new Set(needed.map(g=>mapping.groups?.[g]?.tab).filter(Boolean));
  const related=mappingGroups.filter(g=>needed.includes(g)||targetTabs.has(mapping.groups?.[g]?.tab));
  validateMapping(mapping,catalog,related);
  return {catalog,mapping};
}
function cellValue(value,field) {
  if(field==='date') {
    const serial=(Date.parse(value+'T00:00:00Z')-Date.UTC(1899,11,30))/86400000;
    if(!Number.isFinite(serial))throw new Error('Invalid workout date.');
    return {userEnteredValue:{numberValue:serial},userEnteredFormat:{numberFormat:{type:'DATE',pattern:'mm/dd/yyyy'}}};
  }
  const v=typeof value==='boolean'?{boolValue:value}:typeof value==='number'?{numberValue:value}:{stringValue:String(value)};
  return {userEnteredValue:v};
}
// Insert fresh rows in one batch before writing. Existing rows, including
// formulas and notes in unmapped columns, move intact.
function sheetDateKey(value) {
  if(typeof value==='number'&&Number.isFinite(value))
    return new Date(Date.UTC(1899,11,30)+Math.floor(value)*86400000).toISOString().slice(0,10);
  const s=String(value??'').trim();
  if(/^\d{4}-\d{2}-\d{2}$/.test(s))return s;
  const m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  return m?(m[3].length===2?'20'+m[3]:m[3])+'-'+m[1].padStart(2,'0')+'-'+m[2].padStart(2,'0'):null;
}
async function insertMappedRows(catalog,mapping,entries) {
  const byTab=new Map();
  for(const {group,values} of entries) {
    const config=mapping.groups[group],tab=catalog.find(t=>t.title===config.tab);
    if(!byTab.has(tab.title))byTab.set(tab.title,{tab,header:config.headerRow||mapping.headerRow||1,items:[]});
    byTab.get(tab.title).items.push({config,values});
  }
  const requests=[];
  for(const {tab,header,items} of byTab.values()) {
    const range=encodeURIComponent(rangeName(tab.title,'A:'+columnName(tab.width-1)));
    const rows=(await sheetsAPI('/values/'+range+'?valueRenderOption=FORMULA')).values||[];
    const formulaCols=new Set();
    for(const row of rows.slice(header))for(let i=0;i<row.length;i++)
      if(typeof row[i]==='string'&&row[i].startsWith('='))formulaCols.add(columnName(i));
    for(const {config} of items)for(const [field,col] of Object.entries(config.columns))
      if(col&&formulaCols.has(col)&&['date','exercise','weight','reps'].includes(field))
        throw new Error('A required input column in '+tab.title+' contains formulas. Map an input column instead.');
    const dateCol=columnIndex(items[0].config.columns.date);
    const inputCols=[...new Set(items.flatMap(({config})=>Object.entries(config.columns)
      .filter(([f,c])=>c&&!formulaCols.has(c)&&!['top','paused'].includes(f)).map(([,c])=>columnIndex(c))))];
    let previous=null,last=header;
    const dated=[];
    for(let i=header;i<rows.length;i++) {
      const row=rows[i]||[],raw=row[dateCol];
      if(raw!==undefined&&raw!=='') {
        const key=sheetDateKey(raw);
        if(!key)throw new Error('Unrecognized date in '+tab.title+'. Check the date column first.');
        if(previous&&key>previous)throw new Error('Sort '+tab.title+' newest first before syncing.');
        previous=key;
      }
      if(inputCols.some(c=>row[c]!==undefined&&row[c]!==''&&row[c]!==false)) {
        if(!previous)throw new Error('A row in '+tab.title+' has no date.');
        dated.push({index:i,key:previous});last=i+1;
      }
    }
    const batches=new Map();
    for(const item of items) {
      const key=sheetDateKey(item.values.date);
      if(!key)throw new Error('Invalid workout date.');
      if(!batches.has(key))batches.set(key,[]);
      batches.get(key).push(item);
    }
    // Work upward so the original row indexes remain valid.
    const inserts=[...batches].map(([key,values])=>({key,values,index:dated.find(r=>r.key<=key)?.index??last}))
      .sort((a,b)=>b.index-a.index||a.key.localeCompare(b.key));
    for(const {index:insertion,values:batch} of inserts) {
      const requiredSize=insertion+batch.length;
      if(requiredSize>tab.grid.rowCount)
        requests.push({appendDimension:{sheetId:tab.sheetId,dimension:'ROWS',length:requiredSize-tab.grid.rowCount}});
      requests.push({insertDimension:{range:{sheetId:tab.sheetId,dimension:'ROWS',startIndex:insertion,endIndex:insertion+batch.length},inheritFromBefore:false}});
      // Array formulas belong at the first data row even after an insertion.
      if(insertion===header)for(const [columnIndex,formula] of (rows[header]||[]).entries()) {
        if(typeof formula!=='string'||!/^=ARRAYFORMULA\(/i.test(formula))continue;
        const start={sheetId:tab.sheetId,rowIndex:header,columnIndex};
        requests.push({updateCells:{start:{...start,rowIndex:header+batch.length},rows:[{values:[{}]}],fields:'userEnteredValue'}});
        requests.push({updateCells:{start,rows:[{values:[{userEnteredValue:{formulaValue:formula}}]}],fields:'userEnteredValue'}});
      }
      batch.forEach(({config,values},offset)=>{
        for(const [field,col] of Object.entries(config.columns)) {
          const value=values[field];
          if(!col||formulaCols.has(col)||value===undefined||value===null||value==='')continue;
          const cell=cellValue(value,field);
          requests.push({updateCells:{start:{sheetId:tab.sheetId,rowIndex:insertion+offset,columnIndex:columnIndex(col)},
            rows:[{values:[cell]}],fields:field==='date'?'userEnteredValue,userEnteredFormat.numberFormat':'userEnteredValue'}});
        }
      });
    }
  }
  if(requests.length)await sheetsAPI(':batchUpdate','POST',{requests});
}

// Builds a blank copy of the Strength Tracker layout in a newly created spreadsheet.
async function buildTemplate(){
  const lifts=['Back Squat','Front Squat','Bench','Deadlift'];
  const titles=['Dashboard','Back Squat','Bench','Deadlift','Front Squat','Nutrition','Accessories'];
  const id=title=>titles.indexOf(title)+1;
  const area=(sheetId,r0,r1,c0,c1)=>({sheetId,startRowIndex:r0,endRowIndex:r1,startColumnIndex:c0,endColumnIndex:c1});
  const cell=v=>v===''?{}:{userEnteredValue:String(v).startsWith('=')?{formulaValue:v}:{stringValue:v}};
  const write=(sheetId,rowIndex,columnIndex,rows)=>({updateCells:{start:{sheetId,rowIndex,columnIndex},rows:rows.map(r=>({values:r.map(cell)})),fields:'userEnteredValue'}});
  const format=(range,userEnteredFormat,fields)=>({repeatCell:{range,cell:{userEnteredFormat},fields:'userEnteredFormat.'+fields}});
  const number=(range,pattern,type='NUMBER')=>format(range,{numberFormat:{type,pattern}},'numberFormat');
  const dates=(sheetId,col)=>number(area(sheetId,1,1000,col,col+1),'mm/dd/yyyy','DATE');

  const meta=await sheetsAPI('?fields=sheets.properties');
  const requests=titles.map((title,index)=>({addSheet:{properties:{sheetId:id(title),title,index,gridProperties:{rowCount:1000,columnCount:title==='Bench'?27:26,frozenRowCount:title==='Dashboard'?1:0}}}}));
  for(const s of meta.sheets)requests.push({deleteSheet:{sheetId:s.properties.sheetId}});

  const e1rm='=ARRAYFORMULA(IF(B2:B="","",IF(B2:B="DELOAD","",IF(C2:C="","",IF(C2:C=0,"",IF(C2:C=1,B2:B,IF(C2:C<=10,B2:B*((1+C2:C/30)+(36/(37-C2:C))+C2:C^0.1)/3,IF(C2:C<=15,(100*B2:B)/(52.2+41.9*EXP(-0.055*C2:C)),""))))))))';
  const volume='=ARRAYFORMULA(IF(B2:B="","",IF(B2:B="DELOAD","",B2:B*C2:C*D2:D)))';
  const fill='=ARRAYFORMULA(IF(E2:E="","",SCAN("",A2:A,LAMBDA(p,c,IF(c="",p,c)))))';
  for(const tab of lifts){
    const s=id(tab), bench=tab==='Bench', end=bench?10:9;  // only Bench has a Paused column
    requests.push(
      write(s,0,0,[['Date','Weight','Reps','Sets','=IF(COUNT(E2:E)=0,"e1RM","e1RM: "&ROUND(MAX(E2:E)))','Volume','Top Set',...(bench?['Paused']:[]),'Notes','Date']]),
      write(s,1,4,[[e1rm,volume]]), write(s,1,end-1,[[fill]]),
      {setDataValidation:{range:area(s,1,1000,6,bench?8:7),rule:{condition:{type:'BOOLEAN'}}}},
      dates(s,0), dates(s,end-1), number(area(s,0,1000,4,5),'0'),
      format(area(s,0,1000,end-1,end),{textFormat:{foregroundColorStyle:{rgbColor:{red:1,green:1,blue:1}}}},'textFormat.foregroundColorStyle'),
      {setBasicFilter:{filter:{range:area(s,0,1000,0,end)}}});
    if(bench){
      // Hidden regression values provide the red linear trend on the Bench chart.
      const ys='FILTER(E2:E,ISNUMBER(E2:E),ISNUMBER(J2:J))';
      const xs='FILTER(J2:J,ISNUMBER(E2:E),ISNUMBER(J2:J))';
      requests.push(
        write(s,0,26,[['=IFERROR("R² = "&TEXT(RSQ('+ys+','+xs+'),"0.000"),"Linear trend")']]),
        write(s,1,26,[['=ARRAYFORMULA(IF(E2:E="","",IFERROR(SLOPE('+ys+','+xs+')*J2:J+INTERCEPT('+ys+','+xs+'),"")))']]),
        {updateDimensionProperties:{range:{sheetId:s,dimension:'COLUMNS',startIndex:26,endIndex:27},properties:{hiddenByUser:true},fields:'hiddenByUser'}},
        {updateDimensionProperties:{range:{sheetId:s,dimension:'COLUMNS',startIndex:8,endIndex:9},properties:{pixelSize:198},fields:'pixelSize'}},
        {updateDimensionProperties:{range:{sheetId:s,dimension:'COLUMNS',startIndex:9,endIndex:10},properties:{pixelSize:60},fields:'pixelSize'}}
      );
    }
    const source=col=>({sourceRange:{sources:[area(s,0,1000,col,col+1)]}});
    requests.push({addChart:{chart:{spec:{title:tab+' Progression',fontName:'Roboto',hiddenDimensionStrategy:bench?'SHOW_ALL':'SKIP_HIDDEN_ROWS_AND_COLUMNS',
      basicChart:{chartType:'LINE',headerCount:1,axis:[{position:'BOTTOM_AXIS',title:'Date'},{position:'LEFT_AXIS',title:'e1RM'}],
        domains:[{domain:source(end-1)}],series:[{series:source(4),targetAxis:'LEFT_AXIS',colorStyle:{rgbColor:{red:0.26,green:0.52,blue:0.96}}},
          ...(bench?[{series:source(26),targetAxis:'LEFT_AXIS',colorStyle:{rgbColor:{red:1,green:0,blue:0}}}]:[])]}},
      position:{overlayPosition:{anchorCell:{sheetId:s,rowIndex:0,columnIndex:end},widthPixels:641,heightPixels:396}}}}});
  }

  const summary=tab=>{
    const t="'"+tab+"'!", col=c=>t+c+'2:'+c, tops=c=>'FILTER('+col(c)+','+col('G')+'=TRUE)';
    const best='MATCH(MAX('+tops('E')+'),'+tops('E')+',0)';
    const filled='LOOKUP(ROW('+col('A')+'),ROW('+col('A')+')/('+col('A')+'<>""),'+col('A')+')';
    const last='MAX(FILTER('+col('A')+',ISNUMBER('+col('F')+')))', monday=last+'-WEEKDAY('+last+',2)';
    return [tab,'=IF(COUNT('+t+'E:E)=0,"",MAX('+t+'E:E))',
      '=IFERROR(INDEX('+tops('B')+','+best+')&" × "&INDEX('+tops('C')+','+best+'),"")',
      '=IF(COUNT('+col('F')+')=0,"",IFERROR(SUM(FILTER('+col('F')+','+filled+'>='+monday+'+1,'+filled+'<='+monday+'+7)),0))'];
  };
  const dash=id('Dashboard');
  requests.push(
    write(dash,0,0,[['Lift','Best e1RM','Best Top Set','Weekly Volume'],...lifts.map(summary)]),
    write(dash,6,0,[
      ['Current BW','=IFERROR(INDEX(FILTER(Nutrition!B2:B,ISNUMBER(Nutrition!B2:B)),1),"")'],
      ['3 Lift Total','=IF(COUNT(B2,B4,B5)<3,"",SUM(B2,B4,B5))'],
      ['DOTS','=IF(OR(B7="",B8=""),"",IFERROR(LET(bw,B7*0.453592,total,B8*0.453592,coeff,500/((-0.000001093*(bw^4))+(0.0007391293*(bw^3))-(0.1918759221*(bw^2))+(24.0900756*bw)-307.75076),total*coeff),""))']]),
    number(area(dash,1,8,1,2),'0'), number(area(dash,8,9,1,2),'0.00'),
    ...[100,107,118,134].map((pixelSize,i)=>({updateDimensionProperties:{range:{sheetId:dash,dimension:'COLUMNS',startIndex:i,endIndex:i+1},properties:{pixelSize},fields:'pixelSize'}})),
    write(id('Nutrition'),0,0,[['Date','Morning Weight','Calories','Protein','Carbs','Fat']]), dates(id('Nutrition'),0),
    write(id('Accessories'),0,0,[ACCESSORY_HEADER]), dates(id('Accessories'),0),
    ...titles.filter(t=>t!=='Dashboard').map(t=>boldHeader(id(t))));
  await sheetsAPI(':batchUpdate','POST',{requests});

  // Match the green, alternating-row Dashboard table.
  const rgb=(red,green,blue)=>({rgbColor:{red,green,blue}});
  const bands={headerColorStyle:rgb(.208,.408,.329),firstBandColorStyle:rgb(1,1,1),secondBandColorStyle:rgb(.965,.973,.976)};
  const headings=['Lift','Best e1RM','Best Top Set','Weekly Volume'];
  try {
    await sheetsAPI(':batchUpdate','POST',{requests:[{addTable:{table:{name:'Strength_Training_Metrics',range:area(dash,0,9,0,4),
      rowsProperties:bands,columnProperties:headings.map((columnName,columnIndex)=>({columnIndex,columnName}))}}}]});
  } catch(e) {
    console.warn(e);
    await sheetsAPI(':batchUpdate','POST',{requests:[
      {addBanding:{bandedRange:{range:area(dash,0,9,0,4),rowProperties:bands}}},
      format(area(dash,0,1,0,4),{textFormat:{foregroundColorStyle:rgb(1,1,1)}},'textFormat.foregroundColorStyle'),
      write(dash,0,0,[headings])
    ]});
    return;
  }
  // Keep the visible labels explicit after the table is created.
  await sheetsAPI(':batchUpdate','POST',{requests:[write(dash,0,0,[headings])]}).catch(e=>console.warn(e));
}

// Merge cloud data into this device; the newer edit of each set or day wins.
window.workspace={
  export:()=>({sessions:state.sessions,body:state.body,program:state.program||null,programAt:state.programAt||0}),
  merge(remote){
    let changed=false;
    const take=(to,key,v)=>{if(v && (!to[key] || (v.at||0)>(to[key].at||0))){to[key]=v;changed=true;}};
    for(const [id,s] of Object.entries(remote.sessions||{})){
      const mine=state.sessions[id]||={date:s.date,day:s.day,variants:s.variants||{},sets:{}};
      for(const [k,x] of Object.entries(s.sets||{}))take(mine.sets,k,x);
    }
    for(const [d,v] of Object.entries(remote.body||{}))take(state.body,d,v);
    if((remote.programAt||0)>(state.programAt||0)){state.program=remote.program;state.programAt=remote.programAt;changed=true;}
    if(changed){captureCloudChanges();persistRaw(true);render();}
  }
};
async function start(){
  try{
    db=await openDB();
    state={...emptyState(),...await readDB()};
    applyProgram();
    day=WEEK[(new Date().getDay()+6)%7];
    render();
    window.workspaceReady=true;
    window.dispatchEvent(new Event('workspace-ready'));
  }catch(e){notify('Could not open storage on this device. '+(e?.message||''));}
}
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('install').hidden=false;});
$('install').onclick=async()=>{await installPrompt?.prompt();$('install').hidden=true;};
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
start();
