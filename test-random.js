const fs=require('fs');
const path=require('path');
const vm=require('vm');
const html=fs.readFileSync(path.join(__dirname,'app/src/main/assets/index.html'),'utf8');
const script=[...html.matchAll(/<script>(.*?)<\/script>/gs)].map(x=>x[1]).join('\n');
new vm.Script(script,{filename:'index.html:inline-scripts'});
const start=script.indexOf('function weightedPick(');
const end=script.indexOf('function formSimilarity(',start);
if(start<0||end<0)throw Error('random functions not found');
const pre=`const OUT=['1','X','2'];
function product(p,ids){let n=1;for(const i of ids){const a=p[i];if(!Array.isArray(a)||a.length<1||a.length>3||a.some(x=>!OUT.includes(x)))return NaN;n*=a.length}return 2*n}
function snapshot(ag){return ag.map(g=>({index:g.index,home:g.home||'',away:g.away||'',allowed:[...g.allowed]}))}
function makeForm(method,picks,ag,extra={}){const ids=ag.map(g=>g.index),cost=product(picks,ids);return{id:'test',method,picks,activeIndices:ids,gameSnapshot:snapshot(ag),price:cost,...extra}}
`;
eval(pre+script.slice(start,end));
const w={'1':45,'X':30,'2':25};
const onlyHome=Array.from({length:15},(_,index)=>({index,allowed:['1'],locked:false,fixedPick:'1'}));
const plans1=randomPlans(onlyHome,2,10000);
if(plans1.length!==1||plans1[0].doubles!==0||plans1[0].triples!==0)throw Error('single-only games must not plan doubles/triples');
for(let i=0;i<100;i++){const f=makeRandomCandidate(onlyHome,plans1,w);if(!f||f.price!==2||onlyHome.some(g=>f.picks[g.index].some(v=>v!=='1')))throw Error('single-only candidate violated allowed options');}
const mixed=Array.from({length:15},(_,index)=>({index,allowed:index<4?['1']:index<9?['1','X']:['1','X','2'],locked:false,fixedPick:'1'}));
const plans2=randomPlans(mixed,64,64);
if(!plans2.some(p=>p.doubles===5&&p.triples===0))throw Error('10 singles + 5 doubles plan missing');
for(let i=0;i<100;i++){const f=makeRandomCandidate(mixed,plans2,w);if(!f||f.price!==64)throw Error('expected price 64');for(const g of mixed)for(const v of f.picks[g.index])if(!g.allowed.includes(v))throw Error('random added a forbidden pick');}
const locked=[{index:0,allowed:['1','X'],locked:true,fixedPick:'X'},...mixed.slice(1)];
const lp=randomPlans(locked,2,10000);
for(let i=0;i<100;i++){const f=makeRandomCandidate(locked,lp,w);if(!f||f.picks[0].length!==1||f.picks[0][0]!=='X')throw Error('locked pick changed');}
console.log('PASS: all inline JavaScript syntax; 100 single-only candidates; 100 mixed 64-toman candidates with no forbidden picks; 100 locked-pick candidates.');
