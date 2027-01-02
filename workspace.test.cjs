// Run after node build.cjs. Uses isolated storage and no network.
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const sandbox=vm.createContext({assert,console,structuredClone,Date,crypto,URLSearchParams,
  window:{addEventListener(){},scrollTo(){}},document:{addEventListener(){},getElementById(){return null;}},
  setInterval(){},navigator:{},localStorage:{getItem(){return null;}}});
for(const file of ['data.js','recipes.js','workspace.js','app.js']){
  const code=fs.readFileSync('public/'+file,'utf8').replace(/\nstart\(\);\s*$/,'');
  vm.runInContext(code,sandbox,{filename:file});
}
const queue=[];
function test(name,src){
  queue.push(async()=>{await vm.runInContext('(async()=>{'+src+'})()',sandbox);console.log('PASS',name);});
}
vm.runInContext("let originalNotify=notify,undo;persist=()=>{};render=()=>{};notify=()=>{};undoAction=(s,f)=>undo=f;state=emptyState();initExtras();",sandbox);
test('manual totals survive add, edit, undo and removal',`
  const d='2026-12-31';
  state.body[d]={weight:100,calories:220,measurements:{arm:10}};
  const added=diaryChange(d,[{meal:'Lunch',calories:120,protein:12}]);
  assert.equal(added.calories,340);
  const id=added.foods[0].id;
  assert.equal(diaryChange(d,[{meal:'Lunch',calories:80,protein:9}],id).calories,300);
  undo();assert.equal(state.body[d].protein,12);
  assert.equal(retainDiary(d,{calories:20}),false);
  const next=diaryChange(d,[],id);
  assert.equal(next.calories,220);assert.equal(next.weight,100);assert.equal(next.measurements.arm,10);
  assert.equal(offsetDate(d,1),'2027-01-01');
`);
test('recipe portions, saved preferences and exclusions',`
  recipeDate='2027-01-01';mealSlot='Dinner';
  const r={name:'Bean soup',calories:201,protein:12,carbs:25,fat:5,id:'a'};
  const entry=logRecipe(r,1.5);
  assert.equal(entry.calories,301.5);assert.equal(entry.foods[0].meal,'Dinner');
  remember('kitchen',{seafood:true});
  assert.equal(filteredRecipes({...recipeUI,list:[r,{...r,id:'b',name:'Tuna'}]}).length,1);
  assert.equal(scaleText('1 1/2 cups beans',2),'3 cups beans');
  assert.equal(scaleText('2-3 onions',2),'2 × (2-3 onions)');
  assert.equal(JSON.parse(JSON.stringify(window.workspace.export())).preferences.kitchen.value.seafood,true);
`);
test('mixed rep ranges, reordering, prior sets and draft copy',`
  const exercises=parseDay('Flat bench: 1x2-4, 2x5-7\\nCurl: 2x8','Mon');
  assert.equal(exercises[0].s.length,3);
  state.program={Mon:['Push',exercises]};applyProgram();
  day='Mon';date='2026-12-28';const s=session();
  s.variants.layout={order:['plan:Curl','plan:Flat bench'],counts:{'plan:Curl':3}};
  assert.equal(sessionPlan(s)[0].s.length,3);assert.equal(exercises[1].s.length,2);
  s.sets['Curl|0']={id:'aa',n:'Curl',done:true,w:15,r:10};
  const past=priorSets('Curl','lb','2027-01-01');
  assert.equal(past.length,1);
  askText=async()=>'01/04/2027';await copyWorkout(past);
  assert.equal(sessionPlan(session())[0].s[0].copyReps,10);
  assert.equal(allRecords().length,1);
  assert.equal(planText(exercises),'Flat bench: 1x2-4, 2x5-7\\nCurl: 2x8');
`);
test('recipe and workout records persist in account export',`
  const saved=JSON.parse(JSON.stringify(window.workspace.export()));
  state=emptyState();persistRaw=()=>{};captureCloudChanges=()=>{};window.workspace.merge(saved);
  assert.equal(state.body['2027-01-01'].foods[0].meal,'Dinner');
  assert.equal(state.sessions['2026-12-28_Mon'].variants.layout.order[0],'plan:Curl');
  assert.equal(pref('kitchen',{}).seafood,true);
`);

test('barcode reader accepts a retail code and rejects an invalid check digit',`
  const left=['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
  const invert=s=>[...s].map(bit=>bit==='1'?'0':'1').join('');
  function row(code,pattern){
    const n=pattern.length;
    const bits='000000000101'+[...code.slice(-2*n,-n)].map((d,i)=>pattern[i]==='L'?left[d]:invert([...left[d]].reverse().join(''))).join('')+'01010'+[...code.slice(-n)].map(d=>invert(left[d])).join('')+'101000000000';
    return [...bits].map(bit=>bit.repeat(3)).join('');
  }
  assert.equal(retailRow(row('4006381333931','LGLLGG')),'4006381333931');
  assert.equal(retailRow(row('4006381333930','LGLLGG')),'');
  assert.equal(retailRow(row('96385074','LLLL')),'96385074');
  assert.equal(retailRow(row('0036000291452','LLLLLL')),'0036000291452');
  assert.equal(retailRow('0'.repeat(256)),'');
`);
test('native camera uses rear-facing image capture and removes cancelled input',`
  let clicked=false,removed=false,cancelled=false;
  const input={setAttribute(k,v){this[k]=v},click(){clicked=true},remove(){removed=true}};
  document.body={append(){}};
  document.createElement=()=>input;
  phoneCapture({cancel:()=>cancelled=true});
  assert.equal(input.capture,'environment');assert.equal(input.accept,'image/*');
  assert.ok(clicked&&input.hidden);input.oncancel();assert.ok(removed&&cancelled);
`);

test('cancelled photo notice expires after three seconds without clearing a newer scan',`
  const notice={};let timer;
  document.getElementById=()=>notice;
  globalThis.clearTimeout=()=>{};
  globalThis.setTimeout=(fn,ms)=>{timer={fn,ms};return timer;};
  notify=originalNotify;
  const job=scan={when:localDate()};
  cancelMealPhoto(job);
  assert.equal(scan,null);assert.equal(notice.textContent,'Macros unchanged.');
  assert.equal(timer.ms,3000);
  const next=scan={when:localDate()};
  timer.fn();assert.equal(notice.textContent,'');assert.equal(scan,next);
  notify('Other notice');assert.equal(timer.ms,5000);
`);
test('a missed day made up later counts for that week',`
  state=emptyState();state.program=structuredClone(DEFAULT_PROGRAM);applyProgram();
  const missed=weekDate('Mon');
  goTo=()=>{};makeUp('Mon');
  assert.equal(weekSummary('Mon').madeUp,undefined);
  const s=session(),ex=sessionPlan(s)[0];
  s.sets[workoutKey(ex,s,0)]={id:'m',n:ex.n,done:true,w:100,r:5};
  const w=weekSummary('Mon');
  if(localDate()!==missed){assert.equal(w.madeUp,true);assert.equal(w.date,localDate());}
  assert.equal(w.done,1);
`);

(async()=>{for(const run of queue)await run();})().catch(e=>{console.error(e);process.exit(1);});
