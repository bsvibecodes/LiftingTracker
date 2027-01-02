'use strict';
// Reads the recipe data a page publishes for search engines. Nothing is stored.
const dns=require('node:dns').promises;
const isPublic=a=>a.includes(':')?/^[23]/.test(a):!/^(0|10|127|169\.254|192\.168|192\.0|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])|198\.1[89]|22[4-9]|2[3-5]\d)\./.test(a+'.');
async function page(link){
  let url=new URL(link);
  for(let hop=0;hop<4;hop++){
    if(url.protocol!=='https:'||url.port)throw Error('bad link');
    const found=await dns.lookup(url.hostname,{all:true});
    if(!found.length||!found.every(x=>isPublic(x.address)))throw Error('bad link');
    const r=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(8000),headers:{'user-agent':'LiftingTracker recipe calculator',accept:'text/html'}});
    if(r.status>=300&&r.status<400){url=new URL(r.headers.get('location'),url);continue;}
    if(!r.ok)throw Error('blocked');
    let html='',size=0;const decoder=new TextDecoder();
    for await(const chunk of r.body){size+=chunk.length;if(size>3e6)break;html+=decoder.decode(chunk,{stream:true});}
    return html;
  }
  throw Error('too many redirects');
}
function findRecipe(node){
  if(!node||typeof node!=='object')return null;
  if([].concat(node['@type']).includes('Recipe'))return node;
  for(const child of Object.values(node)){const hit=findRecipe(child);if(hit)return hit;}
  return null;
}
module.exports=async(req,res)=>{
  try{
    const html=await page(String(req.query?.url||''));
    for(const [,json] of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)){
      let data;try{data=JSON.parse(json.trim());}catch{continue;}
      const r=findRecipe(data);if(!r)continue;
      const num=v=>parseFloat(String(v??'').replace(/,/g,''))||0,n=r.nutrition||{};
      return res.status(200).json({
        name:String(r.name||'Recipe').slice(0,150),
        servings:parseInt(String([].concat(r.recipeYield)[0]??'').match(/\d+/)?.[0],10)||0,
        ingredients:[].concat(r.recipeIngredient||[]).slice(0,60).map(t=>({text:String(t).slice(0,200)})),
        nutrition:{calories:num(n.calories),protein:num(n.proteinContent),carbs:num(n.carbohydrateContent),fat:num(n.fatContent)}
      });
    }
    res.status(422).json({error:'No recipe data found on that page. Paste the ingredients instead.'});
  }catch{res.status(422).json({error:'That page could not be read. Paste the ingredients instead.'});}
};
