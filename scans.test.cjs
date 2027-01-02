const test=require('node:test'),assert=require('node:assert/strict');
const {execute}=require('./lib/scans');
const price={id:'price_scan',tax_behavior:'exclusive',product:{tax_code:'txcd_10103000'},active:true,currency:'usd',unit_amount:299,billing_scheme:'per_unit',recurring:{interval:'month',interval_count:1,usage_type:'licensed'}};
function fixture(){
  let record={customer:'cus_1'},queue=Promise.resolve();
  const ref={get:async()=>({data:()=>structuredClone(record)})};
  const tx={get:()=>ref.get(),set:(_,values)=>Object.assign(record,structuredClone(values)),update:(_,values)=>Object.assign(record,structuredClone(values))};
  const db={collection:()=>({doc:()=>ref}),runTransaction:fn=>{const op=queue.then(()=>fn(tx));queue=op.catch(()=>{});return op;}};
  const auth={verifyIdToken:async t=>{if(t!=='valid')throw Error();return {uid:'test'};}};
  const stripe={prices:{retrieve:async()=>price},subscriptions:{list:()=>[]},
    checkout:{sessions:{list:async()=>({data:[{metadata:{price:price.id},mode:'subscription',url:'old-untaxed'}]}),create:async opts=>{assert.equal(opts.automatic_tax.enabled,true);assert.equal(opts.billing_address_collection,'required');assert.equal(opts.customer_update.address,'auto');assert.equal(opts.customer,'cus_1');assert.deepEqual(opts.line_items,[{price:price.id,quantity:1}]);return {url:'checkout'};}}},
    billingPortal:{sessions:{create:async()=>({url:'portal'})}}};
  const svc={db,auth,stripe,priceId:price.id,estimateFood:async()=>({food:true})};
  const run=(action='scan',extra={})=>execute(svc,'valid',{action,jpeg:'/9j/AA==',...extra});
  const plan=(status,p=price)=>stripe.subscriptions.list=()=>[{status,items:{data:[{price:p}]}}];
  return {svc,record,run,plan};
}
test('free concurrency, upgrade mid-day, hard cap, cancellation and rollover',async()=>{
  const {run,plan,record}=fixture();
  const burst=await Promise.allSettled(Array.from({length:8},()=>run('scan',{limit:99,paid:true})));
  assert.equal(burst.filter(x=>x.status==='fulfilled').length,3);
  assert.equal(burst.filter(x=>x.reason?.http===429).length,5);
  plan('active');assert.equal((await run('status')).remaining,7);
  for(let i=0;i<7;i++)await run();
  await assert.rejects(run(),{http:429});assert.equal(record.used,10);
  plan('canceled');assert.equal((await run('status')).limit,3);
  record.day='2020-01-01';assert.equal((await run('status')).remaining,3);
  await run();assert.equal(record.used,1);
});
test('failed and nonfood estimates release their reservation',async()=>{
  const {run,svc}=fixture();
  svc.estimateFood=async()=>{throw Error('offline');};
  await assert.rejects(run(),/offline/);
  svc.estimateFood=async()=>({food:false});await run();
  assert.equal((await run('status')).remaining,3);
});
test('verified token, approved recurring price, no duplicate checkout for past-due accounts',async()=>{
  const {run,plan,svc}=fixture();
  await assert.rejects(execute(svc,'bad',{action:'checkout'}),{http:401});
  assert.equal((await run('checkout',{customer:'other',price:'other'})).url,'checkout');
  plan('past_due');assert.equal((await run('checkout')).url,'portal');assert.equal((await run('status')).limit,3);
  plan('active',{...price,id:'wrong'});assert.equal((await run('status')).limit,3);
  svc.stripe.prices.retrieve=async()=>({...price,unit_amount:499});
  await assert.rejects(run('checkout'),{http:503});
});

test('checkout refuses inclusive pricing or a different tax category',async()=>{
  const {svc,run}=fixture();
  for(const patch of [{tax_behavior:'inclusive'},{product:{tax_code:null}}]){
    svc.stripe.prices.retrieve=async()=>({...price,...patch});
    await assert.rejects(run('checkout'),{http:503});
  }
});

test('restricted and standard Stripe credentials stay isolated by environment',()=>{
  const {validStripeKey}=require('./lib/scans');
  for(const type of ['rk','sk']){
    assert.equal(validStripeKey(type+'_live_example','production'),true);
    assert.equal(validStripeKey(type+'_test_example','preview'),true);
    assert.equal(validStripeKey(type+'_test_example','production'),false);
    assert.equal(validStripeKey(type+'_live_example','preview'),false);
  }
  assert.equal(validStripeKey('pk_live_example','production'),false);
});
