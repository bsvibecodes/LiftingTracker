const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
class Element{
 constructor(tag){Object.assign(this,{tag,children:[],style:{},dataset:{},classList:{toggle(){},add(){},remove(){}},validity:{valid:true},value:'',textContent:'',className:''})}
 append(...args){for(const a of args){a.remove();this.children.push(a);a.parentElement=a.parentNode=this}}
 remove(){if(this.parentNode)this.parentNode.children=this.parentNode.children.filter(x=>x!==this)}
 before(n){this.parentNode.append(n)}
 prepend(n){this.append(n)}
 replaceChildren(...args){this.children=[];this.append(...args)}
 setAttribute(k,v){this[k]=String(v)}
 removeAttribute(k){delete this[k]}
 addEventListener(k,fn){this['on'+k] ||=fn}
 dispatchEvent(){}
 focus(){}
 reportValidity(){return true}
 get firstChild(){return this.children[0]}
 get lastChild(){return this.children.at(-1)}
 get all(){return this.children.flatMap(x=>[x,...x.all])}
 querySelectorAll(q){return this.all.filter(x=>x.tag===q||x.className.split(' ').includes(q.slice(1))&&q.startsWith('.')||'#'+x.id===q)}
 querySelector(q){return this.querySelectorAll(q)[0]||null}
}
const root=new Element('body'),document={body:root,createElement:t=>new Element(t),createElementNS:(n,t)=>new Element(t),getElementById:id=>root.querySelector('#'+id),querySelector:q=>root.querySelector(q),addEventListener(){}};
for(const id of ['main','view','navigation','notice','crumb','sync-status']){const e=new Element('div');e.id=id;root.append(e)}
const ctx=vm.createContext({document,assert,console,crypto,Date,Event,structuredClone,URLSearchParams,setInterval(){},setTimeout(){},clearTimeout(){},navigator:{},window:{addEventListener(){},scrollTo(){}},localStorage:{getItem(){return null}}});
for(const f of ['data.js','recipes.js','workspace.js','app.js'])vm.runInContext(fs.readFileSync('public/'+f,'utf8').replace(/\nstart\(\);\s*$/,''),ctx,{filename:f});
vm.runInContext(`
state=emptyState();persist=()=>{};loadPicker=loadGoogle=loadPantry=async()=>{};armAlarm=()=>{};initExtras();
render();
state.program=structuredClone(DEFAULT_PROGRAM);day='Mon';render();
const findButton=label=>$('view').querySelectorAll('button').find(b=>b.textContent===label);
const row1=$('view').querySelector('.set-row');
row1.querySelectorAll('input')[0].value='100';row1.querySelectorAll('input')[1].value='5';row1.querySelector('button').onclick();
assert.equal(allRecords()[0].r,5);assert.ok($('rest-dock'));timerEnd=0;
page='History';render();assert.ok(findButton('Delete'));findButton('Delete').onclick();assert.equal(allRecords().length,0);$('notice').querySelector('button').onclick();assert.equal(allRecords().length,1);
page='Body';render();const dataInput=$('view').querySelector('.field-grid').querySelector('input');dataInput.value='150';dataInput.onchange();assert.equal(state.body[localDate()].weight,150);
findButton('Measurements').onclick();findButton('Diary').onclick();
page='Progress';render();assert.ok(findButton('1M'));findButton('1M').onclick();
page='Settings';render();assert.ok(findButton('Copy day'));
page='Recipes';recipeUI.key=recipeKey();recipeUI.list=[{name:'Soup',ingredients:[{text:'1 cup water'}],id:'s',calories:100,protein:2,carbs:7,fat:1}];render();
assert.ok(findButton('Log portion'));findButton('Log portion').onclick();assert.equal(state.body[localDate()].calories,100);assert.equal(state.body[localDate()].weight,150);
navigator.onLine=true;
for(let i=0;i<5;i++)for(const name of pages){page=name;render();networkLabel();}
assert.equal(document.body.querySelectorAll('.network-line').length,1);
assert.equal($('network-line').textContent,'Local workspace');
page='Settings';render();assert.equal($('network-line').hidden,true);
page='Train';render();assert.equal($('network-line').hidden,false);
page='Settings';render();navigator.onLine=false;networkLabel();assert.equal($('network-line').hidden,false);assert.ok($('network-line').textContent.startsWith('Offline'));
assert.equal(document.body.querySelectorAll('.network-line').length,1);
console.log('PASS six-view rendering and interaction smoke test with DOM doubles');
`,ctx)
