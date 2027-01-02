'use strict';
const recipeUI={fit:true,meals:4,rated:false,minStars:0,more:false,f:{q:'',category:'',food_group:'',min_rating:'',sort:'fit'},list:[],total:0,offset:0,key:null,run:0};
const RECIPE_API='https://myplate.food/api/v1/recipes',RECIPE_PAGE=6;
// Held in memory only: the free API does not allow copying its catalog into storage.
const recipeCache=new Map();
function mealGoal(){
  const g=dailyMacroGoals();
  return g&&Object.fromEntries(Object.entries(g).map(([k,v])=>[k,Math.round(v/recipeUI.meals)]));
}
const portions=(r,g)=>g?Math.max(1,Math.min(4,Math.round(g.calories/Math.max(r.calories,1)))):1;
const fitGap=(r,g)=>['calories','protein','carbs','fat'].reduce((s,k,i)=>s+[2,3,1,1][i]*Math.abs(r[k]*portions(r,g)-g[k])/Math.max(g[k],1),0);
const stars=id=>state.recipeRatings?.[id]?.stars||0;
function recipeParams(){
  const u=recipeUI,g=mealGoal(),p=new URLSearchParams({limit:RECIPE_PAGE,offset:u.offset});
  for(const k of ['q','category','food_group','min_rating'])if(u.f[k])p.set(k,u.f[k]);
  if(u.fit&&g){p.set('max_calories',Math.round(g.calories*1.15));if(!u.f.food_group)p.set('food_group','protein-foods');}
  return p.toString();
}
const recipeKey=()=>recipeUI.rated?'rated:'+Object.keys(state.recipeRatings||{}).filter(stars).join():recipeParams();
async function recipeJSON(url){
  if(!recipeCache.has(url)){
    const res=await fetch(url);
    if(!res.ok)throw Error(res.status===429?'The free recipe limit was reached. Wait a minute and try again. If it still shows, today’s limit is used up.':'The recipe service did not respond. Try again.');
    recipeCache.set(url,await res.json());
  }
  return recipeCache.get(url);
}
async function recipeDetail(slug){
  const d=await recipeJSON(RECIPE_API+'/'+encodeURIComponent(slug));
  const n=key=>Math.round(d.nutrition?.find(v=>v.key===key)?.amount||0);
  return {...d,id:d.slug,calories:n('total_calories'),protein:n('protein'),carbs:n('carbohydrates'),fat:n('total_fat')};
}
async function loadRecipes(box,append){
  const u=recipeUI,run=++u.run;
  if(!append)u.offset=0;
  const key=recipeKey();
  if(!append)box.replaceChildren(el('p','Finding recipes…',null,'inline-status'));
  try{
    let slugs,total;
    if(u.rated){slugs=Object.keys(state.recipeRatings||{}).filter(stars).slice(0,RECIPE_PAGE);total=slugs.length;}
    else{const data=await recipeJSON(RECIPE_API+'?'+recipeParams());slugs=data.results.map(r=>r.slug);total=data.total;}
    const results=await Promise.allSettled(slugs.map(recipeDetail));
    if(run!==u.run)return;
    const found=results.filter(r=>r.status==='fulfilled').map(r=>r.value),failed=results.find(r=>r.status==='rejected');
    if(failed&&!found.length)throw failed.reason;
    u.list=append?[...u.list,...found]:found;u.total=total;u.key=failed?null:key;
    drawRecipes(box);
    if(failed)el('p',failed.reason.message,box,'card');
  }catch(e){if(run===u.run){u.key=null;box.replaceChildren(el('p',e.message,null,'card'));}}
}
function drawRecipes(box){
  const u=recipeUI,g=mealGoal();box.replaceChildren();
  const list=u.list.filter(r=>stars(r.id)>=u.minStars);
  if(u.f.sort==='fit'&&g)list.sort((a,b)=>fitGap(a,g)-fitGap(b,g));
  if(u.f.sort==='protein')list.sort((a,b)=>b.protein-a.protein);
  if(u.f.sort==='rating')list.sort((a,b)=>b.rating.value-a.rating.value);
  if(!list.length)el('p',u.rated?'No rated recipes match.':'No recipes match. Uncheck “Fits my macros” or clear a filter.',box,'card');
  const grid=el('div',null,box,'recipe-grid');
  for(const r of list){
    const c=el('article',null,grid,'recipe');
    const img=el('img',null,c);img.src=r.image_url;img.alt=r.name;img.loading='lazy';
    const body=el('div',null,c,'recipe-body');
    el('h3',r.name,body);
    el('p',[r.yield,r.serving_size&&'serving: '+r.serving_size,r.rating?.value&&'USDA site rating '+r.rating.value.toFixed(1)+'/5'].filter(Boolean).join(', '),body,'recipe-meta');
    el('p',r.description,body,'recipe-about');
    const macros=el('dl',null,body);
    for(const [k,label,unit] of [['calories','kcal',''],['protein','Protein','g'],['carbs','Carbs','g'],['fat','Fat','g']]){
      const d=el('div',null,macros);el('dt',label,d);el('dd',r[k]+unit,d);
    }
    if(g){const n=portions(r,g);el('p',n+(n>1?' servings':' serving')+' for one meal: '+r.calories*n+' kcal, '+r.protein*n+' g protein',body,'recipe-meta');}
    const more=el('details',null,body);el('summary','View recipe',more);
    const items=el('ul',null,more);
    for(const i of r.ingredients||[])el('li',i.text+(i.note?' ('+i.note+')':''),items);
    el('p',r.directions,more);el('p',r.source,more,'recipe-meta');
    const rate=el('div',null,body,'recipe-stars');
    for(let n=1;n<=5;n++){
      const b=button(n<=stars(r.id)?'★':'☆',rate,()=>{
        (state.recipeRatings||={})[r.id]={stars:stars(r.id)===n?0:n,at:Date.now()};
        persist();drawRecipes(box);
      });
      b.setAttribute('aria-label','Rate '+n+' of 5');
    }
  }
  if(!u.rated&&u.offset+RECIPE_PAGE<u.total)button('Show more',box,()=>{u.offset+=RECIPE_PAGE;loadRecipes(box,true);},'section-gap');
  const credit=el('a','USDA MyPlate Kitchen recipes via myplate.food. Macros are estimates.',box,'recipe-credit');credit.href='https://myplate.food/recipes';credit.target='_blank';credit.rel='noopener';
}
function recipesPage(){
  const u=recipeUI,g=mealGoal();
  hero('EAT FOR YOUR PLAN','Recipes','USDA recipes, matched to your macros.');
  const panel=card($('view'),null,'recipe-filters'),results=el('div',null,$('view'));
  const reload=()=>loadRecipes(results),redraw=()=>render();
  const search=el('form',null,panel,'recipe-search');
  const q=el('input',null,search);q.type='search';q.placeholder='Search recipes';q.value=u.f.q;q.setAttribute('aria-label','Search recipes');
  el('button','Search',search,'primary');
  search.onsubmit=e=>{e.preventDefault();u.f.q=q.value.trim();u.rated=false;reload();};
  const chips=el('div',null,panel,'recipe-chips');
  const chip=(label,on,toggle)=>{const b=button(label,chips,()=>{toggle(!on);redraw();},on?'on':'');b.setAttribute('aria-pressed',on);return b;};
  chip('Fits my macros',u.fit&&!!g,v=>u.fit=v).disabled=!g;
  for(const [label,k,v] of [['High protein','sort','protein'],['Main dish','category','Main dish'],['Salad','category','Salad'],['Soup','category','Soup']])
    chip(label,u.f[k]===v,on=>u.f[k]=on?v:k==='sort'?'fit':'');
  chip('My rated',u.rated,v=>u.rated=v);
  button(u.more?'Fewer filters':'More filters',chips,()=>{u.more=!u.more;redraw();});
  if(u.more){
    const grid=el('div',null,panel,'field-grid');
    const select=(label,value,options,set)=>{
      const wrap=el('label',label,grid),s=el('select',null,wrap);
      for(const [v,t] of options){const o=el('option',t,s);o.value=v;}
      s.value=value;s.onchange=()=>{set(s.value);redraw();};
    };
    select('Food group',u.f.food_group,[['','Any'],['protein-foods','Protein'],['vegetables','Vegetables'],['grains','Grains'],['fruits','Fruit'],['dairy','Dairy']],v=>u.f.food_group=v);
    select('Recipe rating',u.f.min_rating,[['','Any'],['3','3+'],['4','4+']],v=>u.f.min_rating=v);
    select('Sort by',u.f.sort,[['fit','Best macro fit'],['protein','Most protein'],['rating','Top rated']],v=>u.f.sort=v);
    select('Your rating',String(u.minStars),[['0','Any'],['3','3+ stars'],['4','4+ stars'],['5','5 stars']],v=>u.minStars=+v);
    select('Meals per day',String(u.meals),[3,4,5,6].map(n=>[String(n),String(n)]),v=>u.meals=+v);
  }
  el('p',g?'Per meal target: '+g.calories+' kcal, '+g.protein+' g protein, '+g.carbs+' g carbs, '+g.fat+' g fat.':'Set up your calorie plan on the Body tab to match recipes to your macros.',panel,'recipe-meta');
  if(u.key===recipeKey())drawRecipes(results);else reload();
}
