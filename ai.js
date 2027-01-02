import {auth} from './sync.js';
let cached,loading,sequence=0;
const currentDay=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York'}).format(new Date());
async function request(action,body={}){
  const user=auth.currentUser;
  if(!user)throw Error('Sign in to use food scans.');
  const token=await user.getIdToken();
  const response=await fetch('/api/scans',{method:'POST',cache:'no-store',
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({action,...body})});
  if(user!==auth.currentUser)throw Error('Account changed.');
  const data=await response.json();
  if(!response.ok)throw Error(data.error||'Scan service unavailable.');
  return data;
}
function update(){
  const node=document.getElementById('scan-plan');
  if(!node)return;
  const q=status();
  node.replaceChildren();
  const label=document.createElement('p');
  label.textContent=q?q.remaining+' of '+q.limit+' food scans left · Resets at midnight Eastern':auth.currentUser?'Checking daily allowance…':'Sign in to use food scans.';
  node.append(label);
  if(!q)return;
  const action=document.createElement('button');action.type='button';
  action.textContent=q.manage?'Manage subscription':'Upgrade to 10 scans a day · $2.99 USD/month plus applicable tax';
  action.onclick=async()=>{
    action.disabled=true;
    try{
      const {url}=await request(q.manage?'portal':'checkout');
      const destination=new URL(url);
      if(destination.protocol!=='https:'||!['checkout.stripe.com','billing.stripe.com'].includes(destination.hostname))throw Error('Invalid billing link.');
      location.assign(url);
    }catch(e){label.textContent=e.message;action.disabled=false;}
  };
  node.append(action);
  if(!q.manage){
    const note=document.createElement('small');
    note.textContent='Renews monthly until canceled. Manage or cancel through Stripe.';
    node.append(note);
  }
}
function status(){
  return cached?.uid===auth.currentUser?.uid&&cached?.day===currentDay()?cached:null;
}
function refresh(force=false){
  if(!auth.currentUser){cached=null;update();return;}
  if(!force&&(loading||status()&&Date.now()-cached.at<30000)){update();return loading;}
  const seq=++sequence;
  loading=request('status').then(data=>{
    if(seq!==sequence)return;
    cached={...data,uid:auth.currentUser.uid,at:Date.now()};update();
  }).catch(e=>{
    if(seq!==sequence)return;
    cached=null;
    const panel=document.getElementById('scan-plan');
    if(panel){
      panel.textContent=e.message+' ';
      const retry=document.createElement('button');retry.type='button';retry.textContent='Retry';retry.onclick=()=>refresh(true);panel.append(retry);
    }
  }).finally(()=>{if(seq===sequence)loading=null;});
  return loading;
}
window.photoEstimate={
  status,refresh,
  ready:()=>!auth.currentUser?'Sign in to use photo estimates.':status()?.remaining===0?'Daily scan limit reached. You can still enter food manually.':'',
  async run(file,grams){
    if(!file?.startsWith('data:image/jpeg;base64,'))throw Error('Invalid photo.');
    try{return (await request('scan',{jpeg:file.split(',')[1],grams})).result;}
    finally{cached=null;refresh(true);}
  }
};
auth.onAuthStateChanged(user=>{
  cached=null;loading=null;sequence++;
  if(document.getElementById('scan-plan'))refresh(true);
});
window.addEventListener('focus',()=>{if(document.getElementById('scan-plan'))refresh(true);});
setInterval(()=>{if(document.getElementById('scan-plan')&&cached&&!status())refresh(true);},30000);
