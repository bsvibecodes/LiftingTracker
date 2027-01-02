'use strict';
const {execute,origin,problem}=require('../lib/scans');
let services;
function setup(){
  if(services)return services;
  const {STRIPE_SECRET_KEY:key,STRIPE_SCAN_PRICE_ID:priceId,GEMINI_API_KEY:gemini,FIREBASE_SERVICE_ACCOUNT_JSON:json,VERCEL_ENV}=process.env;
  if(!key||!priceId||!gemini||!json||!(VERCEL_ENV==='production'?/^sk_live_/:/^sk_test_/).test(key))
    throw problem(503,'Photo plans are not configured yet.');
  const {initializeApp,cert}=require('firebase-admin/app');
  const account=JSON.parse(json);
  if(account.project_id!=='lifting-tracker-519202')throw Error('Incorrect project');
  const app=initializeApp({credential:cert(account)},'scan-api');
  const db=require('firebase-admin/firestore').getFirestore(app);
  const auth=require('firebase-admin/auth').getAuth(app);
  const stripe=new (require('stripe'))(key,{timeout:6500,maxNetworkRetries:1});
  // Keep test customers and scan counts separate from live accounts.
  const store={collection:name=>db.collection(VERCEL_ENV==='production'?name:name+'Test'),runTransaction:fn=>db.runTransaction(fn)};
  const site=VERCEL_ENV==='production'?origin:process.env.VERCEL_URL?'https://'+process.env.VERCEL_URL:'http://localhost:3000';
  services={db:store,auth,stripe,priceId,gemini,site};return services;
}
module.exports=async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store');
  if(req.method!=='POST')return res.status(405).end();
  const token=req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
  if(!token)return res.status(401).json({error:'Sign in to scan food.'});
  try{return res.json(await execute(setup(),token,req.body));}
  catch(e){return res.status(e.http||503).json({error:e.http?e.message:'Scan service unavailable. Please try again.'});}
};
