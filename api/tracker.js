'use strict';
const ACCESSORY_HEADER=['Date','Exercise','Weight','Reps','Sets','Notes'];
const RDL='Romanian Deadlift';
const boldHeader=sheetId=>({repeatCell:{range:{sheetId,startRowIndex:0,endRowIndex:1},cell:{userEnteredFormat:{textFormat:{bold:true}}},fields:'userEnteredFormat.textFormat.bold'}});
function benchBest(prefix=''){
  const e=prefix+'E2:E',paused=prefix+'H2:H';
  return 'IFNA(MAX(FILTER('+e+',ISNUMBER('+e+'),'+paused+'<>TRUE)),MAX('+e+'))';
}
function trackerLayout(){
  const area=(sheetId,r0,r1,c0,c1)=>({sheetId,startRowIndex:r0,endRowIndex:r1,startColumnIndex:c0,endColumnIndex:c1});
  const cell=v=>v===''?{}:{userEnteredValue:String(v).startsWith('=')?{formulaValue:v}:{stringValue:v}};
  const write=(sheetId,rowIndex,columnIndex,rows)=>({updateCells:{start:{sheetId,rowIndex,columnIndex},rows:rows.map(r=>({values:r.map(cell)})),fields:'userEnteredValue'}});
  const format=(range,userEnteredFormat,fields)=>({repeatCell:{range,cell:{userEnteredFormat},fields:'userEnteredFormat.'+fields}});
  const number=(range,pattern,type='NUMBER')=>format(range,{numberFormat:{type,pattern}},'numberFormat');
  const dates=(sheetId,col)=>number(area(sheetId,1,1000,col,col+1),'m/d/yy','DATE');

  function addLift(requests,s,tab){
  const e1rm='=ARRAYFORMULA(IF(B2:B="","",IF(B2:B="DELOAD","",IF(C2:C="","",IF(C2:C=0,"",IF(C2:C=1,B2:B,IF(C2:C<=10,B2:B*((1+C2:C/30)+(36/(37-C2:C))+C2:C^0.1)/3,IF(C2:C<=15,(100*B2:B)/(52.2+41.9*EXP(-0.055*C2:C)),""))))))))';
  const volume='=ARRAYFORMULA(IF(B2:B="","",IF(B2:B="DELOAD","",B2:B*C2:C*D2:D)))';
  const fill='=ARRAYFORMULA(IF(E2:E="","",SCAN("",A2:A,LAMBDA(p,c,IF(c="",p,c)))))';
    const bench=tab==='Bench', end=bench?10:tab===RDL?8:9;
    requests.push(
      write(s,0,0,[['Date','Weight','Reps','Sets','="e1RM: " & ROUND('+(bench?benchBest():'MAX(E2:E)')+')','Volume',...(tab===RDL?[]:['Top Set']),...(bench?['Paused']:[]),'Notes','Date']]),
      write(s,1,4,[[e1rm,volume]]), write(s,1,end-1,[[fill]]),
      ...(tab===RDL?[]:[{setDataValidation:{range:area(s,1,1000,6,bench?8:7),rule:{condition:{type:'BOOLEAN'}}}}]),
      dates(s,0), dates(s,end-1), number(area(s,0,1000,4,5),'0'),
      format(area(s,0,1000,end-1,end),{textFormat:{foregroundColorStyle:{rgbColor:{red:1,green:1,blue:1}}}},'textFormat.foregroundColorStyle'),
      {setBasicFilter:{filter:{range:area(s,0,1000,0,end)}}});
    const source=col=>({sourceRange:{sources:[area(s,0,1000,col,col+1)]}});
    requests.push({addChart:{chart:{spec:{title:tab+' Progression',fontName:'Roboto',hiddenDimensionStrategy:'SKIP_HIDDEN_ROWS_AND_COLUMNS',
      basicChart:{chartType:'LINE',headerCount:1,axis:[{position:'BOTTOM_AXIS',title:'Date'},{position:'LEFT_AXIS',title:'e1RM'}],
        domains:[{domain:source(end-1)}],series:[{series:source(4),targetAxis:'LEFT_AXIS'}]}},
      position:{overlayPosition:{anchorCell:{sheetId:s,rowIndex:0,columnIndex:end},widthPixels:641,heightPixels:396}}}}});
  }

  return {addLift,write,number,area,dates};
}
function template(){
  const lifts=['Back Squat','Front Squat','Bench','Deadlift',RDL];
  const titles=['Dashboard',...lifts,'Nutrition','Accessories'];
  const id=title=>titles.indexOf(title)+1;
  const {addLift,write,number,area,dates}=trackerLayout();
  const requests=titles.map((title,index)=>({addSheet:{properties:{sheetId:id(title),title,index,gridProperties:{rowCount:1000,columnCount:26,frozenRowCount:title==='Dashboard'?1:0}}}}));

  for(const tab of lifts)addLift(requests,id(tab),tab);
  const summary=tab=>{
    const t="'"+tab+"'!", col=c=>t+c+'2:'+c, tops=c=>'FILTER('+col(c)+','+col('G')+'=TRUE)';
    const best='MATCH(MAX('+tops('E')+'),'+tops('E')+',0)';
    const filled='LOOKUP(ROW('+col('A')+'),ROW('+col('A')+')/('+col('A')+'<>""),'+col('A')+')';
    const last='MAX(FILTER('+col('A')+',ISNUMBER('+col('F')+')))', monday=last+'-WEEKDAY('+last+',2)';
    return [tab,tab==='Bench'?'='+benchBest(t):'=MAX('+t+'E:E)',
      tab===RDL?'':'=IFERROR(INDEX('+tops('B')+','+best+')&" × "&INDEX('+tops('C')+','+best+'),"")',
      '=IFERROR(SUM(FILTER('+col('F')+','+filled+'>='+monday+'+1,'+filled+'<='+monday+'+7)),0)'];
  };
  const dash=id('Dashboard');
  requests.push(
    write(dash,0,0,[['Lift','Best e1RM','Best Top Set','Weekly Volume'],...lifts.filter(tab=>tab!==RDL).map(summary)]),
    write(dash,6,0,[
      ['Current BW','=IFERROR(INDEX(FILTER(Nutrition!B2:B,ISNUMBER(Nutrition!B2:B)),COUNT(Nutrition!B2:B)),"")'],
      ['3 Lift Total','=B2+B4+B5'],
      ['DOTS','=IFERROR(LET(bw,B7*0.453592,total,B8*0.453592,coeff,500/((-0.000001093*(bw^4))+(0.0007391293*(bw^3))-(0.1918759221*(bw^2))+(24.0900756*bw)-307.75076),total*coeff),"")']]),
    number(area(dash,1,8,1,2),'0'), number(area(dash,8,9,1,2),'0.00'),
    ...[100,107,118,134].map((pixelSize,i)=>({updateDimensionProperties:{range:{sheetId:dash,dimension:'COLUMNS',startIndex:i,endIndex:i+1},properties:{pixelSize},fields:'pixelSize'}})),
    write(id('Nutrition'),0,0,[['Date','Morning Weight','Calories','Protein','Carbs','Fat']]), dates(id('Nutrition'),0),
    write(id('Accessories'),0,0,[ACCESSORY_HEADER]), dates(id('Accessories'),0),
    ...titles.filter(t=>t!=='Dashboard').map(t=>boldHeader(id(t))));


  // The Dashboard table is styling only, so a failure here leaves a working sheet.
  const rgb=(red,green,blue)=>({rgbColor:{red,green,blue}});
  return {requests,style:[{addTable:{table:{name:'Strength_Training_Metrics',range:area(dash,0,9,0,4),
    rowsProperties:{headerColorStyle:rgb(.208,.408,.329),firstBandColorStyle:rgb(1,1,1),secondBandColorStyle:rgb(.965,.973,.976)},
    columnProperties:['Lift','Best e1RM','Best Top Set','Weekly Volume'].map((columnName,columnIndex)=>({columnIndex,columnName}))}}}]};
}


module.exports=(req,res)=>{
  if(req.method!=='GET')return res.status(405).end();
  if(req.query.id!==undefined){
    const id=Number(req.query.id);
    if(!Number.isInteger(id)||id<1||id>2147483647)return res.status(400).end();
    const requests=[];
    trackerLayout().addLift(requests,id,RDL);
    return res.json({requests});
  }
  return res.json(template());
};
