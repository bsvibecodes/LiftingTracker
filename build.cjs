'use strict';
const io=require('node:fs');
const {P,labels}=require('./data.js');
const DEFAULT_PROGRAM=P,WEEK=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
function starterPlan([frequency,equipment,goal,length,sports]){
  const count=frequency+2;
  // Use the original program, never another user's saved edits or working weights.
  const {Mon:[,press],Tue:[,pull],Wed:[,legs],Fri:[,upper],Sat:[,lower]}=DEFAULT_PROGRAM;
  const [bench,incline,raises,triceps]=press;
  const [pulldown,sagittal,flared,curl]=pull;
  const [squat,hinge,extensions,curls]=legs;
  const [volumeBench,volumeIncline,,,,overhead]=upper;
  const upperA=[bench,pulldown,incline,sagittal,raises,triceps,curl];
  const upperB=[volumeBench,flared,overhead,volumeIncline,pulldown,curl,triceps];
  const layouts=[
    [[0,'Full Body A',[squat,bench,pulldown,curls,raises,triceps]],
     [3,'Full Body B',[hinge,volumeIncline,sagittal,extensions,overhead,curl]]],
    [[0,'Upper A',upperA],[2,'Lower',legs],[4,'Upper B',upperB]],
    [[0,'Upper A',upperA],[1,'Lower A',legs],[3,'Upper B',upperB],[4,'Lower B',lower]],
    [[0,'Push',press],[1,'Pull',pull],[2,'Legs',legs],[4,'Upper',upper],[5,'Lower',lower]]
  ];
  const substitutions=new Map([
    [bench,'Dumbbell floor press'],[incline,'Incline dumbbell press'],
    [raises,'Dumbbell lateral raise'],[triceps,'Dumbbell triceps extension'],
    [pulldown,'Dumbbell pullover'],[sagittal,'One-arm dumbbell row'],
    [flared,'Dumbbell flared row'],[curl,'Dumbbell curl'],
    [squat,'Goblet squat'],[hinge,'Dumbbell Romanian deadlift'],
    [extensions,'Dumbbell split squat'],[curls,'Dumbbell single-leg Romanian deadlift'],
    [overhead,'Dumbbell shoulder press']
  ].map(([exercise,name])=>[exercise.n,name]));
  const plan={};
  for(const [dayIndex,title,exercises] of layouts[frequency]){
    // Keep the original top and back-off sets together when shortening a session.
    const limit=[3,5,exercises.length][length];
    plan[WEEK[dayIndex]]=[title,exercises.slice(0,limit).map(({n,s})=>({
      n:equipment===1?substitutions.get(n):n,s:s.map(({r})=>({w:null,r}))
    }))];
  }
  const carbs=sports===2?55:sports===1||count>=4?50:45;
  const protein=20;
  const fat=100-carbs-protein;
  const macros=carbs+'% carbs · '+protein+'% protein · '+fat+'% fat';
  const description=count===5?'Push/Pull/Legs/Upper/Lower · 5 days':count===4?'Upper/Lower · 4 days':count===3?'Upper/Lower/Upper · 3 days':'Full Body · 2 days';
  return {plan,macros,description};
}

function programData(){
  const plans={},macros={};
  // The four goals share prescriptions. Keep a check so future changes cannot silently drop a goal.
  for(let f=0;f<4;f++)for(let e=0;e<2;e++)for(let l=0;l<3;l++)
    for(let a=0;a<3;a++)for(let g=0;g<4;g++){
      const {plan,description,macros:balance}=starterPlan([f,e,g,l,a]);
      const key=[f,e,l].join('-'),ratio=[f,a].join('-');
      if(plans[key]&&JSON.stringify(plans[key])!==JSON.stringify({plan,description}))throw Error('Plan keys differ');
      if(macros[ratio]&&macros[ratio]!==balance)throw Error('Macro keys differ');
      plans[key]={plan,description};macros[ratio]=balance;
    }
  return {plans,macros};
}

io.mkdirSync('public',{recursive:true});
const assets=["index.html","style.css","foods.json","plan.js","workspace.js","app.js","recipes.js","photos.js","sync.js","ai.js","firebase-config.js","manifest.webmanifest","icon-192.png","icon-512.png","sw.js"];
for(const file of assets)io.copyFileSync(file,'public/'+file);
const declarations=Object.entries(labels).map(([name,value])=>'const '+name+'='+JSON.stringify(value)+';').join('\n');
io.writeFileSync('public/data.js',declarations+'\nconst programData='+JSON.stringify(programData())+';\nconst P=structuredClone(programData.plans["3-0-2"].plan);\n');
