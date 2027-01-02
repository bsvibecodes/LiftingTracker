// Source template for the server build. Only generated results go into public/.
const HIST=[];
const pb='Paused flat bench',flat='Flat bench',inc='Incline machine press',pd='MAG-grip lat pulldown',row='Chest-supported sagittal row',fl='Smith flared rows',kel='Kelso shrugs',lat='Seated machine lateral raises',tri='Seated tricep extensions',ez='EZ-bar curl',ham='DB hammer curl',fs='Front squat';
const g=(n,...s)=>({n,s:s.flatMap(([w,r,c])=>Array.from({length:c},()=>({w,r})))});
const back=[g(pd,[null,'6-8',2]),g(row,[null,'6-8',2]),g(fl,[null,'6-8',2])];
const arms=[g(ez,[null,'6-8',2])];
const push=[g(lat,[null,'6-8',2]),g(tri,[null,'6-8',2])];
const legs=[g('Romanian deadlifts',[null,'6-8',2]),g('Leg extensions',[null,'6-8',2]),g('Seated hamstring curls',[null,'6-8',2])];
const P={Mon:['Push',[g(flat,[null,'2-4',1],[null,'5-7',2]),g(inc,[null,'6-8',2]),...push]],
Tue:['Pull',[...back,...arms]],
Wed:['Legs',[g(fs,[null,'2-4',1],[null,'4-6',2]),...legs]],
Fri:['Upper',[g(flat,[null,'6-8',2]),g(inc,[null,'6-10',2]),...back,g('Smith overhead press',[null,'5-7',2]),push[1],...arms]],
Sat:['Lower',[g(fs,[null,'4-6',3]),...legs]]};
const LIFTS=['Back squat',fs,'Bench','Deadlift'];

module.exports={P,labels:{HIST,pb,flat,inc,pd,row,fl,kel,lat,tri,ez,ham,fs,LIFTS}};
