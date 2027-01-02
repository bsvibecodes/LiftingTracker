'use strict';
const positions={}, openMenus=new Set(), expandedCards=new Set(), meals=['Breakfast','Lunch','Dinner','Snacks'], nutrients=['calories','protein','carbs','fat'];
let mealSlot='Breakfast', nutritionView='Diary', selectedPlate='', historyMode='Sessions', selectedLift='', spanDays=0;
function pref(key,fallback){return state.preferences?.[key]?.value??fallback;}
function remember(key,value){(state.preferences||={})[key]={at:Date.now(),value};persist();}
function initExtras(){
  restSeconds=pref('rest',240);
  Object.assign(recipeUI,pref('filters',{}));
  if(new Date().getHours()<11)mealSlot='Breakfast';else mealSlot=new Date().getHours()<16?'Lunch':new Date().getHours()<21?'Dinner':'Snacks';
}
function pick(parent,label,options,value,change){
  const s=el('select',null,el('label',label,parent));
  options.forEach(v=>{const o=el('option',v,s);o.value=v;});
  s.value=value;s.onchange=()=>change(s.value);return s;
}
function strip(parent){return el('div',null,parent,'tools');}
function disclosure(parent,title,open=false){
  const d=el('details',null,parent,'drawer');el('summary',title,d);d.open=open;return d;
}
function tabs(parent,values,active,change){
  const row=strip(parent);
  for(const v of values)button(v,row,()=>change(v),v===active?'selected':'').setAttribute('aria-pressed',String(v===active));
}
function undoAction(msg,fn){
  notify(msg);button('Undo',$('notice'),()=>{notify('');fn();persist();render();},'subtle');
}
function moveIn(list,from,to){
  if(from<0||to<0||from>=list.length||to>=list.length)return;
  list.splice(to,0,list.splice(from,1)[0]);
}
function sortable(node,index,group,move){
  const handle=button('⠿',group,()=>notify('Drag by this handle or use the arrows.'),'subtle');
  handle.draggable=true;handle.setAttribute('aria-label','Drag to reorder');
  handle.ondragstart=e=>e.dataTransfer.setData('application/x-workout',String(index));
  node.ondragover=e=>e.preventDefault();
  node.ondrop=e=>{e.preventDefault();const from=e.dataTransfer.getData('application/x-workout');if(from!=='')move(+from,index);};
  for(const [label,n] of [['↑',-1],['↓',1]])button(label,group,()=>move(index,index+n),'subtle').setAttribute('aria-label',n<0?'Move up':'Move down');
}
function exerciseId(ex){return ex.once?'once:'+ex.once.id:'plan:'+ex.n;}
function arrange(plan,s){
  const {order=[],counts={}}=s.variants.layout||{};
  const rank=x=>order.includes(exerciseId(x))?order.indexOf(exerciseId(x)):Infinity;
  return plan.map(ex=>{
    const count=counts[exerciseId(ex)]??ex.s.length;
    const sets=ex.s.slice(0,count);
    while(sets.length<count&&sets.length<100)sets.push({...ex.s.at(-1)});
    return {...ex,s:sets};
  }).sort((a,b)=>rank(a)-rank(b));
}
function priorSets(name,mode,before){
  const rows=allRecords().filter(x=>x.date<before&&(x.paused?pb:x.n)===name&&(x.mode||'lb')===(mode||'lb')).sort((a,b)=>b.date.localeCompare(a.date));
  return rows.filter(x=>x.date===rows[0]?.date).flatMap(x=>Array(Math.min(100,x.count||1)).fill(x));
}
function exerciseTools(c,hd,s,ex,index,plan,name,past){
  const tools=strip(c),layout=s.variants.layout||{},id=exerciseId(ex);
  function save(changes){s.variants.layout={...layout,...changes,at:Date.now()};persist();render();}
  if(past.length)button('Use previous',tools,()=>{
    ex.s.forEach((_,i)=>{const x=s.sets[workoutKey(ex,s,i)];if(x&&!x.done&&past[i])Object.assign(x,{w:past[i].w,r:past[i].r,at:Date.now()});});
    persist();render();
  });
  const key=s.date+id,menu=disclosure(tools,'Adjust',openMenus.has(key)),row=strip(menu);
  menu.ontoggle=()=>menu.open?openMenus.add(key):openMenus.delete(key);
  const rest=field(menu,'Rest for this exercise (seconds)','number',pref('restBy',{})[name]??'');rest.min=5;rest.max=1800;rest.placeholder=restSeconds;
  rest.onchange=()=>{if(rest.reportValidity())remember('restBy',{...pref('restBy',{}),[name]:+rest.value});};
  sortable(c,index,row,(a,b)=>{const order=plan.map(exerciseId);moveIn(order,a,b);save({order});});
  for(const delta of [1,-1]){
    const count=ex.s.length+delta;
    button(delta>0?'+ Set':'− Set',row,()=>{
      if(delta<0&&s.sets[workoutKey(ex,s,count)]?.done)return notify('Uncheck the last set first.');
      save({counts:{...layout.counts,[id]:count}});
    }).disabled=count<1||count>99;
  }
  const warm=el('p','',menu,'muted');
  button('Warm-up sets',row,()=>{
    const w=+s.sets[workoutKey(ex,s,0)]?.w;
    warm.textContent=w>45&&!ex.once?[.4,.6,.8].map((f,i)=>Math.max(45,Math.round(w*f/5)*5)+' lb × '+[8,5,3][i]).join(' · '):'Enter a barbell working weight above 45 lb.';
  });
  if(past.length)el('small','Previous · '+displayDate(past[0].date),tools,'muted');
  return menu;
}
function setTools(rows,w,r,check,x,i,last,name,update){
  const label=name+' · set '+(i+1);
  for(const [input,title] of [[w,'weight'],[r,'reps'],[check,'done']])input.setAttribute('aria-label',label+' '+title);
  function plates(){
    const p=document.querySelector('.plate-panel input');
    if(p&&x.mode!=='bw'){p.value=selectedPlate=w.value;p.oninput();}
  }
  const hint=['Bench','Back squat','Front squat','Deadlift','Romanian Deadlift',fs].includes(liftGroup(name))?el('small','',rows,'muted'):null;
  function perSide(){
    if(!hint)return;
    let left=(+w.value-45)/2;const out=[];
    for(const p of [45,35,25,10,5,2.5])while(left>=p&&out.length<20){out.push(p);left-=p;}
    hint.textContent=out.length?'Per side: '+out.join(' + ')+(left?' (+'+left+' unmatched)':''):'';
  }
  w.onfocus=()=>{plates();perSide();};w.oninput=()=>{plates();perSide();};
  const bar=strip(rows);
  if(last)button('Previous '+setWeightLabel(last)+' × '+last.r,bar,()=>{
    if(!w.disabled)w.value=last.w;r.value=last.r;update();plates();
  },'subtle').disabled=x.done;
  const d=disclosure(bar,x.rir!=null||x.memo?'Notes •':'RIR & notes');
  const rir=field(d,'Reps in reserve','number',x.rir??'');rir.min=0;rir.max=10;
  const note=field(d,'Set note','text',x.memo||'');note.maxLength=300;
  rir.oninput=note.oninput=()=>{if(!rir.validity.valid)return;x.rir=rir.value===''?null:+rir.value;x.memo=note.value;x.at=Date.now();persist();};
}
function foldExercise(c,hd,complete,name){
  if(!complete)return;
  const id=date+day+name;
  const b=button('',hd,()=>{if(expandedCards.has(id))expandedCards.delete(id);else expandedCards.add(id);draw();},'subtle');
  function draw(){const open=expandedCards.has(id);b.textContent=open?'Collapse':'Review';b.setAttribute('aria-expanded',open);c.classList.toggle('folded',!open);}
  draw();
}
function completed(s,x,plan){
  const prior=allRecords().filter(y=>y.id!==x.id&&y.n===x.n&&y.date<=s.date&&(y.mode||'lb')===(x.mode||'lb'));
  x.record=prior.length>0&&!prior.some(y=>+y.w>=+x.w&&+y.r>=+x.r);
  x.loggedAt=Date.now();
  const layout=s.variants.layout||={};
  layout.start ||= Date.now();layout.at=Date.now();
  layout.end=plan.every(e=>e.s.every((_,i)=>s.sets[workoutKey(e,s,i)]?.done))?Date.now():0;
  if(pref('buzz',false))navigator.vibrate?.(30);
}
function sessionHeader(s,n,total){
  const hero=$('view').querySelector('.hero'),row=strip(hero);
  el('strong',n+' / '+total+' sets · '+Math.round(100*n/(total||1))+'%',row);
  const l=s.variants.layout||={};
  if(!l.start)button('Start session',row,()=>{l.start=l.at=Date.now();persist();render();},'primary');
  else {
    const time=el('span','',row);time.id='elapsed';time.dataset.start=l.start;time.dataset.end=l.end||0;
    button(l.end?'Resume':'Finish',row,()=>{l.end=l.end?0:Date.now();l.at=Date.now();persist();render();});
  }
}
function floatingTimer(now,running){
  const time=$('elapsed');
  if(time)time.textContent=clock(Math.max(0,Math.floor(((+time.dataset.end||now)-time.dataset.start)/1000)));
  let dock=$('rest-dock');
  if(!running&&!timerEnd){dock?.remove();return;}
  if(!dock){
    dock=strip(document.body);dock.id='rest-dock';el('strong','',dock);
    button('+30s',dock,()=>{timerEnd=Math.max(Date.now(),timerEnd)+30000;});
    button('Stop',dock,()=>{timerEnd=0;stopAlarm();updateTimer();});
  }
  dock.firstChild.textContent=running?'Rest '+clock(Math.ceil((timerEnd-now)/1000)):'Rest complete';
}

function offsetDate(iso,n){const d=new Date(iso+'T12:00:00');d.setDate(d.getDate()+n);return localDate(d);}
const round1=v=>Math.round(v*10)/10;
function retainDiary(when,entry){
  const prev=state.body[when]||{};
  for(const k of nutrients)if((entry[k]||0)+.001<(prev.foods||[]).reduce((s,v)=>s+(v[k]||0),0)){
    notify('Edit the listed foods before lowering that total.');return false;
  }
  for(const k of ['foods','measurements'])if(prev[k])entry[k]=prev[k];
  return true;
}
function diaryChange(when,items,removeId,refresh=true){
  const prev=state.body[when]||{},foods=prev.foods||[],old=foods.find(x=>x.id===removeId);
  const added=items.map(item=>({...item,id:uid()}));
  const next={...prev,foods:foods.filter(x=>x!==old).concat(added),at:Date.now()};
  for(const k of nutrients)next[k]=Math.max(0,round1((prev[k]||0)-(old?.[k]||0)+added.reduce((s,x)=>s+(x[k]||0),0)));
  state.body[when]=next;persist();if(refresh)render();
  undoAction('Diary updated · '+displayDate(when),()=>{
    const live=state.body[when];
    if(live!==next)return notify('Entry changed since then. Edit the diary instead.');
    state.body[when]={...prev,at:Date.now()};
  });
  return next;
}
function measurements(when){
  const c=card($('view'),'Measurements'),d=field(c,'Date','date',when);
  d.onchange=()=>{bodyDate=d.value;render();};
  for(const [key,label] of [['weight','Weight (lb)'],['waist','Waist (in)'],['chest','Chest (in)'],['arm','Arm (in)']]){
    const v=state.body[when]||{},input=field(c,label,'number',key==='weight'?v.weight:v.measurements?.[key]);
    input.step='any';input.min=0;
    input.onchange=()=>{
      if(!input.validity.valid)return;
      const entry=state.body[when]||={};
      const obj=key==='weight'?entry:entry.measurements||={};
      if(input.value==='')delete obj[key];else obj[key]=+input.value;
      entry.at=Date.now();persist();notify('Measurement saved');
    };
  }
  progressPhotos($('view'));
}
function diaryPanel(when,food){
  const c=card($('view'),'Meals','section-gap');food.before(c);
  const foods=state.body[when]?.foods||[],previousDay=state.body[offsetDate(when,-1)]?.foods||[];
  if(!foods.length)el('p','New foods appear here. Earlier totals stay in Daily entry.',c,'muted');
  const fav=pref('favorites',[]);
  for(const slot of meals){
    const items=foods.filter(x=>x.meal===slot);
    if(!items.length)continue;
    const group=disclosure(c,slot+' · '+items.length,true);
    for(const x of items){
      const d=disclosure(group,x.name+' · '+(x.calories||0)+' kcal');
      const title=field(d,'Food','text',x.name),grid=strip(d),fields={};
      const dest=pick(grid,'Meal',meals,slot,()=>{});
      for(const k of nutrients){const f=fields[k]=field(grid,k,'number',x[k]||0);f.step='any';f.min=0;f.required=true;}
      const actions=strip(d);
      button('Save',actions,()=>{
        if(!title.value.trim()||Object.values(fields).some(f=>!f.reportValidity()))return;
        diaryChange(when,[{name:title.value.trim(),meal:dest.value,...Object.fromEntries(nutrients.map(k=>[k,round1(+fields[k].value)]))}],x.id);
      },'primary');
      const exists=fav.some(v=>v.name===x.name);
      button(exists?'★ Unfavorite':'☆ Favorite',actions,()=>{remember('favorites',exists?fav.filter(v=>v.name!==x.name):[x,...fav]);render();});
      button('Remove',actions,()=>diaryChange(when,[],x.id));
    }
    button('Save as custom meal',group,async()=>{
      const name=await askText('Name this meal',slot);
      if(name){remember('bundles',[{name,items},...pref('bundles',[])]);render();}
    });
  }
  const quick=disclosure(c,'Recent foods, favorites & saved meals');
  if(previousDay.length)button('Copy previous day’s foods',quick,()=>diaryChange(when,previousDay));
  const recent=Object.keys(state.body).sort().reverse().flatMap(d=>[...(state.body[d].foods||[])].reverse());
  for(const [title,list] of [['Favorites',fav],['Recent',Array.from(new Map(recent.map(x=>[x.name,x.name])).keys()).slice(0,10).map(n=>recent.find(x=>x.name===n))]]){
    if(list.length)el('h3',title,quick);
    for(const item of list)button('+ '+item.name,quick,()=>diaryChange(when,[{...item,meal:mealSlot}]));
  }
  for(const b of pref('bundles',[]))button('+ '+b.name,quick,()=>diaryChange(when,b.items.map(v=>({...v,meal:mealSlot}))));
  if(!quick.querySelector('button'))el('p','Log your first food to reuse it here.',quick);
}
function barcodeLookup(parent,choose){
  const d=disclosure(parent,'Barcode lookup'),code=field(d,'UPC or EAN','text',''),status=el('p','',d,'muted');
  code.inputMode='numeric';
  async function search(){
    if(!/^\d{8,14}$/.test(code.value))return status.textContent='Enter 8–14 digits.';
    status.textContent='Looking up product…';
    try{
      const res=await fetch('https://world.openfoodfacts.org/api/v2/product/'+code.value+'.json?fields=product_name,brands,nutriments,serving_size');
      const [row]=foodRows({products:[(await res.json()).product].filter(Boolean)},'Open Food Facts');
      if(!row)throw Error();
      choose({...row,barcode:true});status.textContent='Check the portion against the package.';
    }catch{status.textContent='No complete match. Use search or manual entry.';}
  }
  button('Look up on Open Food Facts',d,search);
  status.setAttribute('role','status');
  const failed=()=>{status.textContent='Could not read the barcode. Center it, keep the bars upright and try again, or type the digits.';};
  const options={
    label:'Barcode camera',hint:'Center the entire barcode with the bars upright.',
    current:()=>d.isConnected,cancel:()=>{status.textContent='';},fail:failed,
    process:barcodeFrame,
    async accept(frame){
      status.textContent='Reading barcode…';
      try{
        const digits=await readProductCode(frame);
        if(!d.isConnected)return;
        if(!digits)return failed();
        code.value=digits;await search();
      }catch{failed();}
    }
  };
  const row=strip(d);
  button('Scan barcode',row,()=>openTrackerCamera(options),'primary');
}
function barcodeFrame(source){
  const width=source.videoWidth||source.width,height=source.videoHeight||source.height;
  if(!width||!height)throw Error('No frame');
  const canvas=document.createElement('canvas'),scale=Math.min(1,2048/Math.max(width,height));
  canvas.width=Math.round(width*scale);canvas.height=Math.round(height*scale);
  canvas.getContext('2d').drawImage(source,0,0,canvas.width,canvas.height);
  return canvas;
}
async function readProductCode(frame){
  if('BarcodeDetector' in window){
    try{
      const hits=await new BarcodeDetector().detect(frame);
      const hit=hits.find(x=>/^\d{8,14}$/.test(x.rawValue));
      if(hit)return hit.rawValue;
    }catch{/* Some browsers expose the API without retail barcode support. */}
  }
  const ctx=frame.getContext('2d'),votes=new Map();
  for(const y of [.5,.46,.54,.42,.58,.38,.62,.34,.66,.3,.7]){
    const pixels=ctx.getImageData(0,Math.floor(frame.height*y),frame.width,1).data;
    const gray=Array.from({length:frame.width},(_,i)=>(pixels[i*4]+2*pixels[i*4+1]+pixels[i*4+2])/4);
    const lo=Math.min(...gray),span=Math.max(...gray)-lo;
    if(span<45)continue;
    for(const f of [.5,.4,.6]){
      const bits=gray.map(v=>v<lo+span*f?'1':'0').join('');
      const code=retailRow(bits)||retailRow(bits.split('').reverse().join(''));
      if(!code)continue;
      if(votes.has(code))return code;
      votes.set(code,true);break;
    }
  }
  return '';
}
// Read straight, high-contrast EAN-8, EAN-13 and UPC-A rows from module widths.
function retailRow(bits){
  const runs=bits.match(/0+|1+/g)||[],odd=['3211','2221','2122','1411','1132','1231','1114','1312','1213','3112'];
  const prefixes=['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];
  for(let i=1;i<runs.length-41;i++){
    if(runs[i][0]!=='1'||runs[i-1].length<5)continue;
    for(const n of [6,4]){
      const count=11+n*8;
      if(i+count>=runs.length||runs[i+count].length<5)continue;
      const widths=runs.slice(i,i+count).map(r=>r.length);
      const module=widths.reduce((a,b)=>a+b,0)/(11+n*14);
      if(module<1.4||runs[i-1].length<module*3||runs[i+count].length<module*3)continue;
      const units=widths.map(w=>Math.round(w/module)).join(''),mid=3+n*4;
      if(!units.startsWith('111')||!units.endsWith('111')||units.slice(mid,mid+5)!=='11111')continue;
      let digits='',parity='';
      for(let k=0;k<2*n;k++){
        const at=3+k*4+(k>=n?5:0),chunk=units.slice(at,at+4);
        let v=odd.indexOf(chunk);
        if(v<0&&k<n&&n===6){v=odd.indexOf(chunk.split('').reverse().join(''));parity+='G';}
        else if(k<n)parity+='L';
        if(v<0)break;
        digits+=v;
      }
      if(digits.length!==2*n)continue;
      if(n===6){
        const lead=prefixes.indexOf(parity);
        if(lead<0)continue;
        digits=lead+digits;
      }
      if([...digits].reverse().reduce((sum,v,k)=>sum+Number(v)*(k%2?3:1),0)%10===0)return digits;
    }
  }
  return '';
}

function groupRows(rows,key){
  const map=new Map();
  for(const r of rows){const k=key(r);if(!map.has(k))map.set(k,[]);map.get(k).push(r);}
  return map;
}
function setCount(rows){return rows.reduce((s,x)=>s+(+x.count||1),0);}
function sessionLength(d){
  const ms=Object.values(state.sessions).filter(s=>s.date===d).map(s=>s.variants.layout).reduce((s,l)=>s+(l?.end>l?.start?l.end-l.start:0),0);
  return ms?' · '+Math.max(1,Math.round(ms/60000))+' min':'';
}
async function copyWorkout(rows){
  if(!days.length)return notify('Set up a workout day in Settings first.');
  const typed=await askText('Copy to which date?',displayDate(localDate()),'date');
  if(!typed)return;
  const dest=parseDisplayDate(typed);
  if(!/^\d{4}-\d\d-\d\d$/.test(dest)||offsetDate(dest,0)!==dest)return notify('Invalid date.');
  const dayCode=WEEK[(new Date(dest+'T12:00:00').getDay()+6)%7];
  const target=P[dayCode]?dayCode:day;
  const key=sessionId(dest,target);
  const old=state.sessions[key];
  if(old&&(Object.values(old.sets).some(x=>x.done||x.r!==''||x.memo||x.rir!=null||x.at)||old.variants.once||old.variants.layout?.copy))return notify('This workout already has entries. Choose an empty date.');
  const copy=[];
  for(const [n,sets] of groupRows(rows,x=>x.paused?pb:x.n)){
    const ex={n,s:sets.flatMap(x=>Array.from({length:x.count||1},()=>({r:String(x.r),copyWeight:x.w,copyReps:x.r})))};
    if(sets[0].once)ex.once={id:uid(),name:n,mode:sets[0].mode||'lb',count:ex.s.length};
    copy.push(ex);
  }
  state.sessions[key]={date:dest,day:target,sets:{},variants:{layout:{copy,at:Date.now()}}};
  date=dest;day=target;datePicked=true;page='Train';persist();render();window.scrollTo(0,0);
}
function historyPage(){
  hero('TRAINING RECORDS','History','');
  const view=$('view'),panel=card(view,'Find a workout'),filters=strip(panel);
  const q=field(filters,'Exercise','search',''),from=field(filters,'From','date',''),to=field(filters,'Through','date','');
  const all=allRecords().sort((a,b)=>b.date.localeCompare(a.date));
  const splitNameFor=x=>x.splitLabel||P[x.day]?.[0]||'Imported';
  const split=pick(filters,'Workout',['All',...new Set(all.map(splitNameFor))],'All',draw);
  const mode=pick(filters,'View',['Sessions','Calendar','Table'],historyMode,v=>{historyMode=v;draw();});
  const out=el('div',null,view,'stack section-gap');
  q.oninput=from.onchange=to.onchange=draw;
  function draw(){
    out.replaceChildren();
    const filtered=all.filter(x=>x.n.toLowerCase().includes(q.value.trim().toLowerCase())&&(!from.value||x.date>=from.value)&&(!to.value||x.date<=to.value)&&(split.value==='All'||split.value===splitNameFor(x)));
    if(!filtered.length){el('p','No matching sets.',out);return;}
    if(mode.value==='Table'){historyTable(filtered);out.append(view.lastChild);return;}
    const dates=groupRows(filtered,x=>x.date);
    if(mode.value==='Calendar')calendar(out,filtered,d=>{out.querySelector('[data-date="'+d+'"]')?.scrollIntoView({block:'center'});});
    if(dates.size>1){
      const compare=disclosure(out,'Compare two dates'),row=strip(compare),options=[...dates.keys()];
      const a=pick(row,'First',options,options[1],update),b=pick(row,'Second',options,options[0],update),stats=el('div',null,compare);
      function update(){
        stats.replaceChildren();
        const sets=[a,b].map(s=>dates.get(s.value));
        const names=new Set(sets.flat().map(x=>x.n));
        for(const n of names)el('p',n+' · '+sets.map(items=>items.filter(x=>x.n===n).map(x=>setWeightLabel(x)+' × '+x.r+(x.count>1?' ('+x.count+' sets)':'')).join(', ')||'—').join(' → '),stats);
      }update();
    }
    for(const [d,rows] of dates){
      const names=groupRows(rows,x=>x.paused?pb:x.n),pr=rows.filter(x=>x.record).length;
      const box=disclosure(out,displayDate(d)+' · '+[...new Set(rows.map(splitNameFor))].join(', ')+' · '+names.size+' exercises · '+setCount(rows)+' sets'+sessionLength(d)+(pr?' · '+pr+' PR':''));box.dataset.date=d;
      button('Duplicate as draft',box,()=>copyWorkout(rows));
      for(const [n,sets] of names){
        el('h3',n,box);
        for(const x of sets){
          const row=strip(box);el('span',setWeightLabel(x)+' × '+x.r+(x.count>1?' · '+x.count+' sets':'')+(x.record?' · PR':'')+(x.rir!=null?' · '+x.rir+' RIR':'')+(x.memo?' · '+x.memo:''),row);
          if(x.synced||x.imported){el('small','Read-only · '+(x.synced?'Sheets':'Import'),row,'muted');continue;}
          const edit=disclosure(row,'Edit'),w=field(edit,'Weight','number',x.w),r=field(edit,'Reps','number',x.r);
          w.disabled=x.mode==='bw';w.step='any';w.min=0;r.min=1;w.required=r.required=true;
          function apply(remove){
            const live=Object.values(state.sessions).flatMap(s=>Object.values(s.sets)).find(v=>v.id===x.id);
            if(!live||live.synced||live.at!==x.at)return notify('Entry changed. Reopen History.');
            if(!remove&&(!w.reportValidity()||!r.reportValidity()))return;
            const prev={...live};
            Object.assign(live,remove?{done:false}:{w:+w.value,r:+r.value,record:false});live.at=Date.now();
            const at=live.at;persist();draw();undoAction(remove?'Set removed':'Set updated',()=>{if(!live.synced&&live.at===at)Object.assign(live,prev,{at:Date.now()});});
          }
          button('Save',edit,()=>apply(false));button('Delete',edit,()=>apply(true));
        }
      }
    }
  }draw();
}
function calendar(parent,rows,select){
  const dates=groupRows(rows,x=>x.date),months=[...new Set(rows.map(x=>x.date.slice(0,7)))].sort().reverse();
  if(!months.length)return;
  const month=pick(parent,'Training month',months,months[0],draw),grid=el('div',null,parent,'monthgrid');
  function draw(){
    grid.replaceChildren();
    for(const v of ['M','T','W','T','F','S','S'])el('small',v,grid);
    const start=month.value+'-01';
    for(let i=0;i<(new Date(start+'T12:00:00').getDay()+6)%7;i++)el('span','',grid);
    for(let i=0;i<31;i++){
      const date=offsetDate(start,i);if(!date.startsWith(month.value))break;
      const b=button(String(i+1),grid,()=>select(date),dates.has(date)?'selected':'subtle');
      b.disabled=!dates.has(date);b.setAttribute('aria-label',date+' · '+setCount(dates.get(date)||[])+' sets');
    }
  }draw();
}
function chartCursor(parent,svg,points,position){
  const value=el('p','',parent,'chart-value');
  const cursor=el('input',null,parent);cursor.type='range';cursor.min=0;cursor.max=points.length-1;cursor.value=cursor.max;cursor.setAttribute('aria-label','Select chart date');
  const dot=document.createElementNS(svg.namespaceURI,'circle');dot.setAttribute('r',6);dot.setAttribute('fill','#8edbb2');svg.append(dot);
  cursor.oninput=()=>{
    const p=points[cursor.value],pt=svg.firstChild.points.getItem(+cursor.value);
    dot.setAttribute('cx',pt.x);dot.setAttribute('cy',pt.y);
    value.textContent=displayDate(p.date)+' · '+p.value+' lb';cursor.setAttribute('aria-valuetext',value.textContent);
  };
  svg.onclick=e=>{
    const rect=svg.getBoundingClientRect(),f=(e.clientX-rect.left)/rect.width;
    cursor.value=points.reduce((best,p,i)=>Math.abs(position(p,i)-f)<Math.abs(position(points[best],best)-f)?i:best,0);cursor.oninput();
  };cursor.oninput();
}
function muscle(n){
  const custom=pref('muscles',{})[n];
  if(typeof custom==='string')return custom;
  return [[/squat|leg press|leg extension|lunge/i,'Quads'],[/deadlift|leg curl|hamstring/i,'Posterior chain'],[/bench|chest press|incline|fly/i,'Chest'],[/row|pull|chin/i,'Back'],[/tricep|pushdown/i,'Triceps'],[/curl/i,'Biceps'],[/shoulder|overhead|lateral/i,'Shoulders'],[/calf/i,'Calves']].find(([re])=>re.test(n))?.[1]||'Other';
}
function inRange(d){return !spanDays||d>=daysAgo(spanDays-1);}
function insights(stack){
  const ranges={'1M':30,'3M':90,'6M':180,'1Y':365,All:0};
  tabs(stack,Object.keys(ranges),Object.keys(ranges).find(k=>ranges[k]===spanDays),v=>{spanDays=ranges[v];render();});
  const all=allRecords().map(x=>x.paused?{...x,n:pb}:x),rows=all.filter(x=>inRange(x.date)),names=[...new Set(rows.map(x=>x.n))].sort();
  const panel=card(stack,'Exercise records');
  if(!names.length)el('p','Log a set or widen your range to compare records.',panel);
  else{
    if(!names.includes(selectedLift))selectedLift=names[0];
    pick(panel,'Exercise',names,selectedLift,v=>{selectedLift=v;draw();});
    const box=el('div',null,panel);
    function draw(){
      box.replaceChildren();const sets=rows.filter(x=>x.n===selectedLift),best=sets.slice().sort((a,b)=>b.w-a.w||b.r-a.r)[0];
      el('p','Heaviest logged · '+setWeightLabel(best)+' × '+best.r+' · '+displayDate(best.date),box);
      const records=disclosure(box,'Rep records by weight');
      for(const [w,list] of groupRows(sets,setWeightLabel))el('p',w+' · '+Math.max(...list.map(x=>x.r))+' reps',records);
      chart(box,[...groupRows(sets,x=>x.date)].sort(([a],[b])=>a.localeCompare(b)).map(([date,list])=>({date,value:Math.max(...list.map(v=>+v.w))})));
    }draw();
  }
  const volume=disclosure(stack,'Training volume & consistency');
  for(const n of [7,30]){
    const count=i=>setCount(all.filter(x=>x.date>=daysAgo((i+1)*n-1)&&x.date<=daysAgo(i*n)));
    el('p','Last '+n+' days · '+count(0)+' sets · previous '+n+' days '+count(1),volume);
  }
  el('h3','Last 7 days · primary muscle',volume);
  for(const [m,sets] of groupRows(all.filter(x=>x.date>=daysAgo(6)&&x.date<=localDate()),x=>muscle(x.n)))el('p',m+' · '+setCount(sets)+' sets',volume);
  const info=el('p','',volume);calendar(volume,rows,d=>info.textContent=displayDate(d)+' · '+setCount(rows.filter(x=>x.date===d))+' sets');
}
function comparePhotos(grid,photos,load){
  if(photos.length<2)return;
  const d=disclosure(grid.parentElement,'Compare two photos');grid.before(d);
  const row=el('div',null,d,'photo-pair');
  const labels=photos.map((p,i)=>displayDate(p.date)+' · '+(p.pose||'Photo')+' #'+(i+1));
  for(const i of [1,0]){
    const col=el('div',null,row);
    const s=pick(col,i?'Earlier':'Later',labels,labels[i],draw),box=el('div',null,col);
    function draw(){box.replaceChildren();const img=el('img',null,box);img.alt=s.value;img.hidden=true;load(photos[s.selectedIndex],img,el('p','Loading…',box));}
    d.addEventListener('toggle',()=>{if(d.open)draw();else box.replaceChildren();});
  }
}

function buildDays(inputs){
  const names=[...new Set([...Object.values(DEFAULT_PROGRAM).flatMap(([,list])=>list.map(x=>x.n)),...allRecords().map(x=>x.n),...LIFTS])];
  const choices=el('datalist',null,inputs[0].list.parentElement);choices.id='exercise-suggestions';
  for(const name of names)el('option',null,choices).value=name;
  for(const {d,list,name} of inputs){
    const panel=list.parentElement,advanced=disclosure(panel,'Advanced text editor');advanced.append(list);
    const root=el('div',null,panel);advanced.before(root);
    let lines=[],paused='';
    function sync(){
      list.value=lines.map(v=>v.name.trim()+': '+v.groups.map(t=>t.count+'x'+t.reps).join(', ')).join('\n');
      list.dispatchEvent(new Event('input'));
    }
    function read(){
      try{
        lines=parseDay(list.value,d).map(ex=>{
          const groups=[];
          for(const t of ex.s){if(groups.at(-1)?.reps===t.r)groups.at(-1).count++;else groups.push({count:1,reps:t.r});}
          return {name:ex.n,groups};
        });draw();
      }catch{root.replaceChildren();el('p','Fix the exercise format in Advanced to resume visual editing.',root);}
    }
    function draw(){
      root.replaceChildren();
      const actions=strip(root);
      button(lines.length?'Make rest day':paused?'Restore workout':'Add exercise',actions,()=>{
        if(lines.length){paused=list.value;list.value='';}
        else if(paused){list.value=paused;paused='';}
        else return add();
        list.dispatchEvent(new Event('input'));read();
      });
      const target=pick(actions,'Copy to',['',...WEEK.filter(v=>v!==d)],'',value=>{copy.disabled=!value;});
      target.firstChild.textContent='Select a day';
      const copy=button('Copy day',actions,async()=>{
        if(!target.value)return;
        const other=inputs.find(i=>i.d===target.value);
        if(other.list.value&&!await askConfirm('Replace '+other.d+' in this draft?'))return;
        other.list.value=list.value;other.name.value=name.value;
        other.list.dispatchEvent(new Event('input'));other.list.dispatchEvent(new Event('change'));
        target.value='';copy.disabled=true;
      });
      copy.disabled=true;
      function add(){lines.push({name:'',groups:[{count:3,reps:'8-10'}]});sync();draw();root.querySelectorAll('input[list]').item(lines.length-1)?.focus();}
      lines.forEach((line,i)=>{
        const item=el('div',null,root,'builder'),head=strip(item);
        const input=field(head,'Exercise '+(i+1),'text',line.name);input.setAttribute('list',choices.id);
        input.placeholder='Search or enter a name';
        input.oninput=()=>{line.name=input.value;sync();};
        sortable(item,i,head,(a,b)=>{moveIn(lines,a,b);sync();draw();});
        button('Remove',head,()=>{lines.splice(i,1);sync();draw();});
        const groups=['Chest','Back','Shoulders','Biceps','Triceps','Quads','Posterior chain','Calves','Core','Other'];
        const musclePick=pick(item,'Primary muscle',groups,muscle(line.name),v=>{if(line.name.trim())remember('muscles',{...pref('muscles',{}),[line.name.trim()]:v});});
        const alternative=field(item,'Preferred substitute (optional)','text',pref('alternatives',{})[line.name]||'');
        alternative.setAttribute('list',choices.id);
        alternative.onchange=()=>{if(line.name.trim())remember('alternatives',{...pref('alternatives',{}),[line.name.trim()]:alternative.value.trim()});};
        input.onchange=()=>{musclePick.value=muscle(line.name);alternative.value=pref('alternatives',{})[line.name]||'';};
        line.groups.forEach((g,j)=>{
          const row=strip(item),count=field(row,'Sets','number',g.count),reps=field(row,'Rep range','text',g.reps);
          count.min=1;count.max=99;count.oninput=reps.oninput=()=>{g.count=count.value;g.reps=reps.value;sync();};
          if(line.groups.length>1)button('Remove range',row,()=>{line.groups.splice(j,1);sync();draw();});
        });
        button('+ Rep range',item,()=>{line.groups.push({count:1,reps:'8-10'});sync();draw();},'subtle');
      });
      if(lines.length)button('+ Exercise',root,add,'section-gap');
    }
    list.addEventListener('change',read);read();
  }
}
function finishView(){
  if(page==='Train'){
    const plate=document.querySelector('.plate-panel input');
    if(plate&&selectedPlate){plate.value=selectedPlate;plate.oninput();}
  }
  if(page==='Settings'){
    const stack=$('view').querySelector('.stack');
    const account=card(stack,'Account & preferences');stack.prepend(account);
    const msg=el('p','',account);msg.id='sync-help';
    el('p','Account sync backs up the workspace. Add sets to sheet and Send entry export rows separately. The optional Sheets sync below uses a separate connection.',account,'muted');
    const rest=field(account,'Default rest (seconds)','number',pref('rest',240));rest.min=5;rest.max=1800;
    rest.onchange=()=>{if(rest.value&&rest.reportValidity()){restSeconds=+rest.value;remember('rest',restSeconds);}};
    pick(account,'Haptic feedback',['Off','On'],pref('buzz',false)?'On':'Off',v=>remember('buzz',v==='On'));
    if(!navigator.vibrate)el('small','Vibration is unavailable on this device.',account);
    for(const section of [...stack.children]){
      const h=section.querySelector('h2');if(!h)continue;
      const d=disclosure(stack,h.textContent,section===account||h.textContent==='Workout program');
      h.remove();section.before(d);d.append(section);
    }
  }
  networkLabel();
}
function networkLabel(){
  if(!$('view'))return;
  let line=$('network-line');
  if(!line){
    line=el('div','',null,'network-line');
    line.id='network-line';
    $('view').before(line);
  }
  const last=state?.lastSynced;
  line.textContent=(!navigator.onLine?'Offline · saved on device':$('sync-status')?.textContent||'Local workspace')+(last?' · Last cloud sync '+new Date(last).toLocaleString():'');
  line.hidden=navigator.onLine&&line.textContent.startsWith('Local workspace');
  if($('sync-help'))$('sync-help').textContent=line.textContent;
}
window.addEventListener('online',networkLabel);
window.addEventListener('offline',networkLabel);
window.addEventListener('workspace-status',e=>{
  if(e.detail==='Synced'&&state){state.lastSynced=Date.now();persistRaw(false);}
  networkLabel();
});

let recipeDate='';
function libraryIds(){return recipeUI.saved?pref('bookmarks',[]):Object.keys(state.recipeRatings||{}).filter(stars);}
function saveFilters(){
  const {fit,meals,rated,saved,minStars,f,more}=recipeUI;
  remember('filters',{fit,meals,rated,saved,minStars,f:{...f},more});
}
function recipeInfo(r){
  const minutes=Number(r.minutes||r.total_time_minutes||r.cook_time_minutes)||Number((r.name+' '+(r.total_time||'')).match(/(\d+)[ -]*min/i)?.[1])||0;
  const difficulty=(r.ingredients||[]).length<=6?'Easy':(r.ingredients||[]).length<=12?'Moderate':'Complex';
  return {minutes,difficulty};
}
function filteredRecipes(u){
  const f=pref('kitchen',{}),terms=s=>(s||'').toLowerCase().split(',').map(x=>x.trim()).filter(Boolean);
  const all=[...pref('customRecipes',[]),...u.list];
  return Array.from(new Map(all.map(r=>[r.id,r])).values()).filter(r=>{
    const text=[r.name,...(r.ingredients||[]).map(i=>i.text)].join(' ').toLowerCase();
    const {minutes,difficulty}=recipeInfo(r);
    if(u.saved&&!libraryIds().includes(r.id)||u.rated&&!stars(r.id)||stars(r.id)<u.minStars)return false;
    if(r.custom&&u.f.q&&!text.includes(u.f.q.toLowerCase()))return false;
    if(f.minutes&&(!minutes||minutes>f.minutes)||f.difficulty&&difficulty!==f.difficulty)return false;
    if(f.seafood&&/\b(fish|shellfish|seafood|tilapia|salmon|tuna|shrimp|prawn|cod|crab|lobster|sardine|anchov\w*|oyster|clam|mussel|scallop|trout|haddock)\w*\b/.test(text))return false;
    return !terms(f.exclude).some(t=>text.includes(t))&&terms(f.include).every(t=>text.includes(t));
  });
}
function kitchen(panel,chips,u,redraw){
  const f=pref('kitchen',{});
  const dest=strip(panel),dateInput=field(dest,'Log to','date',recipeDate||localDate());
  dateInput.onchange=()=>{recipeDate=dateInput.value||'';};
  pick(dest,'Meal',meals,mealSlot,v=>mealSlot=v);
  const set=changes=>{remember('kitchen',{...f,...changes});redraw();};
  for(const [k,v] of Object.entries(f))if(v)button((k==='seafood'?'Hide seafood':k+' · '+v)+' ×',chips,()=>set({[k]:''}),'selected');
  for(const k of ['q','food_group','min_rating'])if(u.f[k])button(u.f[k]+' ×',chips,()=>{u.f[k]='';redraw();});
  if(u.more){
    const grid=el('div',null,panel,'field-grid');
    const inc=field(grid,'Include ingredients (comma separated)','text',f.include),exc=field(grid,'Exclude ingredients','text',f.exclude);
    const mins=field(grid,'Max minutes (known times only)','number',f.minutes);mins.min=1;
    const level=pick(grid,'Complexity by ingredient count',['Any','Easy','Moderate','Complex'],f.difficulty||'Any',()=>{});
    const sea=pick(grid,'Seafood',['Show','Hide'],f.seafood?'Hide':'Show',()=>{});
    button('Apply preferences',grid,()=>set({include:inc.value,exclude:exc.value,minutes:+mins.value,difficulty:level.value==='Any'?'':level.value,seafood:sea.value==='Hide'}));
    el('small','Keyword filters may miss ingredients. Check the recipe and labels for allergens.',panel);
  }
  const groceries=disclosure(panel,'Grocery list · '+pref('shopping',[]).length);
  for(const x of pref('shopping',[])){
    const row=strip(groceries);el('span',x.text,row);button('Remove',row,()=>{remember('shopping',pref('shopping',[]).filter(i=>i.id!==x.id));render();});
  }
  const d=disclosure(panel,'Create recipe'),name=field(d,'Name','text',''),n=field(d,'Servings','number',1),minutes=field(d,'Total minutes','number','');
  const inputs={};for(const k of nutrients)inputs[k]=field(d,k+' per serving','number','');
  const ingredients=el('textarea',null,el('label','Ingredients · one per line',d)),steps=el('textarea',null,el('label','Directions',d));
  button('Save recipe',d,()=>{
    if(!name.value.trim()||!(+n.value>0)||!ingredients.value.trim()||Object.values(inputs).some(i=>i.value===''||+i.value<0))return notify('Enter a name, yield, ingredients and nutrition values.');
    const r={id:'custom-'+uid(),custom:true,name:name.value.trim(),minutes:+minutes.value,yield:n.value+' servings',servings:+n.value,ingredients:ingredients.value.trim().split('\n').map(text=>({text})),directions:steps.value,source:'My recipes',description:'Custom recipe',...Object.fromEntries(nutrients.map(k=>[k,+inputs[k].value]))};
    remember('customRecipes',[r,...pref('customRecipes',[])]);remember('bookmarks',[r.id,...pref('bookmarks',[])]);u.saved=true;u.rated=false;u.f.q='';redraw();
  },'primary');
}
function recipeExtras(r,body,size,macros,g,box){
  const {minutes,difficulty}=recipeInfo(r);
  el('small',(minutes?minutes+' min':'Time unavailable')+' · '+difficulty+' by ingredients',body,'muted');
  const saved=pref('bookmarks',[]),has=saved.includes(r.id);
  button(has?'★ Saved':'☆ Save recipe',body,()=>{remember('bookmarks',has?saved.filter(id=>id!==r.id):[...saved,r.id]);drawRecipes(box);},'subtle');
  const summary=el('strong','',body);macros.before(summary);
  size.onchange=()=>{
    summary.textContent='Selected · '+size.value+' serving'+(+size.value===1?'':'s');
    macros.querySelectorAll('dd').forEach((v,i)=>v.textContent=round1(r[nutrients[i]]*+size.value)+(i?'g':''));
  };size.onchange();
  if(g&&recipeUI.fit)button('Use suggested portion · '+portions(r,g)+' serving(s)',body,()=>{size.value=portions(r,g);size.onchange();},'subtle');
}
function scaleText(text,factor){
  if(factor===1)return text;
  const m=text.match(/^(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?)(?=\s|$)/);
  if(!m||/^\s*(?:-|to\b|–)/.test(text.slice(m[0].length)))return factor+' × ('+text+')';
  const number=m[0].split(/\s+/).reduce((s,x)=>{const [a,b=1]=x.split('/');return s+a/b;},0);
  return Math.round(number*factor*100)/100+text.slice(m[0].length);
}
function scaledList(r,items){
  const batch=field(items.parentNode,'Recipe batches','number',1);batch.min=.01;batch.step='any';items.before(batch.parentNode);
  function update(){
    items.replaceChildren();if(!batch.reportValidity()||!(+batch.value>0))return;
    for(const i of r.ingredients||[])el('li',scaleText(i.text,+batch.value)+(i.note?' ('+i.note+')':''),items);
  }batch.onchange=update;update();
  button('Add ingredients to grocery list',items.parentNode,()=>{
    update();if(!items.children.length)return;
    remember('shopping',[...pref('shopping',[]),...Array.from(items.children,v=>({text:v.textContent,id:uid()}))]);render();notify('Grocery list updated');
  });
}

// Dashboard reads do not create session drafts.
function sessionId(iso,code){
  const id=activeSplitId();
  return iso+'_'+code+(id?'_split'+id:'');
}
function mainPage(){
  return ({History:'Train',Recipes:'Body',Measurements:'Progress',Photos:'Progress'})[page]||page;
}
function goTo(next,restore=false){
  const current=page==='Body'?nutritionView:page;
  positions[current]=window.scrollY||0;
  closePhotoWall();
  page=next==='Plan'?'Body':next;
  if(page==='Body')nutritionView=next==='Plan'?'Plan':'Diary';
  if(next==='Train'&&restore){
    const active=activeWorkout();
    if(active){day=active.day;date=active.date;datePicked=false;}
  }
  notify('');render();
  const key=page==='Body'?nutritionView:page;
  window.scrollTo(0,restore?positions[key]||0:0);
}
function sectionNavigation(){
  const sections={
    Train:[['Train','Workout'],['History','History']],
    Body:[['Body','Diary'],['Recipes','Recipes'],['Plan','Plan']],
    Progress:[['Progress','Trends'],['Measurements','Measurements']]
  }[mainPage()];
  if(!sections||page==='Photos')return;
  const bar=el('nav',null,$('view'),'subpages');
  bar.setAttribute('aria-label','Section views');
  for(const [key,label] of sections){
    const active=key===(page==='Body'&&nutritionView==='Plan'?'Plan':page);
    const btn=button(label,bar,()=>goTo(key),active?'selected':'');
    if(active)btn.setAttribute('aria-current','page');
  }
}
function workoutSummary(iso,code){
  const s=state.sessions[sessionId(iso,code)]||{date:iso,day:code,variants:{},sets:{}};
  const plan=sessionPlan(s),layout=s.variants.layout||{};
  let done=0,total=0;
  for(const ex of plan)ex.s.forEach((_,i)=>{total++;if(s.sets[workoutKey(ex,s,i)]?.done)done++;});
  const complete=!!layout.end||total>0&&done===total;
  return {date:iso,day:code,done,total,complete,started:layout.start||0,active:!!layout.start&&!complete,count:plan.length};
}
// A missed day counts once its workout is logged later as a make-up.
function weekSummary(code){
  const iso=weekDate(code),own=workoutSummary(iso,code);
  if(own.done||own.started)return own;
  const made=Object.values(state.sessions)
    .filter(s=>s.day===code&&s.variants.layout?.makeup===iso&&state.sessions[sessionId(s.date,code)]===s)
    .map(s=>workoutSummary(s.date,code)).find(w=>w.done||w.started);
  return made?{...made,madeUp:true}:own;
}
function makeUp(code){
  const missed=weekDate(code);
  date=localDate();day=code;datePicked=false;
  const s=session();
  s.variants.layout={...s.variants.layout,makeup:missed,at:Date.now()};
  persist();goTo('Train');
}
function activeWorkout(){
  const today=localDate();
  return days.filter(code=>state.sessions[sessionId(today,code)]).map(code=>workoutSummary(today,code))
    .filter(w=>w.active).sort((a,b)=>b.started-a.started)[0];
}
function chooseLanding(){
  const work=activeWorkout();
  page=work?'Train':'Home';
  if(work){day=work.day;date=work.date;datePicked=false;}
}
function greeting(){return window.trainingFirstName?'Welcome back, '+window.trainingFirstName:'Today';}
function openWorkout(w,start=false){
  date=w.date;day=w.day;datePicked=date!==localDate();
  if(start){
    const layout=session().variants.layout||={};
    layout.start=layout.at=Date.now();layout.end=0;persist();
  }
  goTo('Train');
}
function todayPage(){
  const now=new Date(),today=localDate(now),code=WEEK[(now.getDay()+6)%7];
  const header=el('div',null,$('view'),'today-header');
  el('h1',greeting(),header).id='welcome-name';
  el('p',now.toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric'}),header,'muted');
  const grid=el('div',null,$('view'),'today-grid');
  const loggedToday=days.filter(d=>state.sessions[sessionId(today,d)]).map(d=>workoutSummary(today,d)).filter(w=>w.complete||w.done);
  const training=card(grid,null,'today-training'),work=activeWorkout()||(P[code]?workoutSummary(today,code):loggedToday[0]);
  el('p','TODAY’S WORKOUT',training,'eyebrow');
  if(work){
    el('h2',P[work.day][0],training);
    el('p',work.count+' exercises · '+work.done+' / '+work.total+' sets',training,'muted');
    const track=el('div',null,training,'progress-track');
    el('i',null,track).style.width=(work.total?work.done/work.total*100:0)+'%';
    button(work.complete?'Review workout':work.active||work.done?'Resume workout':'Start workout',training,()=>openWorkout(work,!work.started&&!work.complete),'primary wide');
  }else if(days.length){
    el('h2','Rest day',training);
    const i=WEEK.indexOf(code);
    for(let n=1;n<=7;n++){
      const next=WEEK[(i+n)%7];if(!P[next])continue;
      el('p','Next up · '+dayNames[next]+' · '+P[next][0],training,'muted');break;
    }
    button('View workouts',training,()=>goTo('Train',true),'wide section-gap');
  }else{
    el('h2','Set up your split',training);
    button('Open workout builder',training,()=>{goTo('Settings');document.querySelector('.split-tabs')?.scrollIntoView({block:'center'});},'primary wide section-gap');
  }
  const diary=card(grid,'Daily nutrition','today-food'),entry=state.body[today]||{},goals=dailyMacroGoals();
  for(const [i,key] of nutrients.entries()){
    const line=el('div',null,diary,'today-nutrient'),amount=entry[key]??0,goal=goals?.[key];
    el('span',['Calories','Protein','Carbs','Fat'][i],line);
    if(goal>0){
      const track=el('div',null,line,'progress-track');
      el('i',null,track).style.width=Math.min(100,amount/goal*100)+'%';
    }else el('span','',line);
    el('strong',round1(amount)+(goal>0?' / '+goal:'')+(i?' g':' kcal'),line);
  }
  const actions=strip(diary);
  button('Add food',actions,()=>{
    bodyDate='';goTo('Body');
    $('quick-food')?.scrollIntoView({block:'start'});
    $('quick-food')?.querySelector('input[type=search]')?.focus({preventScroll:true});
  },'primary');
  button('View diary',actions,()=>{bodyDate='';goTo('Body');});
  const weekly=card(grid,'This week','today-week');
  const week=WEEK.map(d=>P[d]?weekSummary(d):null);
  const finished=week.filter(w=>w?.complete).length;
  el('p',days.length?finished+' of '+days.length+' workouts complete · '+Math.round(100*finished/days.length)+'%':'No training days scheduled',weekly,'muted');
  const calendarRow=el('div',null,weekly,'today-calendar');
  WEEK.forEach((d,i)=>{
    const w=week[i],iso=weekDate(d),status=!w?'Rest':w.complete?'Complete':w.active||w.done?'In progress':iso<today?'Not logged':'Scheduled';
    const b=button('',calendarRow,()=>{if(w)openWorkout(w);},w?.complete?'week-done':'');
    b.disabled=!w;
    if(d===code)b.setAttribute('aria-current','date');
    b.title=dayNames[d]+' · '+(w?P[d][0]+' · ':'')+status+(w?.madeUp?' (made up '+displayDate(w.date)+')':'');
    b.setAttribute('aria-label',b.title);
    el('small',d.slice(0,2),b);el('strong',String(+iso.slice(-2)),b);
    el('span',!w?'–':w.complete?'✓':w.active||w.done?'◐':iso<today?'·':'○',b);
  });
  const missed=WEEK.filter((d,i)=>{const w=week[i];return w&&!w.complete&&!w.done&&!w.started&&weekDate(d)<today;});
  if(missed.length){
    const row=strip(weekly);
    for(const d of missed)button('Make up '+d+' · '+P[d][0],row,()=>makeUp(d));
  }
  const weight=card(grid,'Bodyweight','today-weight');
  const points=Object.entries(measurementHistory()).filter(([d,v])=>d<=today&&v.weight>0).sort(([a],[b])=>a.localeCompare(b)).map(([date,v])=>({date,value:+v.weight}));
  const last=points.at(-1);
  if(last){
    el('strong',last.value+' lb',weight,'today-value');
    el('small','Latest · '+displayDate(last.date),weight,'muted');
    const recent=points.filter(p=>p.date>=daysAgo(6));
    el('p',recent.length?'7-day average · '+round1(recent.reduce((s,p)=>s+p.value,0)/recent.length)+' lb ('+recent.length+' logged)':'No weigh-ins in the last 7 days',weight,'muted');
    if(points.length>1)weightSparkline(weight,points.slice(-30));
  }else el('p','Log a weigh-in to see your trend.',weight,'muted');
  button('Measurements',weight,()=>{bodyDate='';goTo('Measurements');},'subtle');
  const recent=card(grid,'Recent achievements','today-records');
  const rows=allRecords().filter(x=>x.date<=today).sort((a,b)=>b.date.localeCompare(a.date)||(b.loggedAt||0)-(a.loggedAt||0));
  const records=rows.filter(x=>x.record).slice(0,3);
  for(const x of records)el('p','PR · '+x.n+' · '+setWeightLabel(x)+' × '+x.r+' · '+displayDate(x.date),recent);
  const logged=new Set(rows.map(x=>x.date)).size;
  el('p',logged?logged+' training '+(logged===1?'day':'days')+' logged · '+setCount(rows)+' sets':'Your first logged session will appear here.',recent,'muted');
  button('View history',recent,()=>goTo('History'),'subtle');
}
function weightSparkline(parent,points){
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),line=document.createElementNS(ns,'polyline');
  const values=points.map(p=>p.value),lo=Math.min(...values),hi=Math.max(...values);
  svg.setAttribute('viewBox','0 0 280 46');svg.setAttribute('role','img');
  svg.setAttribute('aria-label','Last '+points.length+' weigh-ins, from '+values[0]+' to '+values.at(-1)+' pounds');
  line.setAttribute('points',values.map((v,i)=>(3+274*i/(values.length-1))+','+(hi===lo?23:41-36*(v-lo)/(hi-lo))).join(' '));
  svg.append(line);parent.append(svg);
}
