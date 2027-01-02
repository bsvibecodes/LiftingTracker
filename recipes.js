'use strict';
const recipeUI={fit:true,meals:4,rated:false,minStars:0,more:false,f:{q:'',category:'',food_group:'',min_rating:'',sort:'fit'},list:[],total:0,offset:0,key:null,run:0};
const RECIPE_API='https://myplate.food/api/v1/recipes',RECIPE_PAGE=12;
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
const recipeKey=()=>recipeUI.saved?'saved:'+libraryIds().join():recipeUI.rated?'rated:'+Object.keys(state.recipeRatings||{}).filter(stars).join():recipeParams();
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
const MEALDB='https://www.themealdb.com/api/json/v1/1/';
function mealRecipe(m){
  const ingredients=[];
  for(let i=1;i<=20;i++){const name=m['strIngredient'+i]?.trim();if(name)ingredients.push({text:((m['strMeasure'+i]||'').trim()+' '+name).trim()});}
  return {id:'mdb-'+m.idMeal,name:m.strMeal,image_url:m.strMealThumb,description:[m.strArea,m.strCategory].filter(Boolean).join(' '),category:m.strCategory,ingredients,directions:m.strInstructions,source:'TheMealDB'};
}
// keywords | kcal, protein, carbs, fat per 100 g | grams per cup | grams per item. First match wins, so specific names come first.
const FOOD_TABLE=`water,salt,black pepper,white pepper,peppercorn,bay lea,cumin,paprika,turmeric,oregano,thyme,rosemary,parsley,coriander,cilantro,basil,mint,dill,nutmeg,cinnamon,clove,cayenne,chilli powder,chili powder,curry powder,garam masala,allspice,vinegar,baking,yeast,food colour|0,0,0,0|0|0
stock,broth,bouillon|7,1,1,0|240|10
coconut milk,coconut cream|200,2,4,21|240|400
peanut butter|590,25,20,50|258|30
butternut|45,1,12,0|140|900
eggplant,aubergine|25,1,6,0|82|450
green bean,french bean|31,2,7,0|110|5
bell pepper,red pepper,green pepper,yellow pepper|26,1,6,0|150|120
chicken thigh|180,18,0,11|140|110
chicken breast|120,23,0,3|140|175
chicken leg,drumstick,chicken wing|190,18,0,13|140|100
chicken|170,20,0,10|140|1200
ground turkey,turkey|150,20,0,8|140|500
ground beef,minced beef,beef mince,mince|250,18,0,20|225|500
steak,sirloin,beef|190,21,0,12|140|250
bacon,pancetta|400,14,1,38|150|25
sausage,chorizo|300,14,3,26|140|75
ham|145,21,2,6|140|30
pork|210,19,0,14|140|150
lamb|250,18,0,20|140|150
prawn,shrimp|85,20,0,1|145|12
salmon|208,20,0,13|140|150
tuna|116,26,0,1|150|140
cod,haddock,white fish,tilapia,fish fillet|90,20,0,1|140|150
egg white|52,11,1,0|240|33
egg|143,13,1,10|240|50
tofu|120,13,2,7|250|400
lentil|350,25,60,1|190|0
chickpea,bean|120,7,21,1|180|400
parmesan|420,38,4,29|100|20
mozzarella|280,28,3,17|115|125
cheddar,cheese|400,25,2,33|115|30
greek yogurt,greek yoghurt|73,10,4,2|245|170
yogurt,yoghurt|61,4,5,3|245|170
sour cream,creme fraiche|200,3,4,19|230|30
cream|340,2,3,36|240|30
milk|60,3,5,3|245|240
butter,ghee|720,1,0,81|227|14
oil|884,0,0,100|218|14
mayonnaise|680,1,1,75|220|15
rice|360,7,79,1|185|0
spaghetti,pasta,penne,macaroni,noodle,linguine,fettuccine|370,13,75,2|100|0
flour,cornstarch,corn starch|364,10,76,1|125|0
breadcrumb,panko|390,13,72,5|110|0
tortilla,wrap,pitta,pita|310,8,50,8|0|60
bread,bun,roll|265,9,49,3|45|50
oat|380,13,68,7|90|0
sweet potato|86,2,20,0|135|200
potato|77,2,17,0|150|200
onion,shallot,leek,scallion|40,1,9,0|160|110
garlic|149,6,33,0|135|4
ginger|80,2,18,1|96|10
tomato puree,tomato paste|82,4,19,0|260|16
tomato|20,1,4,0|180|120
carrot|41,1,10,0|128|60
mushroom|22,3,3,0|96|18
spinach,lettuce,kale,cabbage,greens|25,2,4,0|60|200
broccoli,cauliflower,zucchini,courgette,celery,cucumber,pea,chilli,chili,pepper|35,2,7,0|120|60
corn|90,3,19,1|160|100
avocado|160,2,9,15|150|150
almond,cashew,peanut,walnut,nut,sesame seed|590,20,22,50|140|5
honey,syrup|310,0,80,0|320|20
sugar|387,0,100,0|200|4
soy sauce,fish sauce,oyster sauce|60,7,8,0|255|18
sauce,salsa,paste,ketchup,mustard|100,2,15,4|250|17
lemon,lime|30,1,9,0|240|60
wine|83,0,3,0|240|150`.split('\n').map(line=>{
  const [words,macros,cup,each]=line.split('|');
  return {match:new RegExp('\\b(?:'+words.replace(/,/g,'|')+')(?:s|es)?\\b'+(words.startsWith('water')?'':''),'i'),macros:macros.split(',').map(Number),cup:+cup,each:+each};
});
const UNIT_GRAMS={kg:1000,g:1,gram:1,grams:1,lb:454,lbs:454,pound:454,pounds:454,oz:28,ounce:28,ounces:28,ml:1,l:1000,litre:1000,liter:1000,pint:475,can:400,tin:400};
const CUP_PARTS={cup:1,cups:1,tbsp:1/16,tbs:1/16,tblsp:1/16,tablespoon:1/16,tablespoons:1/16,tsp:1/48,teaspoon:1/48,teaspoons:1/48};
function ingredientGrams(text,food){
  const t=text.toLowerCase().replace(/½/g,' 1/2').replace(/¼/g,' 1/4').replace(/¾/g,' 3/4').trim();
  const m=/^(\d+\s+\d+\/\d+|\d+\/\d+|\d*\.?\d+)(?:\s*-\s*\d+)?\s*([a-z]*)/.exec(t);
  if(!m){
    if(/pinch|dash|sprinkl|garnish|taste/.test(t))return 2;
    if(/fry|drizzle|splash/.test(t))return 28;
    return food.each||food.cup/4||30;
  }
  const amount=m[1].split(/\s+/).reduce((sum,part)=>{const [a,b]=part.split('/');return sum+(b?a/b:+a);},0),unit=m[2];
  if(UNIT_GRAMS[unit])return amount*UNIT_GRAMS[unit];
  if(CUP_PARTS[unit])return amount*CUP_PARTS[unit]*(food.cup||200);
  return amount*(food.each||30);
}
// Returns null when too much of the recipe is unrecognised to give a useful number.
function calculateRecipe(recipe){
  const total=[0,0,0,0];let known=0,meat=0,starch=0;
  for(const {text} of recipe.ingredients){
    const food=FOOD_TABLE.find(f=>f.match.test(text));
    if(!food)continue;
    known++;
    const grams=ingredientGrams(text,food);
    food.macros.forEach((v,i)=>total[i]+=v*grams/100);
    if(food.macros[1]>=14&&food.macros[2]<=5&&food.macros[3]<=25)meat+=grams;
    if(food.macros[2]>=60&&food.macros[1]>=7)starch+=grams;
  }
  if(!known||known<recipe.ingredients.length*.75)return null;
  const servings=recipe.servings||Math.max(1,Math.min(12,Math.round(meat>=200?meat/170:starch>=150?starch/80:4)));
  const [calories,protein,carbs,fat]=total.map(v=>Math.round(v/servings));
  return calories?{...recipe,yield:servings+' Servings',calories,protein,carbs,fat}:null;
}
async function mealRecipes(){
  const u=recipeUI,f=u.f,g=mealGoal(),page=u.offset/RECIPE_PAGE;
  let meals;
  if(u.rated||u.saved){
    const ids=libraryIds().filter(id=>id.startsWith('mdb-'));
    meals=(await Promise.all(ids.map(id=>recipeJSON(MEALDB+'lookup.php?i='+id.slice(4))))).flatMap(d=>d.meals||[]);
  }else{
    if(f.food_group||f.min_rating)return [];
    const data=await recipeJSON(MEALDB+'search.php?'+(f.q?'s='+encodeURIComponent(f.q):'f='+'cbspmt'[page%6]));
    meals=(data.meals||[]).filter(m=>m.strCategory!=='Dessert'&&(!f.category||(f.category==='Main dish'?!['Side','Starter'].includes(m.strCategory):m.strMeal.includes(f.category))));
    const start=f.q?u.offset:Math.floor(page/6)*RECIPE_PAGE;
    meals=meals.slice(start,start+RECIPE_PAGE);
  }
  const found=meals.map(m=>calculateRecipe(mealRecipe(m))).filter(Boolean);
  return u.fit&&g&&!u.rated&&!u.saved?found.filter(r=>r.calories<=g.calories*1.15):found;
}
async function loadRecipes(box,append){
  const u=recipeUI,run=++u.run;
  if(!append)u.offset=0;
  const key=recipeKey();
  if(!append)box.replaceChildren(el('p','Finding recipes…',null,'skeleton'));
  try{
    const mine=async()=>{
      let slugs,total;
      if(u.rated||u.saved){slugs=libraryIds().filter(id=>!id.startsWith('mdb-')&&!id.startsWith('custom-'));total=slugs.length;}
      else{const data=await recipeJSON(RECIPE_API+'?'+recipeParams());slugs=data.results.map(r=>r.slug);total=data.total;}
      const results=await Promise.allSettled(slugs.map(recipeDetail));
      return {total,found:results.filter(r=>r.status==='fulfilled').map(r=>r.value),failed:results.find(r=>r.status==='rejected')?.reason};
    };
    if(!append&&pref('customRecipes',[]).length){u.list=[];drawRecipes(box);}
    const [a,b]=await Promise.allSettled([mine(),mealRecipes()]);
    if(run!==u.run)return;
    const found=[...(a.value?.found||[]),...(b.value||[])],failed=a.reason||a.value?.failed||b.reason;
    if(failed&&!found.length&&!pref('customRecipes',[]).length)throw failed;
    u.list=append?[...u.list,...found]:found;u.total=a.value?.total||0;u.key=failed?null:key;
    drawRecipes(box);
    if(failed)el('p',failed.message,box,'card');
  }catch(e){if(run===u.run){u.key=null;box.replaceChildren(el('p',e.message,null,'card'));}}
}
function drawRecipes(box){
  const u=recipeUI,g=mealGoal();box.replaceChildren();
  const list=filteredRecipes(u);
  if(u.f.sort==='fit'&&g)list.sort((a,b)=>fitGap(a,g)-fitGap(b,g));
  if(u.f.sort==='protein')list.sort((a,b)=>b.protein-a.protein);
  if(u.f.sort==='rating')list.sort((a,b)=>(b.rating?.value||0)-(a.rating?.value||0));
  if(!list.length)el('p',u.rated?'No rated recipes match.':'No recipes match. Uncheck “Fits my macros” or clear a filter.',box,'card');
  const grid=el('div',null,box,'recipe-grid');
  for(const r of list){
    const c=el('article',null,grid,'recipe');
    if(r.image_url){const img=el('img',null,c);img.src=r.image_url;img.alt=r.name;img.loading='lazy';}
    const body=el('div',null,c,'recipe-body');
    el('h3',r.name,body);
    el('p',[r.yield,r.serving_size&&'serving: '+r.serving_size,r.rating?.value&&'USDA site rating '+r.rating.value.toFixed(1)+'/5'].filter(Boolean).join(', '),body,'recipe-meta');
    el('p',r.description,body,'recipe-about');
    const macros=el('dl',null,body);
    for(const [k,label,unit] of [['calories','kcal',''],['protein','Protein','g'],['carbs','Carbs','g'],['fat','Fat','g']]){
      const d=el('div',null,macros);el('dt',label,d);el('dd',r[k]+unit,d);
    }
    el('p','Per serving · '+r.calories+' kcal · '+r.protein+' g protein',body,'recipe-meta');
    const log=el('div',null,body,'recipe-log'),size=el('select',null,log);
    size.setAttribute('aria-label','Servings eaten');
    for(const n of [.5,1,1.5,2,2.5,3,4]){const o=el('option',n+(n>1?' servings':' serving'),size);o.value=n;}
    size.value=1;
    recipeExtras(r,body,size,macros,g,box);
    const added=el('p','',body,'recipe-meta');added.setAttribute('role','status');
    button('Log portion',log,()=>{
      const total=logRecipe(r,Number(size.value));
      added.textContent='Added · '+displayDate(recipeDate||localDate())+' · '+Math.round(total.calories)+' kcal, '+Math.round(total.protein)+' g protein.';
    },'primary');
    const more=el('details',null,body);el('summary','View recipe',more);
    const items=el('ul',null,more);
    scaledList(r,items);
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
  if(!u.saved&&!u.rated&&u.offset+RECIPE_PAGE<u.total)button('Show more',box,()=>{u.offset+=RECIPE_PAGE;loadRecipes(box,true);},'section-gap');
  const credit=el('a','Recipes from USDA MyPlate Kitchen (myplate.food) and TheMealDB. Macros are estimates.',box,'recipe-credit');credit.href='https://myplate.food/recipes';credit.target='_blank';credit.rel='noopener';
}
// Words added to outside searches, chosen from the calorie plan.
function siteWords(typed){
  const u=recipeUI,planned=u.fit&&mealGoal();
  const calories=planned?{cut:'low calorie',bulk:'high calorie'}[state.nutritionPlan.mode]:'';
  return [planned||u.f.sort==='protein'?'high protein':'',calories,typed].filter(Boolean).join(' ');
}
// Adds to the same daily totals the Body tab uses.
function logRecipe(r,servings){
  return diaryChange(recipeDate||localDate(),[{name:r.name+' · '+servings+' serving(s)',meal:mealSlot,...Object.fromEntries(nutrients.map(k=>[k,round1(r[k]*servings)]))}],null,false);
}
// The link checker lives in a pop-up that is built once, so closing it keeps what was typed and the last result.
let linkDialog=null;
function openLinkChecker(){
  (linkDialog||=buildLinkChecker()).showModal();
}
function buildLinkChecker(){
  const u=recipeUI,dialog=el('dialog',null,document.body,'confirm-dialog');
  dialog.setAttribute('aria-labelledby','link-title');
  const box=el('div',null,dialog,'recipe-filters link-box');
  const head=el('div',null,box,'link-head');
  el('h2','Check a recipe link',head).id='link-title';
  button('Close',head,()=>dialog.close());
  // A tap on the dimmed area outside the box also closes it.
  dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});
  const url=el('input',null,box);url.type='url';url.placeholder='Paste a recipe link';url.setAttribute('aria-label','Recipe link');
  const extra=el('details',null,box);el('summary','Or paste the ingredients',extra);
  const list=el('textarea',null,extra);list.rows=6;list.placeholder='One ingredient per line';list.setAttribute('aria-label','Ingredients');
  const count=el('input',null,el('label','Servings (leave blank to use the page or an estimate)',box));count.type='number';count.min=1;
  const out=el('div',null);
  const show=()=>{
    out.replaceChildren();const r=u.link;if(!r)return;
    el('h3',r.name,out);
    el('p','Per serving: '+r.calories+' kcal, '+r.protein+' g protein, '+r.carbs+' g carbs, '+r.fat+' g fat',out);
    el('p',r.note,out,'recipe-meta');
    const done=el('p','',null,'recipe-meta');
    button('Log 1 serving · '+displayDate(recipeDate||localDate()),out,()=>{const t=logRecipe(r,1);done.textContent='Added · '+displayDate(recipeDate||localDate())+' · '+Math.round(t.calories)+' kcal, '+Math.round(t.protein)+' g protein.';},'primary');
    out.append(done);
  };
  button('Calculate macros',box,async()=>{
    u.link=null;out.replaceChildren(el('p','Calculating…'));
    try{
      const typed=list.value.split('\n').map(t=>t.trim()).filter(Boolean);
      let data={name:'Your ingredients',ingredients:typed.map(text=>({text})),servings:0,nutrition:{}};
      if(!typed.length){
        const res=await fetch('/api/link?url='+encodeURIComponent(url.value.trim()));
        data=await res.json();if(!res.ok)throw Error(data.error);
      }
      const n=data.nutrition,asked=Math.round(+count.value)||0;
      if(!asked&&n.calories&&n.protein)u.link={name:data.name,calories:Math.round(n.calories),protein:Math.round(n.protein),carbs:Math.round(n.carbs),fat:Math.round(n.fat),note:'Numbers published by the recipe page.'};
      else{
        const r=calculateRecipe({...data,servings:asked||data.servings});
        if(!r)throw Error('Too many ingredients were not recognized to give a useful number.');
        u.link={...r,note:'Estimated from the ingredients for '+r.yield.toLowerCase()+'.'};
      }
      show();
    }catch(e){out.replaceChildren(el('p',e.message));}
  });
  box.append(out);show();
  return dialog;
}
function recipesPage(){
  const u=recipeUI,g=mealGoal();
  hero('EAT FOR YOUR PLAN','Recipes','Recipes matched to your macros.');
  const panel=card($('view'),null,'recipe-filters'),results=el('div',null,$('view'));
  const reload=()=>{saveFilters();loadRecipes(results);},redraw=()=>{saveFilters();render();};
  const search=el('form',null,panel,'recipe-search');
  const q=el('input',null,search);q.type='search';q.placeholder='Search recipes';q.value=u.f.q;q.setAttribute('aria-label','Search recipes');
  el('button','Search',search,'primary');
  search.onsubmit=e=>{e.preventDefault();u.f.q=q.value.trim();u.rated=u.saved=false;reload();};
  const sites=el('div',null,panel,'recipe-chips');
  for(const [name,url] of [['Allrecipes','https://www.allrecipes.com/search?q='],['Cookwell','https://app.cookwell.com/search?q=']])
    button('Search '+name,sites,()=>window.open(url+encodeURIComponent(siteWords(q.value.trim())),'_blank','noopener'));
  button('Check a recipe link',sites,openLinkChecker).setAttribute('aria-haspopup','dialog');
  const chips=el('div',null,panel,'recipe-chips');
  const chip=(label,on,toggle)=>{const b=button(label,chips,()=>{toggle(!on);redraw();},on?'on':'');b.setAttribute('aria-pressed',on);return b;};
  chip('Fits my macros',u.fit&&!!g,v=>u.fit=v).disabled=!g;
  for(const [label,k,v] of [['High protein','sort','protein'],['Main dish','category','Main dish'],['Salad','category','Salad'],['Soup','category','Soup']])
    chip(label,u.f[k]===v,on=>u.f[k]=on?v:k==='sort'?'fit':'');
  chip('My rated',u.rated,v=>{u.rated=v;u.saved=false;});
  chip('Saved',u.saved,v=>{u.saved=v;u.rated=false;});
  kitchen(panel,chips,u,redraw);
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
  el('p',g?'Per meal target: '+g.calories+' kcal, '+g.protein+' g protein, '+g.carbs+' g carbs, '+g.fat+' g fat.':'Set up your calorie plan on the Nutrition tab to match recipes to your macros.',panel,'recipe-meta');
  if(u.key===recipeKey())drawRecipes(results);else reload();
}
