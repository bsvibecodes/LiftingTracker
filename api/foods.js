'use strict';
// USDA FoodData Central search. The key stays on the server in USDA_API_KEY.
// USDA sends far more than the app reads, so pass on only what it uses.
const FIELDS=['description','brandName','brandOwner','servingSize','servingSizeUnit','householdServingFullText'];
const MACROS=[1008,2048,2047,1003,1004,1005];
function slim(food){
  const out=Object.fromEntries(FIELDS.filter(k=>food[k]!==undefined).map(k=>[k,food[k]]));
  out.foodNutrients=(food.foodNutrients||[]).filter(n=>MACROS.includes(Number(n.nutrientId)))
    .map(({nutrientId,value})=>({nutrientId,value}));
  if(food.foodPortions?.length)out.foodPortions=food.foodPortions.map(({gramWeight,modifier,portionDescription})=>({gramWeight,modifier,portionDescription}));
  return out;
}

module.exports=async(req,res)=>{
  if(req.method!=='GET')return res.status(405).end();
  const key=process.env.USDA_API_KEY;
  if(!key)return res.status(503).json({error:'USDA_API_KEY is not set'});
  const q=String(req.query.q||'').trim(),raw=req.query.raw==='1';
  if(q.length<2||q.length>80)return res.status(400).end();
  const params=new URLSearchParams({query:raw?q+' raw':q,pageSize:'75'});
  if(raw)params.set('dataType','SR Legacy');
  try{
    const upstream=await fetch('https://api.nal.usda.gov/fdc/v1/foods/search?'+params,
      {headers:{'X-Api-Key':key},signal:AbortSignal.timeout(7000)});
    if(!upstream.ok)return res.status(upstream.status===429?429:502).end();
    const data=await upstream.json();
    res.setHeader('Cache-Control','public, max-age=3600, s-maxage=86400');
    return res.json({foods:(data.foods||[]).map(slim)});
  }catch{return res.status(502).end();}
};
