'use strict';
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
const dayNames = {Mon:'Monday',Tue:'Tuesday',Wed:'Wednesday',Fri:'Friday',Sat:'Saturday'};
const pages = ['Train','Body','Progress','History','Settings'];
const icons = {Train:'▦',Body:'◉',Progress:'↗',History:'◷',Settings:'⚙'};
let page = 'Train', date = localDate(), day = ['Mon','Mon','Tue','Wed','Wed','Fri','Sat'][new Date().getDay()];
let db, state, writeChain = Promise.resolve(), timerEnd = 0, restSeconds = 240, installPrompt;
let accessToken = '', tokenExpires = 0, googleLoading;
let cloudBaseline = new Map(), cloudTimer, cloudBusy = false, cloudAgain = false, cloudMessage = '';
const emptyState = () => ({version:1,sessions:{},body:{},photos:[],seedHistory:[],planWeights:{},settings:{sheetId:'',clientId:''}});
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
  nav(); $('view').replaceChildren();
  ({Train:train,Body:body,Progress:progress,History:historyPage,Settings:settings}[page])();
}
function variantName(ex,s) {
  if(ex.n===flat) return s.variants.bench==='paused' ? pb : flat;
  if(ex.n===fs) return s.variants.squat==='back' ? 'Back squat' : fs;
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
function previous(name) {
  const group=liftGroup(name);
  return allRecords().filter(x=>liftGroup(x.n)===group && (group!=='Bench' || (x.paused===true)===(name===pb)))
    .sort((a,b)=>b.date.localeCompare(a.date))[0];
}
function train() {
  hero('WORKOUT LOG','Training','Log your sets, take a rest, and review your session.');
  const switcher=el('nav',null,$('view'),'days');switcher.setAttribute('aria-label','Training days');
  for(const d of days) {
    const b=button(d,switcher,()=>{day=d;notify('');render();});
    b.setAttribute('aria-pressed',String(day===d)); b.title=dayNames[d]+' · '+P[d][0];
  }
  const dateLine=el('div',null,$('view'),'heading-row');
  const df=field(dateLine,'Session date','date',date);
  df.onchange=()=>{if(df.value){date=df.value;render();}};
  el('p',P[day][0]+' day',dateLine,'muted');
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
    if(ex.n===flat || ex.n===fs) {
      const choices=ex.n===flat ? [['touch','Touch and go'],['paused','Competition paused']] : [['front','Front squat'],['back','Back squat']];
      const chips=el('div',null,c,'chips');
      for(const [value,label] of choices) {
        const current=ex.n===flat?(s.variants.bench||'touch'):(s.variants.squat||'front');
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
      const last=previous(name);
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
        x.w=+w.value;x.r=+r.value;x.done=!x.done;
        persist(); if(x.done){timerEnd=Date.now()+restSeconds*1000;notify('Set logged on this device.');}
        render();
      },'check');
      check.setAttribute('aria-label','Set '+(i+1)+' done');check.setAttribute('aria-pressed',String(x.done));check.disabled=!!x.synced;
      const update=()=>{x.w=w.value===''?'':+w.value;x.r=r.value===''?'':+r.value;persist();};
      w.onchange=r.onchange=update;
      const extras=el('div',null,rows,'set-extra');
      const tl=el('label',null,extras);const tc=el('input',null,tl);tc.type='checkbox';tc.checked=!!x.top;tc.disabled=!!x.synced;
      el('span','Top set',tl);tc.onchange=()=>{x.top=tc.checked;persist();};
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
    const id=uid();s.sets[id]={id,n:sel.value,w:+w.value,r:+r.value,done:true,top:true,paused:false,synced:false};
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
  const c=card(stack,'Google Sheets');
  el('p','Connect your own Google Sheets OAuth web client to send completed sets and daily entries.',c,'muted');
  const g=el('div',null,c,'field-grid');
  const sid=field(g,'Spreadsheet ID or URL','text',state.settings.sheetId);
  const client=field(g,'Google OAuth web client ID','text',state.settings.clientId);
  button('Save settings',c,()=>{
    const id=sid.value.trim().match(/\/spreadsheets\/d\/([\w-]+)/)?.[1]||sid.value.trim();
    if(!/^[\w-]+$/.test(id)){notify('Enter a valid spreadsheet ID or URL.');return;}
    if(state.settings.sheetId!==id)state.cloud=null;
    state.settings={sheetId:id,clientId:client.value.trim()};accessToken='';persist();notify('Settings saved.');
  },'section-gap');
  button('Connect Google Sheets',c,()=>connectGoogle(),'primary section-gap');
  el('p',accessToken && Date.now()<tokenExpires?'Connected for this browser session.':'Not connected. No data is sent until you choose to sync.',c,'notice-inline');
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
      state=data;accessToken='';await persist();notify('Backup imported.');render();
    }catch{notify('That backup could not be imported.');}
  };
  const csv=card(stack,'Spreadsheet export');
  button('Download workout CSV',csv,()=>{
    const rows=[['Date','Exercise','Weight (lb)','Reps','Sets','Top set','Paused']];
    for(const x of allRecords())rows.push([x.date,x.n,x.w,x.r,x.count,!!x.top,!!x.paused]);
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
  if(!state.settings.clientId){notify('Enter and save your Google OAuth web client ID first.');return false;}
  try {
    await loadGoogle();
    return await new Promise(resolve=>{
      const client=google.accounts.oauth2.initTokenClient({
        client_id:state.settings.clientId,scope:'https://www.googleapis.com/auth/spreadsheets',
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
async function syncSets() {
  if(!await ensureGoogle())return;
  const pending=[];
  for(const s of Object.values(state.sessions))for(const x of Object.values(s.sets))
    if(x.done && !x.synced)pending.push({x,date:s.date});
  if(!pending.length){notify('There are no unsent sets.');return;}
  if(!confirm('Add '+pending.length+' completed sets to your connected spreadsheet?'))return;
  notify('Sending sets to Google Sheets…');
  try {
    const meta=await sheetsAPI('?fields=sheets.properties');
    const sheets=new Map(meta.sheets.map(s=>[s.properties.title,s.properties]));
    const groups=new Map();
    for(const item of pending) {
      const group=liftGroup(item.x.n);
      const tab=group==='Bench'?'Bench':group===fs?'Front Squat':group==='Back squat'?'Back Squat':group==='Deadlift'?'Deadlift':'Accessories';
      if(!groups.has(tab))groups.set(tab,[]);groups.get(tab).push(item);
    }
    if(groups.has('Accessories')&&!sheets.has('Accessories')) {
      await sheetsAPI(':batchUpdate','POST',{requests:[{addSheet:{properties:{title:'Accessories'}}}]});
      sheets.set('Accessories',{});
      await sheetsAPI('/values:batchUpdate','POST',{valueInputOption:'RAW',data:[{range:rangeName('Accessories','A1:I1'),values:[['Date','Weight','Reps','Sets','Exercise','Notes','Top Set','Date helper','Paused']]}]});
    }
    const data=[];
    for(const [tab,items] of groups) {
      if(!sheets.has(tab))throw new Error('Missing sheet tab: '+tab);
      const existing=await readRange(tab,'A:D');
      let next=existing.length+1;
      for(const {x,date} of items) {
        const row=next++;
        const accessory=tab==='Accessories';
        data.push({range:rangeName(tab,'A'+row+(accessory?':E':':D')+row),values:[[date,Number(x.w),Number(x.r),1,...(accessory?[x.n]:[])]]});
        if(!accessory) {
          data.push({range:rangeName(tab,'G'+row),values:[[!!x.top]]});
          data.push({range:rangeName(tab,'I'+row),values:[[!!x.paused]]});
        }
      }
    }
    await sheetsAPI('/values:batchUpdate','POST',{valueInputOption:'USER_ENTERED',data});
    for(const {x} of pending)x.synced=true;
    await persist();notify('Added '+pending.length+' sets to Google Sheets.');render();
  }catch(e){notify('Sync could not be confirmed. Check the sheet before retrying to avoid duplicates. '+e.message);}
}
async function syncBody() {
  if(!await ensureGoogle())return;
  const entry=state.body[date];
  if(!entry||!Object.keys(entry).length){notify('Save a daily entry first.');return;}
  if(!confirm('Send this saved daily entry to your Nutrition sheet?'))return;
  try {
    const rows=await readRange('Nutrition','A:F');
    const serial=Math.round((Date.parse(date+'T00:00:00Z')-Date.UTC(1899,11,30))/86400000);
    let index=rows.findIndex(r=>r[0]===serial||r[0]===date);
    if(index<0)index=rows.length;
    const row=index+1,data=[{range:rangeName('Nutrition','A'+row),values:[[date]]}];
    ['weight','calories','protein','carbs','fat'].forEach((key,i)=>{
      if(entry[key]!==undefined)data.push({range:rangeName('Nutrition',String.fromCharCode(66+i)+row),values:[[entry[key]]]});
    });
    await sheetsAPI('/values:batchUpdate','POST',{valueInputOption:'USER_ENTERED',data});
    notify('Daily entry sent to Nutrition.');
  }catch(e){notify('Could not confirm the daily sync. Check your sheet. '+e.message);}
}
// Each change is an immutable event. Sheets appends let two devices write
// independently, and event IDs make a retry safe after an uncertain response.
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
    await sheetsAPI(':batchUpdate','POST',{requests:[{addSheet:{properties:{title:'App Sync'}}}]});
    await sheetsAPI('/values:batchUpdate','POST',{valueInputOption:'RAW',data:[{range:rangeName('App Sync','A1:F1'),values:[['Event ID','Time','Key','Part','Parts','Data']]}]});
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
  if(!confirm('Enable cloud sync to your connected Google Sheet? Workout history, daily entries and photos will be readable by anyone who can access that sheet. Existing cloud entries win on the first merge when the same entry exists on both devices.'))return;
  if(state.cloud)state.cloud.enabled=true;
  else state.cloud={enabled:true,initialized:false,versions:{},pending:[]};
  await persistRaw();await cloudSync();
}
function scheduleCloud() {
  clearTimeout(cloudTimer);
  if(!state.cloud?.enabled||!accessToken||Date.now()>=tokenExpires)return;
  cloudTimer=setTimeout(()=>cloudSync(true),1500);
}
async function cloudSync(automatic=false) {
  if(!state?.cloud?.enabled || !accessToken || Date.now()>=tokenExpires) {
    cloudMessage='Reconnect Google Sheets to resume.';
    if(!automatic)notify(cloudMessage);
    return;
  }
  if(cloudBusy){cloudAgain=true;return;}
  if(automatic && (document.hidden || ['INPUT','SELECT','TEXTAREA'].includes(document.activeElement?.tagName)))return;
  cloudBusy=true;cloudMessage='Syncing…';
  if(!automatic)notify(cloudMessage);
  let changed=false,success=false;
  try {
    await ensureCloudTab();
    const remote=await readCloudEvents(),latest=new Map(),c=state.cloud;
    if(!c?.enabled)return;
    for(const e of remote.values())if(newer(e,latest.get(e.key)))latest.set(e.key,e);
    for(const [key,e] of latest) {
      if(newer(e,c.versions[key])) {
        applyCloudEvent(e);c.versions[key]={id:e.id,stamp:e.stamp};changed=true;
      }
    }
    c.pending=c.pending.filter(e=>!remote.has(e.id));
    if(!c.initialized) {
      for(const [key,value] of cloudEntities())if(!c.versions[key])queueCloud(key,value);
      c.initialized=true;
    }
    cloudBaseline=snapshotEntities(cloudEntities());
    await persistRaw();
    const outgoing=[...c.pending];
    await appendCloudEvents(outgoing);
    const sent=new Set(outgoing.map(e=>e.id));
    c.pending=c.pending.filter(e=>!sent.has(e.id));
    await persistRaw();
    cloudMessage='Last synced '+new Date().toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})+'.';
    success=true;
    if(!automatic)notify(cloudMessage);
    if(changed && !['INPUT','SELECT','TEXTAREA'].includes(document.activeElement?.tagName))render();
  }catch(e) {
    cloudMessage='Sync paused. Reconnect or try again. '+e.message;
    if(!automatic)notify(cloudMessage);
  }finally {
    cloudBusy=false;
    updateCloudStatus();
    if(success && (cloudAgain||state.cloud?.pending?.length)){cloudAgain=false;scheduleCloud();}
    else cloudAgain=false;
  }
}
setInterval(()=>{if(state?.cloud?.enabled)cloudSync(true);},45000);
window.addEventListener('focus',()=>{if(state?.cloud?.enabled)cloudSync(true);});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state?.cloud?.enabled)cloudSync(true);});
window.addEventListener('beforeinstallprompt',event=>{
  event.preventDefault();installPrompt=event;$('install').hidden=false;
});
$('install').onclick=async()=>{
  if(!installPrompt)return;
  await installPrompt.prompt();await installPrompt.userChoice;installPrompt=null;$('install').hidden=true;
};
if('serviceWorker' in navigator && (location.protocol==='https:' || location.hostname==='localhost' || location.hostname==='127.0.0.1')) {
  navigator.serviceWorker.register('./sw.js').catch(()=>{});
}
(async()=>{
  try {
    db=await openDB();state=await readDB()||emptyState();
    cloudBaseline=snapshotEntities(cloudEntities());
    render();
  }catch(e){notify('Local storage is unavailable. Enable browser storage or open this site in another browser.');}
})();