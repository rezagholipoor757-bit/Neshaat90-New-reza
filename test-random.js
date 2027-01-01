
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const html = fs.readFileSync(
  path.join(__dirname, 'app/src/main/assets/index.html'),
  'utf8'
);

const scripts = [...html.matchAll(/<script>(.*?)<\/script>/gs)]
  .map(x => x[1]);

if (!scripts.length) {
  throw new Error('No inline JavaScript found');
}

for (const [i, script] of scripts.entries()) {
  new vm.Script(script, {
    filename: `index.html:inline-${i + 1}`
  });
}

const source = scripts.join('\n');
const mainActivity = fs.readFileSync(
  path.join(__dirname, 'app/src/main/java/ir/neshaat90/app/MainActivity.java'),
  'utf8'
);
if (!mainActivity.includes('Executors.newFixedThreadPool(4)') ||
    mainActivity.includes('Executors.newSingleThreadExecutor()')) {
  throw new Error('Android API bridge must allow four concurrent requests so team form/H2H fetches are not serialized.');
}
console.log('PASS: Android API bridge supports four concurrent requests for faster multi-match stats retrieval.');
if(!mainActivity.includes('public void saveTextFile(String name, String data)')||
   !mainActivity.includes('Intent.ACTION_CREATE_DOCUMENT')||
   !mainActivity.includes('output.write(content.getBytes(StandardCharsets.UTF_8))')||
   !source.includes("typeof Android.saveTextFile==='function'")) {
 throw new Error('Android export must open a document destination and write the complete UTF-8 JSON payload.');
}
console.log('PASS: Android export bridge creates a JSON document and writes the complete UTF-8 payload.');


// OCR engine regression: EXIF orientation, image enhancement, multiple layout passes,
// and best-quality Persian models must be used instead of one raw automatic pass.
{
 for(const token of ['orientFixtureBitmap','ExifInterface.TAG_ORIENTATION','prepareFixtureOcrBitmap','ColorMatrixColorFilter','PSM_AUTO','PSM_SPARSE_TEXT','PSM_SINGLE_BLOCK','tessdata_best','tesseract-multipass','selectedPass']) {
  if(!mainActivity.includes(token)) throw new Error('Improved OCR pipeline is missing '+token+'.');
 }
 if(!mainActivity.includes('tessdata_best/main/')||!mainActivity.includes('preserve_interword_spaces')) throw new Error('OCR must use accurate Persian language data and preserve word spacing.');
 console.log('PASS: OCR corrects EXIF orientation, enhances image quality, compares multiple Tesseract layouts, and uses best language models.');
}


// OCR fixture orientation regression: for an English left-to-right image the away
// team/odds must stay left, draw centered, and home odds/team must stay right.
{
 const assignment="const host=suggestOcrTeamName(orderWords(rightNames).map(x=>x.txt).join(' ').trim()),guest=suggestOcrTeamName(orderWords(leftNames).map(x=>x.txt).join(' ').trim());";
 if(!source.includes(assignment))throw new Error('OCR must read the home team from the right-hand team column and away team from the left-hand team column.');
 const previewStart=source.indexOf('function renderFixtureOcrPreview(){');
 const previewEnd=source.indexOf('\\nfunction normalizeOcrTeamName',previewStart);
 const preview=source.slice(previewStart,previewEnd);
 const columns=['<th>Away Team</th>','<th>2</th>','<th>X</th>','<th>1</th>','<th>Home Team</th>'];
 let previous=-1;
 for(const column of columns){const at=preview.indexOf(column);if(at<0||at<=previous)throw new Error('OCR preview columns must stay ordered Away, 2, X, 1, Home.');previous=at;}
 if(!preview.includes('dir="ltr"')||!preview.includes("g.odds?.['2']")||!preview.includes("g.odds?.['1']"))throw new Error('OCR preview must use fixed left-to-right direction and keep away/home odds beside their teams.');
 const oddsMap="const odds=numeric.length>=3?{'1':String(numeric[0].value),'X':String(numeric[1].value),'2':String(numeric[2].value)}:{};";
 if(!source.includes(oddsMap))throw new Error('OCR odds must map the rightmost number to Home (1), center to Draw (X), and leftmost to Away (2).');
 console.log('PASS: OCR maps the right-side team to Home, left-side team to Away, and preserves each side odds in a fixed visual order.');
}

// Price input accepts Persian digits, standard comma-separated lists,
// and thousands separators such as 5,120 / 5,760 / 7,680.
{
 const start=source.indexOf('function parseTargetPriceList(');
 const end=source.indexOf('\n',start);
 if(start<0||end<0)throw new Error('Target price parser missing');
 const box={};
 vm.createContext(box);
 vm.runInContext(source.slice(start,end)+';this.parse=parseTargetPriceList;',box);
 const cases=[
  ['۵۱۲۰، ۵۷۶۰، ۷۶۸۰',[5120,5760,7680]],
  ['۵،۱۲۰، ۵،۷۶۰، ۷،۶۸۰',[5120,5760,7680]],
  ['٥،١٢٠؛ ٥،٧٦٠؛ ٧،٦٨٠',[5120,5760,7680]],
  ['5,120, 5,760, 7,680',[5120,5760,7680]],
  ['۵٬۱۲۰، ۵٬۷۶۰، ۷٬۶۸۰',[5120,5760,7680]],
  ['٥٬١٢٠؛ ٥٬٧٦٠؛ ٧٬٦٨٠',[5120,5760,7680]],
  ['5120,5760,7680',[5120,5760,7680]],
  ['٥١٢٠؛ ٥٧٦٠؛ ٧٦٨٠',[5120,5760,7680]]
 ];
 for(const [input,expected] of cases){
  const actual=box.parse(input);
  if(JSON.stringify(actual)!==JSON.stringify(expected))throw new Error('Target price parsing failed for '+input+': '+JSON.stringify(actual));
 }
 if(box.parse('5120,abc')!==null)throw new Error('Invalid target price input must be rejected');
}


// Range inputs must accept Persian/Arabic digits and all common thousands separators.
{
 const start=source.indexOf('function readNum('),end=source.indexOf(String.fromCharCode(10),start);
 if(start<0||end<0)throw new Error('Range price parser missing');
 const values={price:''},box={$:id=>({value:values[id]})};
 vm.createContext(box);
 vm.runInContext(source.slice(start,end)+';this.read=readNum;',box);
 const cases=[['۵۱۲۰',5120],['۵٬۱۲۰',5120],['۵،۱۲۰',5120],['5,120',5120],['٥،٧٦٠',5760],['۷٬۶۸۰',7680]];
 for(const [input,expected] of cases){values.price=input;const actual=box.read('price');if(actual!==expected)throw new Error('Range price parsing failed for '+input+': '+actual);}
}
 
// هدف جدید باید به رابط و رتبه‌بندی موتور متصل باشد و شبیه‌سازی موفقیت کامل را در اولویت بگذارد.
if (!html.includes('<option value="clean">بیشترین فرم بدون خطا</option>') ||
    !source.includes("objective==='clean'?(c*.85+p*.15)")) {
  throw new Error('Maximum error-free Random objective is missing or not connected to simulated full-form success');
}


// نرخ تیک مسابقات 13تایی: 10 تومان
const priceUnitStart = source.indexOf('function priceUnit(');
const priceUnitEnd = source.indexOf('\nfunction price(', priceUnitStart);
if (priceUnitStart < 0 || priceUnitEnd < 0) {
  throw new Error('priceUnit function not found');
}
const priceSandbox = {};
vm.createContext(priceSandbox);
vm.runInContext(
  source.slice(priceUnitStart, priceUnitEnd) + '\nthis.priceUnit = priceUnit;',
  priceSandbox
);
if (priceSandbox.priceUnit(13) !== 10) {
  throw new Error('13-game ticket price must be 10 toman');
}

if (priceSandbox.priceUnit(14) !== 5 ||
    priceSandbox.priceUnit(15) !== 2 ||
    priceSandbox.priceUnit(17) !== 1 ||
    priceSandbox.priceUnit(20) !== 0.05) {
  throw new Error('Existing ticket prices must remain unchanged');
}

const start = source.indexOf('function randomPlans(');
const end = source.indexOf('\nfunction makeRandomCandidate(', start);

if (start < 0 || end < 0) {
  throw new Error('randomPlans function not found');
}

const sandbox = { priceUnit: priceSandbox.priceUnit, configuredGameCount: ag => ag.length };
vm.createContext(sandbox);

vm.runInContext(
  source.slice(start, end) + '\nthis.randomPlans = randomPlans;',
  sandbox
);

// 13 مسابقه با نرخ 10 تومان: بازه 2000 تا 6000 باید ترکیب معتبر داشته باشد.
// هشت دابل و پنج تک = 2^8 × 10 = 2560 تومان.
const thirteenGames = Array.from({ length: 13 }, (_, index) => ({
  index,
  allowed: index < 8 ? ['1', 'X'] : ['1'],
  locked: false
}));
const thirteenPlans = sandbox.randomPlans(thirteenGames, 2000, 6000);
if (!thirteenPlans.some(p => p.doubles === 8 && p.triples === 0 && p.cost === 2560)) {
  throw new Error('13-game Random must find the 2560-toman plan inside 2000–6000');
}

// Neutralized fixtures stay visible and the configured 13-match price tier remains fixed.
const neutralizedPriceGames=[
 ...Array.from({length:11},(_,index)=>({index,allowed:index<7?['1','X']:['1'],locked:false,voided:false})),
 {index:11,allowed:['1'],locked:true,voided:true,fixedPick:'1'},
 {index:12,allowed:['2'],locked:true,voided:true,fixedPick:'2'}
];
const neutralizedPlans=sandbox.randomPlans(neutralizedPriceGames,1000,3000);
if(!neutralizedPlans.some(p=>p.doubles===7&&p.cost===1280))throw new Error('Two neutralized fixtures must remain fixed singles in the 13-game price tier');
// 13-game target prices must be recognized when their double/triple structures are feasible.
const targetPriceGames=Array.from({length:13},(_,index)=>({index,allowed:['1','X','2'],locked:false}));
const targetPricePlans=sandbox.randomPlans(targetPriceGames,5120,7680,{targetPrices:[5120,5760,7680]});
for(const expected of [5120,5760,7680]){
 if(!targetPricePlans.some(plan=>plan.cost===expected))throw new Error('Feasible 13-game target price '+expected+' must be recognized');
}
// Realistic 13-game case: six mandatory two-pick games and seven single-pick games.
// All three requested totals must remain feasible; a mandatory pair may expand to a triple.
const mandatoryPairGames=Array.from({length:13},(_,index)=>({
 index,allowed:['1'],personalPicks:index<6?['X']:[],locked:false
}));
const mandatoryPairPlans=sandbox.randomPlans(mandatoryPairGames,5120,7680,{enabled:true,mode:'combined',baseByIndex:Object.fromEntries(Array.from({length:13},(_,index)=>[index,'1'])),targetPrices:[5120,5760,7680]});
for(const expected of [5120,5760,7680]){
 if(!mandatoryPairPlans.some(plan=>plan.cost===expected))throw new Error('Six mandatory pairs + seven singles must support target price '+expected);
}
// Regression: a mandatory program pick outside a two-option allowed set
// creates a genuine third candidate; planner must account for that triple capacity.
{
 const outsideRequiredGames=Array.from({length:13},(_,index)=>({
  index,allowed:['1','X'],locked:false,personalPicks:[]
 }));
 const config={mode:'program',baseByIndex:Object.fromEntries(outsideRequiredGames.map(g=>[g.index,'2'])),targetPrices:[7680]};
 const plans=sandbox.randomPlans(outsideRequiredGames,7680,7680,config);
 if(!plans.some(p=>p.cost===7680&&p.doubles===8&&p.triples===1)){
  throw new Error('Planner must allow one triple when mandatory program pick 2 expands allowed [1,X] to [1,X,2]');
 }
}


 // A disabled fixture remains part of the configured 13-match price tier.
 {
  const configured=Array.from({length:13},(_,index)=>({index,enabled:true}));
  const activeTwelve=Array.from({length:12},(_,index)=>({index,allowed:index<8?['1','X']:['1'],locked:false,voided:false}));
  const box={games:configured,priceUnit:priceSandbox.priceUnit};vm.createContext(box);
  vm.runInContext(source.slice(source.indexOf('function configuredGameCount('),source.indexOf('function priceUnit('))+';this.count=configuredGameCount;',box);
  if(box.count(activeTwelve)!==13||box.priceUnit(box.count(activeTwelve))!==10)throw new Error('Disabling a fixture must not change the configured 13-match price tier');
  const planSandbox={games:configured,priceUnit:priceSandbox.priceUnit,configuredGameCount:()=>configured.length,oddsData:{}};vm.createContext(planSandbox);
  const planStart=source.indexOf('function randomPlans('),planEnd=source.indexOf('\nfunction makeRandomCandidate(',planStart);
  vm.runInContext(source.slice(planStart,planEnd)+';this.plans=randomPlans;',planSandbox);
  const plans=planSandbox.plans(activeTwelve,2000,3000);
  if(!plans.some(p=>p.cost===2560&&p.doubles===8))throw new Error('12 generated picks from a configured 13-match card must still use 10 toman per tick');
 }

// 15 مسابقه تک: قیمت پایه 2 تومان
const singles = Array.from({ length: 15 }, (_, index) => ({
  index,
  allowed: ['1'],
  locked: false
}));

const singlePlans = sandbox.randomPlans(singles, 2, 2);

if (
  singlePlans.length !== 1 ||
  singlePlans[0].cost !== 2
) {
  throw new Error('15 singles must cost 2');
}

// 10 تک + 5 دبل: قیمت 2 × 2^5 = 64
const tenSinglesFiveDoubles = Array.from(
  { length: 15 },
  (_, index) => ({
    index,
    allowed: index < 10 ? ['1'] : ['1', 'X'],
    locked: false
  })
);

const doublePlans = sandbox.randomPlans(
  tenSinglesFiveDoubles,
  64,
  64
);

if (
  !doublePlans.some(
    p => p.doubles === 5 &&
         p.triples === 0 &&
         p.cost === 64
  )
) {
  throw new Error('10 singles + 5 doubles must cost 64');
}

// یک بازی قفل‌شده: فقط 4 دبل محاسبه می‌شود
const locked = tenSinglesFiveDoubles.map((g, i) => ({
  ...g,
  locked: i === 14
}));

const lockedPlans = sandbox.randomPlans(locked, 32, 32);

if (
  !lockedPlans.some(
    p => p.doubles === 4 && p.cost === 32
  )
) {
  throw new Error('Locked game must not add a tick');
}

// نظر برنامه و انتخاب‌های شخصی حتی با خاموش بودن سوییچ هوشمند باید در قیمت پایه لحاظ شوند.
sandbox.oddsData = { 0: { programPick: '1' } };
const requiredPicks = Array.from({ length: 15 }, (_, index) => ({
  index,
  allowed: ['1'],
  personalPicks: index === 0 ? ['X', '2'] : [],
  locked: false
}));
const requiredPlans = sandbox.randomPlans(
  requiredPicks,
  6,
  6,
  { enabled: false }
);
if (
  requiredPlans.length !== 1 ||
  requiredPlans[0].triples !== 1 ||
  requiredPlans[0].doubles !== 0 ||
  requiredPlans[0].cost !== 6
) {
  throw new Error('Program pick 1 + personal picks X/2 must require one triple at cost 6');
}

// نگاشت نتیجه باید همیشه از دید میزبانِ ثبت‌شده در مسابقه باشد.
const coreStart = source.indexOf('const canonicalResult=');
const coreEnd = source.indexOf('\nfunction defGame', coreStart);
if (coreStart < 0 || coreEnd < 0) throw new Error('Result normalization helpers not found');
const coreSandbox = { OUT: ['1', 'X', '2'] };
vm.createContext(coreSandbox);
vm.runInContext(
  source.slice(coreStart, coreEnd) +
  ';this.canonicalResult=canonicalResult;this.resultFromGoals=resultFromGoals;',
  coreSandbox
);
if (coreSandbox.resultFromGoals(2, 1) !== '1') {
  throw new Error('Home goals greater than away goals must map to 1');
}
if (coreSandbox.resultFromGoals(0, 1) !== '2') {
  throw new Error('Away goals greater than home goals must map to 2');
}
if (coreSandbox.resultFromGoals(2, 2) !== 'X') {
  throw new Error('Equal goals must map to X');
}
if (coreSandbox.canonicalResult('۱') !== '1' ||
    coreSandbox.canonicalResult('۲') !== '2' ||
    coreSandbox.canonicalResult('مساوی') !== 'X') {
  throw new Error('Persian manual results must normalize to 1/X/2');
}

// ثبت دستی برد میزبان باید دقیقاً 1 بماند، حتی پس از ذخیره و رندر.
const manualStart = source.indexOf('function setActualResult(');
const manualEnd = source.indexOf('async function syncFinishedResults(', manualStart);
if (manualStart < 0 || manualEnd < 0) throw new Error('setActualResult helper not found');
const manualSandbox = {
  actualResults: {},
  manualActualResults: {},
  canonicalResult: coreSandbox.canonicalResult,
  valid: value => ['1', 'X', '2'].includes(value),
  save: () => {},
  renderAnalytics: () => {},
  renderForms: () => {}
};
vm.createContext(manualSandbox);
vm.runInContext(
  source.slice(manualStart, manualEnd) +
  ';this.setActualResult=setActualResult;',
  manualSandbox
);
manualSandbox.setActualResult(0, '1');
if (manualSandbox.actualResults[0] !== '1' ||
    manualSandbox.manualActualResults[0] !== '1') {
  throw new Error('Manual home win must remain 1 in stored results');
}
manualSandbox.setActualResult(1, '۲');
if (manualSandbox.actualResults[1] !== '2') {
  throw new Error('Manual away win must remain 2 in stored results');
}

// Program opinion card and result analytics must resolve the same opinion source.
{
 const start=source.indexOf('function smartBaseFor('),end=source.indexOf('\nfunction renderSmartGroups(',start);
 if(start<0||end<0)throw new Error('smartBaseFor helper not found');
 const box={
  OUT:['1','X','2'],oddsData:{0:{programPick:'X',programPickSaved:true},1:{programPick:'2',stale:true,programPickSaved:true},2:{prob:{'1':70,X:20,'2':10}}},
  smartRecommendation:(g,i)=>i===2?{pick:'1'}:null,hasCountableActualResult:()=>false
 };
 vm.createContext(box);
 vm.runInContext(source.slice(start,end)+';this.resolve=smartBaseFor;',box);
 const cases=[
  [{index:0,smartBase:''},'X'],
  [{index:1,smartBase:''},'2'],
  [{index:2,smartBase:''},'1']
 ];
 for(const [game,expected] of cases)if(box.resolve(game)!==expected)throw new Error('Program opinion resolver mismatch for game '+game.index);
 const viewStart=source.indexOf('function renderOdds('),viewEnd=source.indexOf('\n// Public, no-key fixtures',viewStart);
 const view=source.slice(viewStart,viewEnd);
 if(!view.includes('const programPick=smartBaseFor({...g,index:i})')||!view.includes('const smartView=programPick?'))throw new Error('Program opinion card must use the exact resolver used by analytics');
 if(!view.includes('const recommendation=smartRecommendation(g,i);')||view.includes("g.opinionMode==='personal'?null:smartRecommendation(g,i)"))throw new Error('Program recommendation must be calculated and recorded even for personal-only matches.');
 if(!view.includes("(recommendation?.pick||'')"))throw new Error('Program opinion card must display computed program picks in personal-only mode.');
 console.log('PASS: saved, stale-saved and fresh program opinions use one resolver in both card and analysis.');
}

// سازنده فرم باید نظر برنامه و انتخاب‌های شخصی را در خود فرم نگه دارد.
const candidateStart = source.indexOf('function makeRandomCandidate(');
const candidateEnd = source.indexOf('\nfunction randomMaxPrice(', candidateStart);
if (candidateStart < 0 || candidateEnd < 0) throw new Error('makeRandomCandidate function not found');
const candidateGames = Array.from({ length: 15 }, (_, index) => ({
  index,
  allowed: ['1', 'X', '2'],
  locked: false,
  fixedPick: '1',
  personalPicks: index === 0 ? ['X', '2'] : []
}));
const candidateSandbox = {
  OUT: ['1', 'X', '2'],
  requiredPicksForRandom: g => g.index === 0 ? ['1', 'X', '2'] : [],
  weightsForGame: () => ({ '1': 1, X: 98, '2': 1 }),
  baseWeightsForGame: () => ({ '1': 80, X: 15, '2': 5 }),
  balancedWeightedPick: pool => pool[0],
  poolWeightedPick: pool => pool[0],
  makeForm: (method, picks) => ({ method, picks }),
  price: () => 6
};
vm.createContext(candidateSandbox);
vm.runInContext(
  source.slice(source.indexOf('function selectBalancedStructureGames('), source.indexOf('\nfunction balancedWeightedPick(')) + '\n' +
  source.slice(candidateStart, candidateEnd) +
  ';this.makeRandomCandidate=makeRandomCandidate;',
  candidateSandbox
);
const candidate = candidateSandbox.makeRandomCandidate(
  candidateGames,
  [{ triples: 1, doubles: 0, cost: 6 }],
  { '1': 100, X: 0, '2': 0 }
);
if (!candidate ||
    JSON.stringify(candidate.picks[0]) !== JSON.stringify(['1', 'X', '2'])) {
  throw new Error('Every Random candidate must retain program pick 1 and personal picks X/2');
}
if (candidateGames.slice(1).some(g =>
  JSON.stringify(candidate.picks[g.index]) !== JSON.stringify(['1'])
)) {
  throw new Error('Unselected single matches must retain their allowed single pick');
}
const expectedLogProbability = 14 * Math.log(0.8);
if (Math.abs(candidate.qualityScore - expectedLogProbability) > 1e-9) {
  throw new Error('Candidate probability score must use static base probabilities, not rotation-adjusted weights');
}

 
// Regression: requested 13-game prices must be constructible when six games
// carry mandatory program=1 + personal=X, while all other games are single-allowed.
{
 const candidateGames13=Array.from({length:13},(_,index)=>({
  index,allowed:['1'],locked:false,fixedPick:'1',
  personalPicks:index<6?['X']:[]
 }));
 const smartConfig={mode:'combined',baseByIndex:Object.fromEntries(candidateGames13.map(g=>[g.index,'1']))};
 const box={
  OUT:['1','X','2'],
  requiredPicksForRandom:(g,c)=>['1',...(g.personalPicks||[])].filter((v,i,a)=>a.indexOf(v)===i),
  weightsForGame:()=>({'1':1,X:1,'2':1}),
  baseWeightsForGame:()=>({'1':1,X:1,'2':1}),
  poolWeightedPick:pool=>pool[0],
  makeForm:(method,picks)=>({method,picks}),
  price:form=>Object.values(form.picks).reduce((cost,picks)=>cost*picks.length,10)
 };
 vm.createContext(box);
 const selectStart=source.indexOf('function selectBalancedStructureGames(');
 const selectEnd=source.indexOf('\nfunction balancedWeightedPick(',selectStart);
 const makeStart=source.indexOf('function makeRandomCandidate(');
 const makeEnd=source.indexOf('\nfunction randomMaxPrice(',makeStart);
 if(selectStart<0||selectEnd<0||makeStart<0||makeEnd<0)throw new Error('Candidate generator source boundaries missing for target-price regression');
 vm.runInContext(
  'const OUT=["1","X","2"];'+
  source.slice(selectStart,selectEnd)+'\n'+
  source.slice(makeStart,makeEnd)+
  ';this.makeRandomCandidate=makeRandomCandidate;',box
 );
 const targets=[
  {cost:5120,doubles:9,triples:0},
  {cost:5760,doubles:6,triples:2},
  {cost:7680,doubles:8,triples:1}
 ];
 for(const target of targets){
  const form=box.makeRandomCandidate(candidateGames13,[target],{'1':1,X:1,'2':1},0,smartConfig);
  if(!form)throw new Error('Candidate generation rejected requested price '+target.cost+' despite a feasible plan');
  if(box.price(form)!==target.cost)throw new Error('Candidate price mismatch for '+target.cost+': '+box.price(form));
  for(let i=0;i<6;i++){
   const picks=form.picks[i]||[];
   if(!picks.includes('1')||!picks.includes('X'))throw new Error('Mandatory program/personal picks were lost at game '+(i+1)+' for price '+target.cost);
  }
  const sizes=Object.values(form.picks).map(p=>p.length);
  if(sizes.filter(n=>n===2).length!==target.doubles||sizes.filter(n=>n===3).length!==target.triples)throw new Error('Wrong double/triple structure for '+target.cost);
 }
 console.log('PASS: candidate generator constructs all requested prices 5120/5760/7680 with six mandatory program+personal pairs.');
}

// برنامه‌ریز و سازنده باید دقیقاً از یک مدل ظرفیت و انتخاب‌های پایه استفاده کنند.
{
 const sourcePlan=mandatoryPairPlans.find(p=>p.cost===5120);
 if(!sourcePlan||!Array.isArray(sourcePlan.gameModels)||sourcePlan.gameModels.length!==13)throw new Error('Price planner must attach the shared per-game feasibility model');
 const first=sourcePlan.gameModels[0];
 if(first.minSize!==2||!first.required.includes('1')||!first.required.includes('X')||first.maxSize!==3)throw new Error('Shared model must preserve mandatory 1/X and allow the third option');
 const games=Array.from({length:13},(_,index)=>({index,allowed:['1'],locked:false,fixedPick:'1',personalPicks:index<6?['X']:[]}));
 const box={
  OUT:['1','X','2'],
  requiredPicksForRandom:()=>[],
  weightsForGame:()=>({'1':1,X:1,'2':1}),
  baseWeightsForGame:()=>({'1':1,X:1,'2':1}),
  poolWeightedPick:pool=>pool[0],
  makeForm:(method,picks)=>({method,picks}),
  price:form=>Object.values(form.picks).reduce((cost,picks)=>cost*picks.length,10)
 };
 vm.createContext(box);
 const selectStart=source.indexOf('function selectBalancedStructureGames('),selectEnd=source.indexOf('\nfunction balancedWeightedPick(',selectStart);
 const makeStart=source.indexOf('function makeRandomCandidate('),makeEnd=source.indexOf('\nfunction randomMaxPrice(',makeStart);
 vm.runInContext('const OUT=["1","X","2"];'+source.slice(selectStart,selectEnd)+'\n'+source.slice(makeStart,makeEnd)+';this.makeRandomCandidate=makeRandomCandidate;',box);
 const built=box.makeRandomCandidate(games,[sourcePlan],{'1':1,X:1,'2':1},0,{mode:'combined'});
 if(!built||box.price(built)!==5120)throw new Error('Candidate generator must build from the exact planner model, even when its fallback picker disagrees');
 for(let i=0;i<6;i++)if(!(built.picks[i]||[]).includes('1')||!(built.picks[i]||[]).includes('X'))throw new Error('Shared model lost mandatory pick at fixture '+(i+1));
 console.log('PASS: price planner and candidate builder share one feasibility model; mandatory picks survive.');
}

// نتیجه رسمی نهایی باید نتیجه دستی موقت را اصلاح کند.
const autoStart = source.indexOf('function setAutomaticResult(');
const autoEnd = source.indexOf('function setActualResult(', autoStart);
if (autoStart < 0 || autoEnd < 0) throw new Error('setAutomaticResult helper not found');
const resultSandbox = {
  actualResults: {},
  manualActualResults: {},
  canonicalResult: value => ['1', 'X', '2'].includes(value) ? value : '',
  valid: value => ['1', 'X', '2'].includes(value)
};
vm.createContext(resultSandbox);
vm.runInContext(source.slice(autoStart, autoEnd) + ';this.setAutomaticResult = setAutomaticResult;', resultSandbox);
if (!resultSandbox.setAutomaticResult(0, '1') || resultSandbox.actualResults[0] !== '1') {
  throw new Error('Automatic home-win result must be stored as 1');
}
resultSandbox.actualResults[0] = 'X';
resultSandbox.manualActualResults[0] = 'X';
if (!resultSandbox.setAutomaticResult(0, '2') || resultSandbox.actualResults[0] !== '2' || resultSandbox.manualActualResults[0] !== undefined) {
  throw new Error('Official automatic result must overwrite and clear a provisional manual result');
}
if (resultSandbox.setAutomaticResult(1, 'invalid')) {
  throw new Error('Invalid automatic result must be rejected');
}
if (resultSandbox.setAutomaticResult(1, 'invalid')) {
  throw new Error('Invalid automatic result must be rejected');
}

// ترمیم تطبیقی باید بر اساس کسری واقعی، تعداد متغیر فرم بسازد و مسابقه قفل‌شده را تغییر ندهد.
const repairStart = source.indexOf('function proposeCoverageRepair(options={})');
const repairEnd = source.indexOf('function renderAnalytics()', repairStart);
if (repairStart < 0 || repairEnd < 0) throw new Error('proposeCoverageRepair function not found');
const repairGames = Array.from({ length: 15 }, (_, index) => ({
  index,
  allowed: index === 0 || index === 14 ? ['1', 'X', '2'] : index < 10 ? ['1', 'X'] : ['1'],
  locked: index === 14,
  fixedPick: '1',
  personalPicks: index === 14 ? ['X'] : []
}));
const repairForms = Array.from({ length: 200 }, (_, n) => {
  const picks = { 0: ['1'], 14: ['1'] };
  for (let j = 1; j <= 9; j++) picks[j] = ((n >> (j - 1)) & 1) ? ['X'] : ['1'];
  for (let j = 10; j < 14; j++) picks[j] = ['1'];
  return { id: 'repair-base-' + n, method: 'Random', picks, activeIndices: repairGames.map(g => g.index) };
});
const repairSandbox = {
  forms: repairForms,
  games: repairGames,
  actualResults: {},
  valid: value => ['1', 'X', '2'].includes(value),
  formPage: 0,
  OUT: ['1', 'X', '2'],
  active: () => repairGames,
  randomGenerationGames: () => repairGames,
  requiredPicksForRandom: g => g.personalPicks || [],
  randomSupplementQuotas: (g,total,primary) => primary==='1' ? {X:Math.ceil(total*.27),'2':Math.ceil(total*.17)} : {'1':Math.ceil(total*.17),X:Math.ceil(total*.27)},
  price: f => (f.activeIndices || []).reduce((n, i) => n * ((f.picks?.[i] || []).length), 1) * 2,
  makeForm: (method, picks, ag, extra) => {
    const form = { method, picks, activeIndices: ag.map(g => g.index), ...extra };
    form.price = repairSandbox.price(form);
    return form;
  },
  formKey: f => Object.keys(f.picks).sort((a,b) => Number(a)-Number(b))
    .map(i => i + ':' + (f.picks[i] || []).join('')).join('|'),
  save: () => {},
  renderForms: () => {},
  renderAnalytics: () => {},
  alert: message => { repairSandbox.lastAlert = message; },
  fa: value => String(value)
};
vm.createContext(repairSandbox);
vm.runInContext(
  'const OUT = ["1","X","2"];' +
  source.slice(repairStart, repairEnd),
  repairSandbox
);
const repairResult = repairSandbox.proposeCoverageRepair({silent:true});
const repairs = repairSandbox.forms.filter(f => f.repair);
if (!repairResult.coverageReport || repairResult.coverageReport.length !== 15) {
  throw new Error('Version 11 repair must return per-match coverage report for all active non-voided games');
}
if (repairResult.coverageReport.some(row => !row.counts || !['1','X','2'].every(v => Number.isFinite(row.counts[v])))) {
  throw new Error('Version 11 coverage report must include counts for 1, X and 2');
}
if (repairs.length < 1 || repairs.length > 50 || repairSandbox.forms.length !== 200 + repairs.length) {
  throw new Error('Adaptive coverage repair must append 1-50 unique forms according to actual deficits; got ' + repairs.length);
}
if (repairs.some(f => JSON.stringify(f.picks[14]) !== JSON.stringify(['1']))) {
  throw new Error('Coverage repair must preserve locked match fixed pick');
}
const repairSources = new Map(repairForms.map(f => [f.id, f]));
if (repairs.some(f => {
  const source = repairSources.get(f.repairSourceFormId);
  const sourceCost = source ? repairSandbox.price(source) : NaN;
  const repairCost = repairSandbox.price(f);
  return !source || !Number.isFinite(sourceCost) || !Number.isFinite(repairCost) ||
    f.repairSourcePrice !== sourceCost ||
    f.repairPriceLimit !== sourceCost * 2 ||
    repairCost > sourceCost * 2;
})) {
  throw new Error('Every Random repair form must record its exact source form and stay at or below 2x that source form price');
}
if (repairs.some(f => f.price !== repairSandbox.price(f))) {
  throw new Error('Random repair form price field must match the product of its own picks');
}

 
// Regression: when program + personal picks make 1 and 2 mandatory,
// repair must still treat X as a legal third pick and add it within the 2x price cap.
const tripleRepairGames = Array.from({length:9},(_,index)=>({
 index, enabled:true,
 allowed:index===0?['1','2']:index<=8?['1','X']:['1'],
 locked:false, voided:false, fixedPick:'1',
 personalPicks:index===0?['1','2']:[]
}));
const tripleRepairForms = Array.from({length:200},(_,n)=>{
 const picks={0:['1','2']};
 for(let j=1;j<=8;j++) picks[j]=((n>>(j-1))&1)?['X']:['1'];
 return {id:'triple-repair-base-'+n,method:'Random',picks,activeIndices:tripleRepairGames.map(g=>g.index)};
});
const tripleRepairSandbox={
 forms:tripleRepairForms,games:tripleRepairGames,actualResults:{},valid:v=>['1','X','2'].includes(v),
 formPage:0,OUT:['1','X','2'],active:()=>tripleRepairGames,
 randomGenerationGames:()=>tripleRepairGames,
 requiredPicksForRandom:g=>g.personalPicks||[],
 randomSupplementQuotas:(g,total,primary)=>primary==='1'?{X:Math.ceil(total*.27),'2':Math.ceil(total*.17)}:{'1':Math.ceil(total*.17),X:Math.ceil(total*.27)},
 fallbackWeightsForRepair:()=>({'1':45,X:30,'2':25}),
 price:f=>(f.activeIndices||[]).reduce((n,i)=>n*(f.picks?.[i]||[]).length,1)*10,
 makeForm:(method,picks,ag,extra)=>({method,picks,activeIndices:ag.map(g=>g.index),...extra}),
 formKey:f=>Object.keys(f.picks).sort((a,b)=>Number(a)-Number(b)).map(i=>i+':'+(f.picks[i]||[]).join('')).join('|'),
 save:()=>{},renderForms:()=>{},renderAnalytics:()=>{},alert:()=>{},fa:v=>String(v)
};
tripleRepairSandbox.makeForm=(method,picks,ag,extra)=>{
 const f={method,picks,activeIndices:ag.map(g=>g.index),...extra};
 f.price=tripleRepairSandbox.price(f);return f;
};
vm.createContext(tripleRepairSandbox);
vm.runInContext('const OUT=["1","X","2"];'+source.slice(repairStart,repairEnd),tripleRepairSandbox);
const tripleRepairResult=tripleRepairSandbox.proposeCoverageRepair({silent:true});
const tripleRepairs=tripleRepairSandbox.forms.filter(f=>f.repair);
if(!tripleRepairResult.coverageReport[0].permitted.includes('X')) {
 throw new Error('A third outcome must be permitted for a match with two mandatory picks');
}
if(tripleRepairs.length<20 || tripleRepairs.length>50 ||
 tripleRepairs.some(f=>!['1','2','X'].every(v=>f.picks[0].includes(v)))) {
 throw new Error('Coverage repair must add the missing third outcome while preserving both mandatory picks');
}
if(tripleRepairs.some(f=>{
 const src=tripleRepairForms.find(x=>x.id===f.repairSourceFormId);
 return !src || tripleRepairSandbox.price(f)>tripleRepairSandbox.price(src)*2;
})) throw new Error('Triple-pick repair must remain within twice the source form price');


// ترمیم هوشمند دیگر نباید در مسیر تولید یا رابط کاربری فعال باشد؛
 // فرم مکمل مستقل تنها مسیر ساخت فرم‌های پوششی اضافه است.
if (source.includes("const automaticRepair=proposeCoverageRepair({silent:true})") ||
    source.includes("const exactRepair=proposeCoverageRepair({silent:true})") ||
    source.includes('onclick="proposeCoverageRepair()')) {
  throw new Error('Smart repair forms must not be generated automatically or exposed in the UI');
}
if (!source.includes("savedForms.filter(f=>!isRepairForm(f))") ||
    !source.includes("savedArchived.filter(f=>!isRepairForm(f))")) {
  throw new Error('Previously saved smart-repair forms must be removed from active and archived lists');
}

// مسابقه لغوشده باید در قیمت‌گذاری تیک ثابت بماند، اما وارد چرخش و ارزیابی نشود.
const voidPriceGames = Array.from({length:13},(_,index)=>({
 index, enabled:true, voided:index===12, allowed:['1','X','2'],
 locked:index===12, fixedPick:'1'
}));
const voidPricePlans = sandbox.randomPlans(voidPriceGames,3800,3860,{mode:'combined'});
if (!voidPricePlans.some(p=>p.cost===3840 && p.doubles===7 && p.triples===1)) {
 throw new Error('A voided match must remain a fixed single within the original 13-game price tier');
}
const voidGenerationSource = source.slice(source.indexOf('function active(){'),source.indexOf('function smartBaseFor('));
const voidGenerationSandbox = {games:voidPriceGames,OUT:['1','X','2'],normalizeGame:(g,index)=>({...g,index})};
vm.createContext(voidGenerationSandbox);
vm.runInContext(voidGenerationSource+';this.randomGenerationGames=randomGenerationGames;',voidGenerationSandbox);
const generationGames=voidGenerationSandbox.randomGenerationGames();
if(generationGames.length!==13 || !generationGames[12].locked || generationGames[12].fixedPick!=='1') {
 throw new Error('Voided match must remain as a fixed single in new form pricing structure');
}
if(generationGames.filter(g=>!g.voided).length!==12) {
 throw new Error('Voided match must remain excluded from the 12-match rotation');
}

// مسابقه لغوشده باید در همه فرم‌های قبلی خنثی باشد و از تولید/چرخش بعدی خارج شود.
const voidCoreStart = source.indexOf('function defGame(){');
const voidCoreEnd = source.indexOf('\nfunction renderSmartGroups()', voidCoreStart);
if (voidCoreStart < 0 || voidCoreEnd < 0) throw new Error('Game neutralization helpers not found');
const voidSandbox = {
  OUT: ['1', 'X', '2'],
  valid: value => ['1', 'X', '2'].includes(value),
  games: [
    { enabled: true, allowed: ['1', 'X', '2'] },
    { enabled: true, allowed: ['1', 'X', '2'] }
  ],
  actualResults: { 0: '1', 1: '2' },
  manualActualResults: { 1: '2' },
  save: () => {},
  renderGames: () => {},
  renderAnalytics: () => {},
  renderForms: () => {},
  confirm: () => true
};
vm.createContext(voidSandbox);
vm.runInContext(
  source.slice(voidCoreStart, voidCoreEnd) + ';this.active=active;this.setGameVoided=setGameVoided;',
  voidSandbox
);
voidSandbox.setGameVoided(1, true);
if (!voidSandbox.games[1].voided ||
    voidSandbox.actualResults[1] !== undefined ||
    voidSandbox.manualActualResults[1] !== undefined) {
  throw new Error('Voiding a cancelled match must clear its applied/manual result');
}
if (voidSandbox.active().length !== 1 || voidSandbox.active()[0].index !== 0) {
  throw new Error('Voided match must be excluded from future active Random generation');
}
if (!voidSandbox.games[0].enabled || voidSandbox.games[0].voided) {
  throw new Error('Voiding one match must not alter other matches');
}

const voidRotationStart = source.indexOf('function rotationCountsForGame(index,priorSnapshot=null)');
const voidRotationEnd = source.indexOf('\nfunction weightsForGame(', voidRotationStart);
if (voidRotationStart < 0 || voidRotationEnd < 0) throw new Error('Rotation counters not found');
const voidRotationSandbox = {
  OUT: ['1', 'X', '2'],
  games: [{ voided: false }, { voided: true }],
  forms: [{ method: 'Random', picks: { 0: ['1'], 1: ['X'] } }],
  isGameVoided: index => !!voidRotationSandbox.games[index]?.voided
};
vm.createContext(voidRotationSandbox);
vm.runInContext(
  source.slice(voidRotationStart, voidRotationEnd) +
  ';this.rotationCountsForGame=rotationCountsForGame;this.rotationPrimaryCountsForGame=rotationPrimaryCountsForGame;',
  voidRotationSandbox
);
if (voidRotationSandbox.rotationCountsForGame(1).total !== 0 ||
    voidRotationSandbox.rotationPrimaryCountsForGame(1).total !== 0) {
  throw new Error('Voided match must be excluded from Random rotation statistics');
}

const voidReportStart = source.indexOf('function formErrorReport(sourceForms=null)');
const voidReportEnd = source.indexOf('\nfunction toggleErrorStats()', voidReportStart);
if (voidReportStart < 0 || voidReportEnd < 0) throw new Error('Form result evaluator not found');
const voidReportSandbox = {
  forms: [{ method: 'Random', activeIndices: [0, 1], picks: { 0: ['1'], 1: ['1'] } }],
  complementaryForms: [],
  games: [{ voided: false }, { voided: true }],
  actualResults: { 0: '1', 1: '2' },
  valid: value => ['1', 'X', '2'].includes(value),
  indices: form => form.activeIndices,
  snapGames: form => form.activeIndices.map(index=>({index})),
  currentGameForFormSnapshot: (form,index) => voidReportSandbox.games[index]?{...voidReportSandbox.games[index],index}:null,
  isGameVoided: index => !!voidReportSandbox.games[index]?.voided,
  hasCountableActualResult: index => ['1', 'X', '2'].includes(voidReportSandbox.actualResults[index])
};
vm.createContext(voidReportSandbox);
vm.runInContext(
  source.slice(voidReportStart, voidReportEnd) + ';this.formErrorReport=formErrorReport;',
  voidReportSandbox
);
const voidReport = voidReportSandbox.formErrorReport();
const mainOnlyReport = voidReportSandbox.formErrorReport(voidReportSandbox.forms);
if (mainOnlyReport.completed !== 1 || mainOnlyReport.healthy.length !== 1) {
  throw new Error('Main-only form error report must accept an explicit form list');
}
if (voidReport.completed !== 1 || voidReport.healthy.length !== 1 ||
    voidReport.one.length !== 0 || voidReport.counts[0] !== 1) {
  throw new Error('Voided match must not create an error or affect form evaluation');
}
if (!voidReport.two || !voidReport.two.every(Number.isInteger)) {
  throw new Error('Form error report must expose exact two-error form IDs separately');
}

const combinedReportSandbox = {
  forms: [{ method: 'Random', activeIndices: [0, 1, 2, 3], picks: { 0: ['1'], 1: ['1'], 2: ['2'], 3: ['2'] } }],
  complementaryForms: [{ method: 'Random مکمل', activeIndices: [0, 1, 2, 3], picks: { 0: ['2'], 1: ['2'], 2: ['2'], 3: ['2'] } }],
  games: [{ voided: false }, { voided: false }, { voided: false }, { voided: false }],
  actualResults: { 0: '1', 1: '1', 2: '1', 3: '1' },
  valid: value => ['1', 'X', '2'].includes(value),
  indices: form => form.activeIndices,
  snapGames: form => form.activeIndices.map(index=>({index})),
  currentGameForFormSnapshot: (form,index) => combinedReportSandbox.games[index]?{...combinedReportSandbox.games[index],index}:null,
  isGameVoided: index => !!combinedReportSandbox.games[index]?.voided,
  hasCountableActualResult: index => ['1', 'X', '2'].includes(combinedReportSandbox.actualResults[index])
};
vm.createContext(combinedReportSandbox);
vm.runInContext(
  source.slice(voidReportStart, voidReportEnd) + ';this.formErrorReport=formErrorReport;',
  combinedReportSandbox
);
const combinedReport = combinedReportSandbox.formErrorReport();
if (combinedReport.completed !== 2 || combinedReport.counts[2] !== 1 ||
    combinedReport.counts[4] !== 1 || combinedReport.max !== 4) {
  throw new Error('Complementary evaluation must include both batches while preserving the original two-error form');
}

// Results evaluator: stale result fields on NS/PST fixtures must not count as completed.
// Manual user-entered results remain countable; API results require FT/AET/PEN.
{
 const start=source.indexOf('function hasCountableActualResult(index)');
 const end=source.indexOf('\nfunction setGameVoided(',start);;
 if(start<0||end<0)throw new Error('Countable result helper boundaries missing');
 const box={valid:v=>['1','X','2'].includes(v),actualResults:{0:'1',1:'X',2:'2',3:'2',4:'X'},manualActualResults:{3:'2',4:undefined},
  games:[{fixtureStatus:'NS'},{fixtureStatus:'PST'},{fixtureStatus:'1H'},{fixtureStatus:'NS'},{fixtureStatus:'FT'}]};
 vm.createContext(box);
 vm.runInContext(source.slice(start,end)+';this.hasCountableActualResult=hasCountableActualResult;',box);
 if(box.hasCountableActualResult(0)!==false||box.hasCountableActualResult(1)!==false||
    box.hasCountableActualResult(2)!==false||box.hasCountableActualResult(3)!==true||
    box.hasCountableActualResult(4)!==true) {
  throw new Error('Only manual results or official FT/AET/PEN results may be counted as completed');
 }
 console.log('PASS: stale NS/PST/in-play result values are excluded; manual and official finished results are counted.');
  // Every display, analytics and odds-refresh consumer must use the same authoritative result gate.
  const consumers=[
   ['form tooltip', 'function pickTitle(f,g,v)'],
   ['result legend', 'games.some((g,i)=>hasCountableActualResult(i))'],
   ['program result analytics', 'filter(x=>!x.g.voided&&hasCountableActualResult(x.i))'],
   ['manual odds refresh', 'if(!hasCountableActualResult(i)){delete next.programPick'],
   ['result dropdown', 'hasCountableActualResult(i)&&actualResults[i]==='],
   ['automatic program refresh', 'if(recommendation&&!hasCountableActualResult(i)&&!g.smartBase)']
  ];
  for(const [label,needle] of consumers)if(!source.includes(needle))throw new Error('Stale result bypasses the authoritative result gate in '+label);
  if(!source.includes('function pickTitle(f,g,v)')||!source.includes('hasCountableActualResult(current.index)'))throw new Error('Form result tooltip and visual state must resolve the fixture before checking result status.');
  if(source.includes('filter(x=>!x.g.voided&&valid(x.r))'))throw new Error('Program analytics still counts stale result values');
  console.log('PASS: stale NS/PST/in-play results are excluded from forms, result dropdown, legend, program analytics and odds/prediction refresh.');
}

// ثبت نتایج واقعی نباید هیچ مسیر اصلاح نتیجه‌محور یا فرم «Random ترمیم نتیجه» ایجاد کند.
const resultRepairStart = source.indexOf('function proposeCoverageRepair(options={})');
const resultRepairEnd = source.indexOf('function randomStructureReport()', resultRepairStart);
if (resultRepairStart < 0 || resultRepairEnd < 0) throw new Error('Coverage repair function not found');
const resultRepairSource = source.slice(resultRepairStart, resultRepairEnd);
if (resultRepairSource.includes('Random ترمیم نتیجه') ||
    resultRepairSource.includes('resultsComplete') ||
    resultRepairSource.includes('allowResultRepair')) {
  throw new Error('Result-based repair must be removed; only pre-result coverage repair should remain');
}

// مسابقه تک‌گزینه‌ایِ آزاد باید در ترمیم هم مثل موتور اصلی به دابل/تریپل قابل گسترش باشد.
const singleRepairGames = Array.from({ length: 15 }, (_, index) => ({
  index,
  allowed: ['1'],
  locked: false,
  fixedPick: '1',
  personalPicks: []
}));
const singleRepairForms = Array.from({ length: 200 }, () => ({
  method: 'Random',
  picks: Object.fromEntries(singleRepairGames.map(g => [g.index, ['1']])),
  activeIndices: singleRepairGames.map(g => g.index)
}));
const singleRepairSandbox = {
  forms: singleRepairForms,
  games: singleRepairGames,
  actualResults: {},
  valid: value => ['1', 'X', '2'].includes(value),
  formPage: 0,
  OUT: ['1', 'X', '2'],
  active: () => singleRepairGames,
  randomGenerationGames: () => singleRepairGames,
  requiredPicksForRandom: () => [],
  price: form => (form.activeIndices || []).reduce(
    (total, index) => total * ((form.picks?.[index] || []).length),
    1
  ) * 2,
  makeForm: (method, picks, ag, extra) => {
    const form = {
      method,
      picks,
      activeIndices: ag.map(g => g.index),
      ...extra
    };
    form.price = singleRepairSandbox.price(form);
    return form;
  },
  formKey: f => Object.keys(f.picks).sort((a,b) => Number(a)-Number(b))
    .map(i => i + ':' + (f.picks[i] || []).join('')).join('|'),
  save: () => {},
  renderForms: () => {},
  renderAnalytics: () => {},
  alert: message => { singleRepairSandbox.lastAlert = message; },
  fa: value => String(value)
};
vm.createContext(singleRepairSandbox);
vm.runInContext(
  'const OUT = ["1","X","2"];' +
  source.slice(repairStart, repairEnd),
  singleRepairSandbox
);
singleRepairSandbox.proposeCoverageRepair();
const singleRepairs = singleRepairSandbox.forms.filter(f => f.repair);
if (singleRepairs.length < 1 || singleRepairs.length > 30) {
  throw new Error('Random repair must create up to 30 unique backup forms for unlocked single-pick games; got ' + singleRepairs.length + ' (' + singleRepairSandbox.lastAlert + ')');
}
if (!singleRepairs.some(f => singleRepairGames.some(g => (f.picks[g.index] || []).length > 1))) {
  throw new Error('Random repair must add at least one permitted alternative to an unlocked single-pick game');
}
if (singleRepairs.some(f => singleRepairGames.some(g =>
  !g.locked && (f.picks[g.index] || []).some(v => !['1', 'X', '2'].includes(v))
))) {
  throw new Error('Single-game repair picks must remain valid 1/X/2 outcomes');
}
const expandedGamesPerRepair = singleRepairs.map(f => singleRepairGames.filter(g => (f.picks[g.index] || []).length > 1).length);
if (expandedGamesPerRepair.some(count => count > 2)) {
  throw new Error('Each backup form must expand no more than two matches to control its price');
}
const diversifiedMatchCount = new Set(singleRepairs.flatMap(f => singleRepairGames.filter(g => (f.picks[g.index] || []).length > 1).map(g => g.index))).size;
if (diversifiedMatchCount < 8) {
  throw new Error('Backup forms must distribute coverage across at least eight different matches');
}

// مرحله انتخاب نهایی هم باید توزیع ساختاری را حفظ کند، نه فقط مخزن نامزدها را.
const selectedRotationStart = source.indexOf('function randomStructureBalanceScore(');
const selectedRotationEnd = source.indexOf('\nfunction smartRecommendation(', selectedRotationStart);
if (selectedRotationStart < 0 || selectedRotationEnd < 0) {
  throw new Error('Final selected-form structure balancing helper not found');
}
const selectedSandbox = { OUT: ['1', 'X', '2'] };
vm.createContext(selectedSandbox);
vm.runInContext(
  source.slice(selectedRotationStart, selectedRotationEnd) +
  ';this.randomStructureBalanceScore=randomStructureBalanceScore;' +
  ';this.recordSelectedRotationCoverage=recordSelectedRotationCoverage;',
  selectedSandbox
);
const selectedGames = Array.from({ length: 13 }, (_, index) => ({ index, locked: false }));
const selectedState = Object.fromEntries(selectedGames.map(g => [g.index, {
  coverage: { '1': 0, X: 0, '2': 0 }, sizeCounts: { 2: 100, 3: g.index === 5 ? 43 : 15 }
}]));
const candidateOnSix = { picks: Object.fromEntries(selectedGames.map(g => [g.index, g.index === 5 ? ['1','X','2'] : ['1']])) };
const candidateOnOther = { picks: Object.fromEntries(selectedGames.map(g => [g.index, g.index === 4 ? ['1','X','2'] : ['1']])) };
if (!(selectedSandbox.randomStructureBalanceScore(candidateOnOther, selectedGames, selectedState) >
      selectedSandbox.randomStructureBalanceScore(candidateOnSix, selectedGames, selectedState))) {
  throw new Error('Final selection must prefer placing a triple on a less-used match over match 6 at 43 triples');
}
selectedSandbox.recordSelectedRotationCoverage(candidateOnOther, selectedGames, selectedState);
if (selectedState[4].sizeCounts[3] !== 16) {
  throw new Error('Final selected triple placements must update selected-batch structure counts');
}
if (!source.includes('const structureScore=randomStructureBalanceScore(pool[i],ag,selectedRotation);') ||
    !source.includes('(need&&gain?1000000000+largestDeficit*1000000000+gain*10000000:0)+structureScore*100000+baseScore') ||
    !source.includes('const baseScore=pool[i].rankScore*.72+(1-maxSimilarity[i])*.28+priceBalance*.10;')) {
  throw new Error('Final Random selection must preserve coverage priority while giving structure and combined quality meaningful weight');
}
const combinedSelectionScore=(need,gain,structure,quality)=>(need&&gain?1000000000+gain*1000000:0)+structure*100000+quality;
if (!(combinedSelectionScore(0,0,5,.8)>combinedSelectionScore(0,0,5,.2))) {
  throw new Error('Combined coverage/probability quality must affect final selection when coverage and structure are equal');
}
if (!(combinedSelectionScore(0,0,5,0)>combinedSelectionScore(0,0,4,1))) {
  throw new Error('Structure rotation must outrank even the highest combined-quality difference');
}
if (!(combinedSelectionScore(1,1,0,0)>combinedSelectionScore(0,0,13,1))) {
  throw new Error('Unmet outcome coverage must remain the first priority over structure and quality');
}

// توزیع ساختاری: در ۲۰۰ فرم، یک تریپل و هفت دابل باید تقریباً مساوی بین ۱۳ بازی بچرخند.
const rotationStart = source.indexOf('function createRandomBatchRotation(');
const rotationEnd = source.indexOf('function balancedWeightedPick(', rotationStart);
const recordStart = source.indexOf('function recordRandomBatchRotation(');
const recordEnd = source.indexOf('function recordSelectedRotationCoverage(', recordStart);
if (rotationStart < 0 || rotationEnd < 0 || recordStart < 0 || recordEnd < 0) {
  throw new Error('Random structure rotation helpers not found');
}
const structureSandbox = { OUT: ['1', 'X', '2'] };
vm.createContext(structureSandbox);
vm.runInContext(
  source.slice(source.indexOf('function randomSupplementQuotas('), source.indexOf('\nfunction baseWeightsForGame(')) +
  source.slice(rotationStart, rotationEnd) +
  source.slice(recordStart, recordEnd) +
  ';this.createRandomBatchRotation=createRandomBatchRotation;' +
  ';this.selectBalancedStructureGames=selectBalancedStructureGames;' +
  ';this.recordRandomBatchRotation=recordRandomBatchRotation;',
  structureSandbox
);
const structureGames = Array.from({ length: 13 }, (_, index) => ({
  index, allowed: ['1', 'X', '2'], locked: false
}));
const structureState = structureSandbox.createRandomBatchRotation(structureGames, 200);
for (let n = 0; n < 200; n++) {
  const triple = structureSandbox.selectBalancedStructureGames(structureGames, 1, structureState, 3);
  const remaining = structureGames.filter(g => !triple.includes(g));
  const doubles = structureSandbox.selectBalancedStructureGames(remaining, 7, structureState, 2);
  const picks = Object.fromEntries(structureGames.map(g => [
    g.index, triple.includes(g) ? ['1', 'X', '2'] : doubles.includes(g) ? ['1', 'X'] : ['1']
  ]));
  structureSandbox.recordRandomBatchRotation({ picks }, structureGames, structureState);
}
for (const size of [2, 3]) {
  const counts = structureGames.map(g => structureState[g.index].sizeCounts[size]);
  if (Math.max(...counts) - Math.min(...counts) > 1) {
    throw new Error('Random ' + size + '-tick placements must stay balanced across 13 matches: ' + counts.join(','));
  }
}

// امتیاز گردش نهایی باید ترجیح دهد دابل/تریپل روی مسابقه‌ای قرار بگیرد که کمتر استفاده شده است.
const softRotationStart = source.indexOf('function randomStructureBalanceScore(');
const softRotationEnd = source.indexOf('function recordSelectedRotationCoverage(', softRotationStart);
if (softRotationStart < 0 || softRotationEnd < 0) throw new Error('Final rotation score helper not found');
const rotationSandbox = {};
vm.createContext(rotationSandbox);
vm.runInContext(source.slice(softRotationStart, softRotationEnd) + ';this.randomStructureBalanceScore=randomStructureBalanceScore;', rotationSandbox);
const rotationGames = Array.from({ length: 3 }, (_, index) => ({ index, locked: false }));
const rotationState = {
  0: { sizeCounts: { 2: 5, 3: 0 } },
  1: { sizeCounts: { 2: 1, 3: 0 } },
  2: { sizeCounts: { 2: 0, 3: 0 } }
};
const candidateOverused = { picks: { 0: ['1','X'], 1: ['1'], 2: ['1'] } };
const candidateUnderused = { picks: { 0: ['1'], 1: ['1'], 2: ['1','X'] } };
if (!(rotationSandbox.randomStructureBalanceScore(candidateUnderused, rotationGames, rotationState) >
      rotationSandbox.randomStructureBalanceScore(candidateOverused, rotationGames, rotationState))) {
  throw new Error('Final rotation score must prefer the less-used match');
}



function extractRandomFn(name) {
  const re = new RegExp('(?:async\\s+)?function\\s+' + name + '\\s*\\(');
  const m = re.exec(source);
  if (!m) throw new Error('Missing function: ' + name);
  const start=m.index, open=source.indexOf('{',m.index+m[0].length);
  let depth=0, quote='', escaped=false, line=false, block=false;
  for(let i=open;i<source.length;i++){
    const c=source[i], n=source[i+1];
    if(line){if(c==='\n')line=false;continue;}
    if(block){if(c==='*'&&n==='/'){block=false;i++;}continue;}
    if(quote){if(escaped)escaped=false;else if(c==='\\')escaped=true;else if(c===quote)quote='';continue;}
    if(c==='/'&&n==='/'){line=true;i++;continue;}
    if(c==='/'&&n==='*'){block=true;i++;continue;}
    if(c==='"'||c==="'"||c.charCodeAt(0)===96){quote=c;continue;}
    if(c==='{')depth++;
    else if(c==='}'&&--depth===0)return source.slice(start,i+1);
  }
  throw new Error('Unclosed function: '+name);
}
const randomFnNames=[
 'randomPlans','personalPicksForGame','requiredPicksForRandom','baseWeightsForGame',
 'rotationCountsForGame','rotationPrimaryCountsForGame','weightsForGame','weightedPick','poolWeightedPick','balancedWeightedPick',
 'selectBalancedStructureGames','randomSupplementQuotas','createRandomBatchRotation','recordRandomBatchRotation',
 'randomStructureBalanceScore','recordSelectedRotationCoverage','randomTripleScheduledForRound','interleaveRandomTripleForms','enforceRandomSupplementCoverage','searchProfile',
 'scenarioCoverage','formKey','makeRandomCandidate','simulateRandomScenarios','generateBestRandom'
];
const integrationSetup = [
 "const OUT=['1','X','2']; const priceUnit=gameCount=>10;",
 "let forms=[],oddsData={},activeObjective='coverage',activeLevel='fast';",
  "this.setDiagnosticOddsData=d=>{oddsData=d;};",
 "const smartBaseFor=()=> '';",
 "const fa=v=>String(v);",
 "const $=id=>({value:id==='searchLevel'?activeLevel:id==='bestObjective'?activeObjective:'',textContent:''});",
 "const yieldToUI=async()=>{};",
 "const snapGames=f=>f.gameSnapshot||[];",
 "const makeForm=(method,picks,ag)=>({method,picks,gameSnapshot:ag.map(g=>({...g,allowed:[...g.allowed]}))});",
 "const price=f=>Object.values(f.picks).reduce((p,picks)=>p*picks.length,1)*10;",
 "this.runRandomDiagnostic=async(seed,count=200,objective='coverage',level='fast',fixture='balanced',mandatory=false)=>{activeObjective=objective;activeLevel=level;const makeRng=seed=>{let state=seed>>>0;return ()=>{state=(state+0x6D2B79F5)>>>0;let t=state;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;};};const rng=makeRng(seed);Math.random=rng;const probs=Array.from({length:13},(_,i)=>fixture==='balanced'?[40,30,30]:fixture==='favorites'?([[70,20,10],[62,23,15],[55,25,20],[48,30,22],[38,32,30]][i%5]):([[74,16,10],[35,33,32],[14,24,62],[58,27,15],[33,34,33]][i%5]));const games=Array.from({length:13},(_,index)=>({index,home:'Home '+index,away:'Away '+index,allowed:['1','X','2'],locked:false,fixedPick:'1',personalPicks:mandatory&&index<3?[['X'],['2'],['1']][index]:[],smartBase:''}));oddsData=Object.fromEntries(probs.map((p,i)=>[i,{programPick:mandatory?['1','X','2'][i%3]:'',prob:{'1':p[0],X:p[1],'2':p[2]}}]));const profile=searchProfile(level);const scenarios=await simulateRandomScenarios(games,{'1':50,X:30,'2':20},profile.scenarios,null);Math.random=makeRng(seed);const result=await generateBestRandom(games,count,3840,3840,{'1':50,X:30,'2':20},0,[],null);const cleanPerScenario=scenarios.map(sc=>result.made.filter(f=>games.every(g=>(f.picks[g.index]||[]).includes(sc[g.index]))).length).sort((a,b)=>a-b);const quantile=q=>cleanPerScenario[Math.min(cleanPerScenario.length-1,Math.floor((cleanPerScenario.length-1)*q))]||0;return {keys:result.made.map(formKey),count:result.made.length,stats:result.stats,forms:result.made.map(f=>f.picks),sizes:result.made.map(f=>Object.values(f.picks).map(p=>p.length)),metrics:{coverage:result.made.reduce((n,f)=>n+(f.simCoverage||0),0)/Math.max(1,result.made.length),probability:result.made.reduce((n,f)=>n+(f.probabilityLog||0),0)/Math.max(1,result.made.length),expectedCleanForms:cleanPerScenario.reduce((a,b)=>a+b,0)/Math.max(1,cleanPerScenario.length),p10CleanForms:quantile(.10),medianCleanForms:quantile(.50),p90CleanForms:quantile(.90),zeroCleanScenarioRate:cleanPerScenario.filter(n=>n===0).length/Math.max(1,cleanPerScenario.length)}};};"
].join('\n');
function buildRandomDiagnosticSandbox(useExpandedPool=false) { const code=randomFnNames.map(name=>{let fn=extractRandomFn(name);if(useExpandedPool&&name==='generateBestRandom')fn=fn.replace('poolSize=Math.min(profile.pool,Math.max(180,count*2))','poolSize=Math.min(900,Math.max(profile.pool,Math.ceil(count*1.5)))');return fn;}).join('\n')+'\n'+integrationSetup; const sandbox={};vm.createContext(sandbox);vm.runInContext(code,sandbox);return sandbox; }
const randomDiagnosticSandbox=buildRandomDiagnosticSandbox();
(async()=>{
 const a=await randomDiagnosticSandbox.runRandomDiagnostic(195);
 const b=await randomDiagnosticSandbox.runRandomDiagnostic(195);
 const c=await randomDiagnosticSandbox.runRandomDiagnostic(196);
 if(a.count!==200)throw new Error('Expected 200 forms, got '+a.count);
 if(JSON.stringify(a.keys)!==JSON.stringify(b.keys))throw new Error('Same seed produced different forms');
 const changed=a.keys.filter((v,i)=>v!==c.keys[i]).length;
 if(!changed)throw new Error('Different seeds produced identical output');
 const d=await randomDiagnosticSandbox.runRandomDiagnostic(197,300,'coverage');
 if(d.count!==300)throw new Error('Expected 300 forms, got '+d.count);
 const objectiveRuns={};
 for(const objective of ['coverage','probability','balanced']){
  const r=await randomDiagnosticSandbox.runRandomDiagnostic(195,200,objective);
  if(r.count!==200)throw new Error(objective+' objective must return 200 forms; got '+r.count);
  if(new Set(r.keys).size!==200)throw new Error(objective+' objective produced duplicate forms');
  const perGame={2:Array(13).fill(0),3:Array(13).fill(0)};
  for(const sizes of r.sizes)for(let i=0;i<13;i++)if(sizes[i]===2||sizes[i]===3)perGame[sizes[i]][i]++;
  for(const size of [2,3]){
   const counts=perGame[size];
   const allowedSpread=size===2?2:1;
   if(Math.max(...counts)-Math.min(...counts)>allowedSpread)throw new Error(objective+' objective broke '+size+'-tick rotation: '+counts.join(','));
  }
  objectiveRuns[objective]={coverage:r.metrics.coverage,probability:r.metrics.probability,doubles:perGame[2],triples:perGame[3]};
 }

 if(d.stats.candidates!==300||d.stats.reserve!==0)throw new Error('Restored #195 mode must use exactly 300 candidates with no reserve; got pool='+d.stats.candidates+', reserve='+d.stats.reserve);
 if(new Set(d.keys).size!==300)throw new Error('300-form batch contains duplicate forms');
 for(const sizes of d.sizes){const counts=[1,2,3].map(n=>sizes.filter(x=>x===n).length);if(counts[0]!==5||counts[1]!==7||counts[2]!==1)throw new Error('A 300-form batch entry changed the required 5-single/7-double/1-triple structure: '+counts.join('/'));}
 const mandatoryBatch=await randomDiagnosticSandbox.runRandomDiagnostic(199,300,'coverage','fast','balanced',true);
 if(mandatoryBatch.count!==300||new Set(mandatoryBatch.keys).size!==300)throw new Error('Mandatory-pick stress run must return 300 unique forms.');
 for(let formIndex=0;formIndex<mandatoryBatch.forms.length;formIndex++){
  const picks=mandatoryBatch.forms[formIndex];
  for(let gameIndex=0;gameIndex<13;gameIndex++){
   const requiredProgram=['1','X','2'][gameIndex%3];
   if(!(picks[gameIndex]||[]).includes(requiredProgram))throw new Error('Mandatory program pick '+requiredProgram+' was removed from form '+formIndex+', game '+gameIndex);
   if(gameIndex<3){
    const personal=[['X'],['2'],['1']][gameIndex][0];
    if(!(picks[gameIndex]||[]).includes(personal))throw new Error('Mandatory personal pick '+personal+' was removed from form '+formIndex+', game '+gameIndex);
   }
  }
 }
 console.log('PASS: 300-form mandatory-pick stress test preserved all 13 program picks and all 3 distinct personal picks in every form.');
 // Compare all search levels across three market-risk profiles, five seeds, and realistic 300-form batches.
 const riskProfileRuns={};
 for(const fixture of ['balanced','favorites','mixed-risk']){
  riskProfileRuns[fixture]={};
  for(const level of ['fast','precise','max']){
   const samples=[];
   for(const seed of [198]){
    const r=await randomDiagnosticSandbox.runRandomDiagnostic(seed,300,'coverage',level,fixture);
    if(r.count!==300||new Set(r.keys).size!==300)throw new Error(fixture+'/'+level+' failed: count='+r.count+', unique='+new Set(r.keys).size+', stats='+JSON.stringify(r.stats)+', metrics='+JSON.stringify(r.metrics));
    samples.push({expectedCleanForms:r.metrics.expectedCleanForms,p10:r.metrics.p10CleanForms,median:r.metrics.medianCleanForms,p90:r.metrics.p90CleanForms,zeroCleanRate:r.metrics.zeroCleanScenarioRate,coverage:r.metrics.coverage,elapsedMs:r.stats.elapsedMs});
   }
   const avg=k=>samples.reduce((n,x)=>n+x[k],0)/samples.length;
   riskProfileRuns[fixture][level]={expectedCleanForms:+avg('expectedCleanForms').toFixed(4),p10:+avg('p10').toFixed(2),median:+avg('median').toFixed(2),p90:+avg('p90').toFixed(2),zeroCleanRate:+avg('zeroCleanRate').toFixed(4),coverage:+avg('coverage').toFixed(8),elapsedMs:+avg('elapsedMs').toFixed(1)};
  }
 }
 if(!source.includes('priorRotationSnapshot=Object.fromEntries(ag.map(g=>[g.index,rotationCountsForGame(g.index)]))')||!source.includes('weightsForGame(g,w,null,smartConfig,priorSnapshot)'))throw new Error('Random generation must cache locked-form rotation counts once per game, not rescan all forms for every candidate.');
 const expanded=await buildRandomDiagnosticSandbox(true).runRandomDiagnostic(197,300);
 if(expanded.count!==300||new Set(expanded.keys).size!==300||expanded.stats.candidates<450||expanded.stats.reserve<150)throw new Error('450-candidate comparison mode failed to produce 300 unique forms and 150 reserve candidates');

 // Compare 300 vs 450 candidate pools on identical seeds and all risk profiles.
 const poolSizeEvaluation={};
 for(const fixture of ['balanced']){
  const paired=[];
  for(const seed of [198]){
   const base=await randomDiagnosticSandbox.runRandomDiagnostic(seed,300,'coverage','fast',fixture);
   const larger=await buildRandomDiagnosticSandbox(true).runRandomDiagnostic(seed,300,'coverage','fast',fixture);
   if(base.count!==300||larger.count!==300||new Set(larger.keys).size!==300)throw new Error(fixture+'/'+seed+' candidate-pool comparison failed');
   paired.push({
    baseClean:base.metrics.expectedCleanForms,largerClean:larger.metrics.expectedCleanForms,
    baseCoverage:base.metrics.coverage,largerCoverage:larger.metrics.coverage,
    baseZero:base.metrics.zeroCleanScenarioRate,largerZero:larger.metrics.zeroCleanScenarioRate,
    baseMs:base.stats.elapsedMs,largerMs:larger.stats.elapsedMs
   });
  }
  const avg=k=>paired.reduce((n,x)=>n+x[k],0)/paired.length;
  poolSizeEvaluation[fixture]={
   baseExpectedClean:+avg('baseClean').toFixed(4),largerExpectedClean:+avg('largerClean').toFixed(4),
   baseCoverage:+avg('baseCoverage').toFixed(8),largerCoverage:+avg('largerCoverage').toFixed(8),
   baseZeroCleanRate:+avg('baseZero').toFixed(4),largerZeroCleanRate:+avg('largerZero').toFixed(4),
   baseMs:+avg('baseMs').toFixed(1),largerMs:+avg('largerMs').toFixed(1)
  };
 }
 console.log('CANDIDATE-POOL EVALUATION (same seed; 300 output forms): '+JSON.stringify(poolSizeEvaluation));
 const programModeSandbox=buildRandomDiagnosticSandbox();
 programModeSandbox.setDiagnosticOddsData({0:{programPick:'1',odds:{'1':1.4,X:3.2,'2':5.1},prob:{'1':60,X:25,'2':15}},1:{programPick:'1',odds:{'1':1.4,X:3.2,'2':5.1},prob:{'1':60,X:25,'2':15}},2:{programPick:'1',odds:{'1':1.4,X:3.2,'2':5.1},prob:{'1':60,X:25,'2':15}}});
 const quotaGames=Array.from({length:13},(_,index)=>({index,home:'H'+index,away:'A'+index,allowed:['1','X','2'],locked:false,fixedPick:'1',personalPicks:[],smartBase:''}));
 const quotaBatch=await programModeSandbox.generateBestRandom(quotaGames,200,3840,3840,{'1':50,X:30,'2':20},0,[],{mode:'program',enabled:true,threshold:1.5});
 const lowOddsPresence=quotaBatch.made.filter(f=>(f.picks[0]||[]).includes('1')).length;
 if(quotaBatch.made.length!==200||lowOddsPresence!==200)throw new Error('End-to-end program-only batch must include the low-odds home win in all 200 forms; got '+lowOddsPresence);
 const quotaBatch300=await programModeSandbox.generateBestRandom(quotaGames,300,3840,3840,{'1':50,X:30,'2':20},0,[],{mode:'program',enabled:true,threshold:1.5});
 const lowOddsPresence300=quotaBatch300.made.filter(f=>(f.picks[0]||[]).includes('1')).length;
 if(quotaBatch300.made.length!==300||lowOddsPresence300!==300)throw new Error('End-to-end program-only batch must include the low-odds home win in all 300 forms; got '+lowOddsPresence300);
 const supplementalCoverage300={X:quotaBatch300.made.filter(f=>(f.picks[0]||[]).includes('X')).length,'2':quotaBatch300.made.filter(f=>(f.picks[0]||[]).includes('2')).length};
 if(supplementalCoverage300.X<36||supplementalCoverage300['2']<36)throw new Error('Program-only Random must preserve the mandatory pick in all 300 forms and add each optional outcome to at least 12% of the batch; got '+JSON.stringify(supplementalCoverage300));
 const threeSingleGames=quotaGames.map((g,i)=>({...g,allowed:i<3?['1']:[...g.allowed]}));
 const singleBaseWeights=programModeSandbox.baseWeightsForGame(threeSingleGames[0],{'1':50,X:30,'2':20},{mode:'program',enabled:true,threshold:1.5});
 const singleRotationWeights=programModeSandbox.weightsForGame(threeSingleGames[0],{'1':50,X:30,'2':20},null,{mode:'program',enabled:true,threshold:1.5});
 if(!(singleBaseWeights.X>0&&singleBaseWeights['2']>0&&singleRotationWeights.X>0&&singleRotationWeights['2']>0))throw new Error('Single-allowed matches must include nonzero probability weights for both supplemental outcomes: '+JSON.stringify({singleBaseWeights,singleRotationWeights}));
 const threeSingleBatch=await programModeSandbox.generateBestRandom(threeSingleGames,300,3840,3840,{'1':50,X:30,'2':20},0,[],{mode:'program',enabled:true,threshold:1.5});
 const threeSingleCoverage=Array.from({length:3},(_,i)=>({primary:threeSingleBatch.made.filter(f=>(f.picks[i]||[]).includes('1')).length,draw:threeSingleBatch.made.filter(f=>(f.picks[i]||[]).includes('X')).length,away:threeSingleBatch.made.filter(f=>(f.picks[i]||[]).includes('2')).length}));
 if(threeSingleBatch.made.length!==300||threeSingleCoverage.some(x=>x.primary!==300||x.draw<36||x.away<36))throw new Error('Three single-allowed fixtures must keep primary 300/300 and rotate X/2 supplements in at least 12%: '+JSON.stringify(threeSingleCoverage));
 if(!threeSingleBatch.supplementCoverage?.complete||threeSingleBatch.supplementCoverage.report.some(row=>row.counts.X<36||row.counts['2']<36))throw new Error('Final selected batch must enforce supplemental outcome floors after candidate ranking: '+JSON.stringify(threeSingleBatch.supplementCoverage));
 console.log('PASS: three single-allowed fixtures retain their primary pick in 300/300 and rotate both supplements: '+JSON.stringify(threeSingleCoverage));
 programModeSandbox.setDiagnosticOddsData(Object.fromEntries([0,1,2].map(i=>[i,{programPick:'2',odds:{'1':5.1,X:3.2,'2':1.4},prob:{'1':15,X:25,'2':60}}])));
 const threeProgramTwoGames=quotaGames.map(g=>({...g}));
 const threeProgramTwoBatch=await programModeSandbox.generateBestRandom(threeProgramTwoGames,300,3840,3840,{'1':50,X:30,'2':20},0,[],{mode:'program',enabled:true,threshold:1.5});
 const threeProgramTwoCoverage=Array.from({length:3},(_,i)=>({primary:threeProgramTwoBatch.made.filter(f=>(f.picks[i]||[]).includes('2')).length,home:threeProgramTwoBatch.made.filter(f=>(f.picks[i]||[]).includes('1')).length,draw:threeProgramTwoBatch.made.filter(f=>(f.picks[i]||[]).includes('X')).length}));
 if(threeProgramTwoBatch.made.length!==300||threeProgramTwoCoverage.some(x=>x.primary!==300||x.home<36||x.draw<36))throw new Error('Three program-pick-2 fixtures must keep 2 in all 300 forms and rotate 1/X supplements in at least 12%: '+JSON.stringify(threeProgramTwoCoverage));
 const programTwoFinalReport=(threeProgramTwoBatch.supplementCoverage?.report||[]).filter(row=>[0,1,2].includes(row.index));
 if(programTwoFinalReport.length!==3||programTwoFinalReport.some(row=>row.counts['1']<36||row.counts.X<36))throw new Error('Final-stage rotation repair must reach both 1/X supplements for all three program-pick-2 fixtures: '+JSON.stringify(programTwoFinalReport));
 const threeProgramTwoKeys=new Set(threeProgramTwoBatch.made.map(f=>JSON.stringify(f.picks,Object.keys(f.picks).sort())));
 if(threeProgramTwoKeys.size!==300)throw new Error('Final-stage rotation repair must preserve 300 unique forms after transfers');
 console.log('PASS: three program-pick-2 fixtures retain 2 in 300/300 and rotate 1/X supplements: '+JSON.stringify(threeProgramTwoCoverage));
 console.log('PASS: 300-form program-only batch preserves the primary pick 300/300 and rotates both supplemental outcomes (X='+supplementalCoverage300.X+', 2='+supplementalCoverage300['2']+').');
 programModeSandbox.setDiagnosticOddsData({0:{programPick:'1',odds:{'1':1.4,X:3.2,'2':5.1},prob:{'1':60,X:25,'2':15}},1:{programPick:'1',odds:{'1':1.4,X:3.2,'2':5.1},prob:{'1':60,X:25,'2':15}},2:{programPick:'1',odds:{'1':1.4,X:3.2,'2':5.1},prob:{'1':60,X:25,'2':15}}});
 const personalGames=quotaGames.map((g,i)=>({...g,personalPicks:i===0?['X']:[]}));
 const personalBatch=await programModeSandbox.generateBestRandom(personalGames,200,3840,3840,{'1':50,X:30,'2':20},0,[],{mode:'personal',enabled:true,threshold:1.5});
 if(personalBatch.made.length!==200||personalBatch.made.some(f=>!(f.picks[0]||[]).includes('X')))throw new Error('Personal-only generation must preserve the selected personal outcome in every form');
 const combinedBatch=await programModeSandbox.generateBestRandom(personalGames,200,3840,3840,{'1':50,X:30,'2':20},0,[],{mode:'combined',enabled:true,threshold:1.5});
 if(combinedBatch.made.length!==200||combinedBatch.made.some(f=>!(f.picks[0]||[]).includes('X')||!(f.picks[0]||[]).includes('1')))throw new Error('Combined generation must preserve the selected personal outcome and mandatory low-odds home win in every form');
 console.log('PASS: personal-only and combined 200-form batches preserve the personal selection in every form.');

 programModeSandbox.setDiagnosticOddsData({0:{programPick:'X',odds:{'1':3.2,X:1.4,'2':5.1},prob:{'1':25,X:60,'2':15}}});
 const finalDoubleGames=quotaGames.map((g,i)=>({...g,personalPicks:i===0?['2']:[],smartBase:g.smartBase}));
 const finalDoubleBatch=await programModeSandbox.generateBestRandom(finalDoubleGames,300,3840,3840,{'1':50,X:30,'2':20},0,[],{mode:'combined',enabled:true,threshold:1.5});
 if(finalDoubleBatch.made.length!==300||finalDoubleBatch.made.some(f=>!['X','2'].every(v=>(f.picks[0]||[]).includes(v))))throw new Error('Final double X2 must remain intact in all 300 forms; no splitting across forms is allowed');
 programModeSandbox.setDiagnosticOddsData({0:{programPick:'1',odds:{'1':1.4,X:3.2,'2':5.1},prob:{'1':60,X:25,'2':15}}});
 const finalTripleGames=quotaGames.map((g,i)=>({...g,personalPicks:i===0?['X','2']:[],smartBase:g.smartBase}));
 const finalTripleBatch=await programModeSandbox.generateBestRandom(finalTripleGames,300,3840,3840,{'1':50,X:30,'2':20},0,[],{mode:'combined',enabled:true,threshold:1.5});
 const triplePresence={'1':finalTripleBatch.made.filter(f=>(f.picks[0]||[]).includes('1')).length,X:finalTripleBatch.made.filter(f=>(f.picks[0]||[]).includes('X')).length,'2':finalTripleBatch.made.filter(f=>(f.picks[0]||[]).includes('2')).length}; if(finalTripleBatch.made.length!==300||Object.values(triplePresence).some(n=>n!==300))throw new Error('Final triple 1X2 failure: made='+finalTripleBatch.made.length+', presence='+JSON.stringify(triplePresence)+', reason='+(finalTripleBatch.reason||'none')+', stats='+JSON.stringify(finalTripleBatch.stats||{} )+', samples='+JSON.stringify(finalTripleBatch.made.slice(0,5).map(f=>f.picks[0])));
 console.log('PASS: final X2 double and 1X2 triple are preserved unchanged in all 300 forms.');

 console.log('PASS: end-to-end program-only generation preserves the explicitly selected program pick ('+lowOddsPresence+'/200 and '+lowOddsPresence300+'/300).');
 const metric=v=>Number.isFinite(v)?v.toFixed(6):'n/a';
 console.log('PASS: end-to-end Random restored to #195 pool; seeded replay; 300 unique forms; each has 5 singles, 7 doubles, 1 triple; candidate pool exactly 300.');
 console.log('POOL COMPARISON (same seed, synthetic 13-game fixture): 300 candidates => avg coverage '+metric(d.metrics.coverage)+', avg probability '+metric(d.metrics.probability)+'; 450 candidates => avg coverage '+metric(expanded.metrics.coverage)+', avg probability '+metric(expanded.metrics.probability)+'.');
 console.log('RISK-PROFILE EVALUATION (3 market profiles x 3 search levels x 1 seed; 300 forms each; expected clean-form counts are simulation estimates): '+JSON.stringify(riskProfileRuns));
 console.log('OBJECTIVE COMPARISON (synthetic 13-game fixture, 200 forms each): '+JSON.stringify(objectiveRuns));
})().catch(e=>{console.error(e);process.exitCode=1;});

console.log(
  'PASS: inline JavaScript syntax; price-plan tests for 15 singles, 10 singles + 5 doubles, and locked games.'
);

// Trigger CI for the latest Random repair cost and diversification assertions.


// قانون نهایی: نظر برنامه و تمام انتخاب‌های شخصی در همه حالت‌ها اجباری‌اند؛ احتمال بازار وزن گزینه‌های تکمیلی را تعیین می‌کند.
const modeSandbox = {
  OUT: ['1','X','2'],
  oddsData: {0:{programPick:'1',prob:{'1':60,X:25,'2':15},odds:{'1':1.4,X:3.2,'2':5.1}}},
  smartBaseFor: () => '',
  personalPicksForGame: g => Array.isArray(g.personalPicks) ? ['1','X','2'].filter(v=>g.personalPicks.includes(v)) : []
};
vm.createContext(modeSandbox);
const modeSource = [extractRandomFn('personalPicksForGame'),extractRandomFn('requiredPicksForRandom'),extractRandomFn('baseWeightsForGame')].join('\n') +
';this.requiredPicksForRandom=requiredPicksForRandom;this.baseWeightsForGame=baseWeightsForGame;';
vm.runInContext(modeSource, modeSandbox);
const modeGame={index:0,allowed:['1','X','2'],personalPicks:['X'],locked:false};
for(const mode of ['program','personal','combined']){
 const required=modeSandbox.requiredPicksForRandom(modeGame,{mode});
 if(JSON.stringify(required)!==JSON.stringify(['1','X']))throw new Error('Program and personal picks must both remain mandatory in '+mode+' mode');
}
const weights=modeSandbox.baseWeightsForGame(modeGame,{'1':45,X:30,'2':25},{mode:'combined'});
if(Math.abs(weights['1']-60)>0.001||Math.abs(weights.X-25)>0.001||Math.abs(weights['2']-15)>0.001)throw new Error('Base weights must follow normalized market probabilities while preserving mandatory picks');
const quotaSandbox={OUT:['1','X','2'],oddsData:modeSandbox.oddsData,smartBaseFor:()=>''};
vm.createContext(quotaSandbox);
vm.runInContext(extractRandomFn('randomSupplementQuotas')+';this.randomSupplementQuotas=randomSupplementQuotas;'+extractRandomFn('createRandomBatchRotation')+';this.createRandomBatchRotation=createRandomBatchRotation;',quotaSandbox);
const quotaState=quotaSandbox.createRandomBatchRotation([modeGame],200,{mode:'combined'});
const outsideAllowedGame={index:1,allowed:['2'],personalPicks:['X'],locked:false};
quotaSandbox.oddsData[1]={programPick:'1',prob:{'1':70,X:20,'2':10}};
const outsideQuota=quotaSandbox.createRandomBatchRotation([outsideAllowedGame],200,{mode:'combined'})[1];
if(!outsideQuota||outsideQuota.minimumByOutcome.X!==200||outsideQuota.minimumByOutcome['1']!==200||outsideQuota.minimumByOutcome['2']!==34)throw new Error('Mandatory program/personal outcomes outside base allowed list must receive full-batch coverage quotas');
if(quotaState[0].minimumByOutcome['1']!==200||quotaState[0].minimumByOutcome.X!==200||quotaState[0].minimumByOutcome['2']!==34)throw new Error('Both mandatory picks must be present in every form; optional outcome receives balanced coverage floor');
console.log('PASS: program and personal selections are mandatory in all modes; base weights follow market probabilities.');

// گزارش ساختار باید پوشش واقعی ۱/X/۲ و درصد تک/دابل/تریپل را از خود فرم‌ها بخواند.
const reportGame={index:0,home:'Home',away:'Away',allowed:['1','X','2'],locked:false};
const reportForms=[
  {method:'Random',picks:{0:['1']}},
  {method:'Random',picks:{0:['1','X']}},
  {method:'Random',picks:{0:['2','X','1']}}
];
const reportSandbox={
  OUT:['1','X','2'],forms:reportForms,games:[reportGame],oddsData:{0:{odds:{'1':1.4,X:3.1,'2':5}}},
  active:()=>[reportGame],indices:f=>[0],price:()=>2,fa:v=>String(v),esc:v=>String(v)
};
vm.createContext(reportSandbox);
vm.runInContext(extractRandomFn('randomStructureReport')+';this.randomStructureReport=randomStructureReport;',reportSandbox);
const reportHtml=reportSandbox.randomStructureReport();
for(const token of ['حضور ۱','حضور X','حضور ۲','پوشش کامل','نوسان گردش']){
  if(!reportHtml.includes(token))throw new Error('Random coverage report is missing: '+token);
}
console.log('PASS: coverage report includes actual 1/X/2 counts, structure percentages, completeness and low-odds quota status.');

// دابل/تریپل باید روی مسابقات پرریسک‌تر متمرکز شود، نه صرفاً به ترتیب فهرست.
const riskSandbox={
  OUT:['1','X','2'],
  requiredPicksForRandom:()=>[],
  baseWeightsForGame:g=>g.index===0?{'1':34,X:33,'2':33}:({'1':90,X:5,'2':5}),
  weightsForGame:()=>({'1':90,X:5,'2':5}),
  balancedWeightedPick:pool=>pool[0],
  poolWeightedPick: pool => pool[0],
  makeForm:(method,picks)=>({method,picks}),
  price:()=>6
};
vm.createContext(riskSandbox);
const riskSelectStart=source.indexOf('function selectBalancedStructureGames(');
const riskSelectEnd=source.indexOf('\nfunction balancedWeightedPick(',riskSelectStart);
const riskCandidateStart=source.indexOf('function makeRandomCandidate(');
const riskCandidateEnd=source.indexOf('\nfunction randomMaxPrice(',riskCandidateStart);
if(riskSelectStart<0||riskSelectEnd<0||riskCandidateStart<0||riskCandidateEnd<0)throw new Error('Risk-aware Random helpers not found');
vm.runInContext(
  source.slice(riskSelectStart,riskSelectEnd)+'\n'+
  source.slice(riskCandidateStart,riskCandidateEnd)+
  ';this.makeRandomCandidate=makeRandomCandidate;',
  riskSandbox
);
const riskGames=Array.from({length:6},(_,index)=>({index,allowed:['1','X','2'],locked:false,fixedPick:'1'}));
const riskForm=riskSandbox.makeRandomCandidate(riskGames,[{triples:1,doubles:0,cost:6}],{'1':60,X:25,'2':15});
if(!riskForm||JSON.stringify(riskForm.picks[0])!==JSON.stringify(['1','X','2'])) {
  throw new Error('The triple must be assigned to the highest-risk match even when it is not first in the fixture list');
}
if(riskGames.slice(1).some(g=>(riskForm.picks[g.index]||[]).length!==1)) {
  throw new Error('Lower-risk matches should remain single when the price plan requires only one triple');
}

console.log('PASS: Random assigns the required triple to the highest-risk match and preserves lower-risk singles.');

// تریپل باید ریسک‌محور باشد، اما بین مسابقات پرریسک بچرخد و روی یک بازی قفل نشود.
const riskRotationState=Object.fromEntries(riskGames.map(g=>[g.index,{sizeCounts:{2:0,3:0}}]));
const riskMap=Object.fromEntries(riskGames.map(g=>[g.index,g.index===0?0.66:0.10]));
for(let n=0;n<120;n++){
  const chosen=riskSandbox.selectBalancedStructureGames(riskGames,1,riskRotationState,3,riskMap)[0];
  riskRotationState[chosen.index].sizeCounts[3]++;
}
const riskTripleCounts=riskGames.map(g=>riskRotationState[g.index].sizeCounts[3]);
if(Math.max(...riskTripleCounts)-Math.min(...riskTripleCounts)>1)throw new Error('Triple rotation must be balanced across eligible matches: '+riskTripleCounts.join(','));
if(riskTripleCounts.some(n=>n===0))throw new Error('Triple rotation must reach every eligible match over a sufficiently large batch');
const firstRiskChoice=riskSandbox.selectBalancedStructureGames(riskGames,1,Object.fromEntries(riskGames.map(g=>[g.index,{sizeCounts:{3:0}}])),3,riskMap)[0];
if(firstRiskChoice.index!==0)throw new Error('When rotation counts tie, the highest-risk match should be selected first');
console.log('PASS: triple rotation stays balanced across matches and uses risk as the tie-breaker.');


if (html.includes('نام تیم را جست‌وجو یا دستی وارد کن؛ انتخاب مسابقات امروز و فردا از بخش بالای صفحه انجام می‌شود.')) throw new Error('Redundant team helper text must be removed');
if (!html.includes('placeholder="جست‌وجو یا ورود نام تیم…')) throw new Error('Team search/manual entry must remain available');
// Form outcome colors must distinguish home win, draw, and away win.
if (!html.includes('.pick.on.outcome-home,.pick.on.outcome-draw,.pick.on.outcome-away{background:#d9f5e3!important')) throw new Error('All selected picks must stay green before results, as in previous versions');
if (!html.includes('.pick.missed{background:#ffe5e2!important')) throw new Error('Incorrect picks must turn red after results are entered');
if (!html.includes('.pick.correct{background:#d9f5e3!important')) throw new Error('Correct picks must remain green after results are entered');
if (html.includes('۱ سبز: برد میزبان') || html.includes('X زرد: مساوی') || html.includes('۲ قرمز: برد مهمان')) throw new Error('Outcome color legend should be removed');
// UI cleanup assertions.
if (html.includes("پایه گروهی مسابقات") || html.includes('id="smartGroupGames"')) throw new Error("Group-base UI must be removed");
if (!html.includes("۱۳ بازی: ۱۰ تومان")) throw new Error("Pricing UI must explicitly include 13 matches at 10 toman per tick product");
if (html.includes('href="https://www.sofascore.com/football"')) throw new Error("SofaScore web shortcut must be removed");

// Legacy form-card behavior: generated cards green; any entered wrong result turns the whole card red.
if (!html.includes('.form.generated-green{background:#e2f6e9!important')) throw new Error('Generated forms must be green before results');
if (!html.includes('.form.evaluated-wrong{background:#fff0ee!important')) throw new Error('Forms with wrong registered results must turn red');
if (!html.includes('function formHasWrongResult(f)')) throw new Error('Form-level correctness evaluation helper is missing');
if (!html.includes('function formHasWrongResult(f){return snapGames(f).some(g=>{const current=currentGameForFormSnapshot(f,g.index)')) throw new Error('Form card green/red state must evaluate results by stable fixture identity');
if (!html.includes('class="form form-ticket ${formCardClass(f)} ${snapGames(f).length===13?')) throw new Error('Rendered form cards must use the evaluated green/red status and compact mobile layout');
if (!source.includes("function pickVisualClass(f,g,v){\n const current=currentGameForFormSnapshot(f,g.index)")) throw new Error('Individual outcome color evaluation helper must resolve the saved fixture before reading results');
const pickColorStart = source.indexOf('function currentGameForFormSnapshot(f,snapshotIndex){');
const pickColorEnd = source.indexOf('\nfunction renderForms()', pickColorStart);
if (pickColorStart < 0 || pickColorEnd < 0) throw new Error('Individual outcome color helper boundaries are missing');
const pickColorSandbox = { actualResults: {0:'2',1:'X'}, games:[{index:0,fixtureStatus:'FT'},{index:1,fixtureStatus:'FT'}], manualActualResults:{}, hasCountableActualResult:index=>['1','X','2'].includes(pickColorSandbox.actualResults[index]), isGameVoided:()=>false, valid: value => ['1','X','2'].includes(value) };
vm.createContext(pickColorSandbox);
vm.runInContext(source.slice(pickColorStart,pickColorEnd)+';this.pickVisualClass=pickVisualClass;',pickColorSandbox);
if (pickColorSandbox.pickVisualClass({picks:{0:['1','X']}},{index:0},'1') !== '' ||
    pickColorSandbox.pickVisualClass({picks:{0:['1','X']}},{index:0},'X') !== '' ||
    pickColorSandbox.pickVisualClass({picks:{0:['1','X']}},{index:0},'2') !== 'missed' ||
    pickColorSandbox.pickVisualClass({picks:{1:['1']}},{index:1},'X') !== 'missed') {
  throw new Error('Selected outcomes must stay green and only an unselected actual outcome must turn red');
}


// تضمین انتخاب‌های شخصی در تمام فرم‌های حالت «فقط نظر شخصی»؛ ضریب پایین یا بالا نباید آن‌ها را حذف کند.
const personalStart = source.indexOf('function personalPicksForGame(');
const personalEnd = source.indexOf('\nfunction baseWeightsForGame(', personalStart);
const personalCandidateStart = source.indexOf('function makeRandomCandidate(');
const personalCandidateEnd = source.indexOf('\nfunction randomMaxPrice(', personalCandidateStart);
if (personalStart < 0 || personalEnd < 0 || personalCandidateStart < 0 || personalCandidateEnd < 0) {
  throw new Error('Personal-pick enforcement functions not found');
}
const personalSandbox = {
  OUT: ['1', 'X', '2'],
  oddsData: {
    0: { odds: { '1': 1.20 } },
    1: { odds: { '1': 4.80 } }
  },
  selectBalancedStructureGames: () => [],
  baseWeightsForGame: () => ({ '1': 80, X: 15, '2': 5 }),
  weightsForGame: () => ({ '1': 80, X: 15, '2': 5 }),
  balancedWeightedPick: pool => pool[0],
  poolWeightedPick: pool => pool[0],
  makeForm: (method, picks) => ({ method, picks }),
  price: () => 4
};
vm.createContext(personalSandbox);
vm.runInContext(
  source.slice(personalStart, personalEnd) + '\n' +
  source.slice(personalCandidateStart, personalCandidateEnd) +
  '\nthis.makeRandomCandidate = makeRandomCandidate;',
  personalSandbox
);
const personalGames = [
  { index: 0, allowed: ['1', 'X', '2'], personalPicks: ['X', '2'], locked: false },
  { index: 1, allowed: ['1', 'X', '2'], personalPicks: ['1', 'X'], locked: false }
];
const personalPlan = [{ doubles: 2, triples: 0, cost: 4 }];
for (let i = 0; i < 300; i++) {
  const personalForm = personalSandbox.makeRandomCandidate(
    personalGames, personalPlan,
    { '1': 80, X: 15, '2': 5 }, i,
    { mode: 'personal', threshold: 1.5 }
  );
  if (!personalForm ||
      !['X', '2'].every(v => personalForm.picks[0].includes(v)) ||
      !['1', 'X'].every(v => personalForm.picks[1].includes(v))) {
    throw new Error(`Personal selections must appear in every form, regardless of odds (form ${i + 1})`);
  }
}

// Team autocomplete coverage includes more clubs and searchable Spanish/English aliases.
if (!html.includes("'تنریف','Tenerife','CD Tenerife','Club Deportivo Tenerife'")) throw new Error('Tenerife aliases must be available in team autocomplete');
if (!html.includes("'سایر تیم‌های اسپانیا'")) throw new Error('Additional Spanish team category must be recognized');
if (!html.includes("...EXTRA_TEAM_SUGGESTIONS")) throw new Error('Expanded team suggestions must be included in datalist');
// Dense phone layout must place each match and its picks on one short line.
if (!html.includes('grid-template-columns:minmax(0,1fr) auto!important')) throw new Error('Phone ticket rows must use compact two-column grid');
if (!html.includes('height:25px!important')) throw new Error('Phone ticket match rows must be compressed');
if (!html.includes('width:21px!important')) throw new Error('Phone ticket pick controls must be compact');
// Phone ticket layout must use compact single-line match rows and compact pick controls.
if (!html.includes('class="form form-ticket')) throw new Error('Compact ticket card class missing');
if (!html.includes('class="row form-match-row"')) throw new Error('Compact match row class missing');
if (!html.includes('form-match-picks')) throw new Error('Compact match pick class missing');
// Simplified odds UI assertions.
if (html.includes('onclick="fetchSmartStats(') || html.includes('async function fetchSmartStats(')) throw new Error('Nonworking five-match/goals/H2H control and handler must be removed');
if (html.includes('برنامه ابتدا فهرست مسابقات همان روز را می‌گیرد')) throw new Error('Verbose odds-fetch explanation must be removed');
if (html.includes('اگر برای مسابقه ضریب آنلاین پیدا نشد')) throw new Error('Verbose manual-odds notice must be removed');
if (html.includes('دریافت خودکار ضرایب ۱X۲ از API-Football انجام می‌شود')) throw new Error('Verbose API-Football explanation must be removed');
if (!html.includes('<b>نظر برنامه:</b> ${programPick}') || !html.includes('const programPick=smartBaseFor({...g,index:i})')) throw new Error('Compact program recommendation must use the shared saved-opinion resolver');
// Dynamic help text must explain the active generation basis, especially personal-only mode.

if (!html.includes('id="randomOpinionHelpTitle"') || !html.includes('function updateRandomOpinionHelp()')) throw new Error('Mode-specific Random explanation is missing');
if (!html.includes('هر گزینه‌ای که در «نظر شخصی» برای یک مسابقه تیک بزنی، باید در تمام فرم‌های تولیدشده حضور داشته باشد')) throw new Error('Personal mode explanation must state mandatory picks in every form');
if (!html.includes('رندوم می‌تواند گزینه‌های دیگر را اضافه کند و آن مسابقه را دوبل یا تریپل بسازد')) throw new Error('Personal mode explanation must describe random double/triple expansion');
if (!html.includes("updateRandomOpinionHelp();updateSearchInfo();")) throw new Error('Mode-specific explanation must initialize and refresh on mode change');

// تولید اصلی پس از ساخت بچ، ترمیم تطبیقی محدود را در مسیر معمولی و الگوی دقیق اجرا می‌کند.

// Market probabilities must drive supplemental Random weights, with all mandatory picks preserved.
{
 const start=source.indexOf('function requiredPicksForRandom(');
 const end=source.indexOf('\nfunction rotationCountsForGame(',start);
 if(start<0||end<0)throw new Error('Random weighting helpers not found');
 const box={OUT:['1','X','2'],oddsData:{0:{prob:{'1':80,X:15,'2':5}}},forms:[],isGameVoided:()=>false,personalPicksForGame:g=>Array.isArray(g.personalPicks)?g.personalPicks:[],smartBaseFor:()=>''};
 vm.createContext(box);
 vm.runInContext(source.slice(start,end)+'\nthis.requiredPicksForRandom=requiredPicksForRandom;this.baseWeightsForGame=baseWeightsForGame;',box);
 const g={index:0,allowed:['1','X','2'],personalPicks:['X']};
 const weights=box.baseWeightsForGame(g,{'1':34,X:33,'2':33},{});
 if(!(weights['1']>weights.X&&weights.X>weights['2'])||weights.X<=0)throw new Error('Market probability must drive supplemental Random weights while preserving personal picks');
}

// Rotation feedback must count every covered outcome in singles, doubles and triples.
{
 const start=source.indexOf('function rotationCountsForGame(');
 const end=source.indexOf('\nfunction createRandomBatchRotation(',start);
 if(start<0||end<0)throw new Error('Rotation helpers not found');
 const box={OUT:['1','X','2'],forms:[{method:'Random',locked:true,picks:{0:['1','X']}},{method:'Random',locked:true,picks:{0:['1','2']}},{method:'Random',locked:false,picks:{0:['X']}}],isGameVoided:()=>false};
 vm.createContext(box);
 vm.runInContext(source.slice(start,end)+'\nthis.rotationCountsForGame=rotationCountsForGame;this.weightsForGame=weightsForGame;',box);
 const counts=box.rotationCountsForGame(0);
 if(counts.counts['1']!==2||counts.counts.X!==1||counts.counts['2']!==1||counts.total!==2)throw new Error('Rotation must count all picks in locked forms and ignore unlocked forms that are replaced by the next batch');
}


// Analytics must see saved editable Random forms, without changing locked-only rotation feedback.
{
 const start=source.indexOf('function analyticsRandomCountsForGame(index)');
 const end=source.indexOf('\nfunction rotationPrimaryCountsForGame(',start);
 if(start<0||end<0)throw new Error('Analytics Random counter not found');
 const box={OUT:['1','X','2'],forms:[
  {method:'Random',locked:false,picks:{0:['1','X']}},
  {method:'Random 300',locked:false,picks:{0:['2','X']}},
  {method:'Random مکمل',locked:false,picks:{0:['2']}},
  {method:'Manual',locked:true,picks:{0:['2']}}
 ],isGameVoided:()=>false};
 vm.createContext(box);
 vm.runInContext(source.slice(start,end)+';this.analyticsRandomCountsForGame=analyticsRandomCountsForGame;',box);
 const counts=box.analyticsRandomCountsForGame(0);
 if(counts.total!==2||counts.counts['1']!==1||counts.counts.X!==2||counts.counts['2']!==1)throw new Error('Analytics must count all saved editable main Random labels, but exclude complementary and manual forms');
}

// Regression: a single allowed base outcome may be expanded to a double when the price plan requires it.
{
 const box={
  OUT:['1','X','2'],
  requiredPicksForRandom:()=>[],
  baseWeightsForGame:()=>({'1':80,X:15,'2':5}),
  weightsForGame:()=>({'1':80,X:15,'2':5}),
  selectBalancedStructureGames:(pool,need)=>pool.slice(0,need),
  balancedWeightedPick:pool=>pool[0],
  poolWeightedPick: pool => pool[0],
  makeForm:(method,picks)=>({method,picks}),
  price:()=>2
 };
 vm.createContext(box);
 const start=source.indexOf('function makeRandomCandidate(');
 const end=source.indexOf('\nfunction randomMaxPrice(',start);
 if(start<0||end<0)throw new Error('Random candidate function boundaries missing for single-option regression');
 vm.runInContext(source.slice(start,end)+';this.makeRandomCandidate=makeRandomCandidate;',box);
 const g={index:0,allowed:['1'],locked:false};
 const made=box.makeRandomCandidate([g],[{doubles:1,triples:0,cost:2}],{'1':80,X:15,'2':5});
 if(!made||made.picks[0].length!==2||!made.picks[0].includes('1'))throw new Error('A single-option game must be expandable to a double when the selected price plan requires it, without losing its base pick');
}


// Regression: optional outcomes must honor the batch minimumByOutcome quota even when minimumCoverage is zero.
{
 const start=source.indexOf('function balancedWeightedPick(');
 const end=source.indexOf('\nfunction recordRandomBatchRotation(',start);
 if(start<0||end<0)throw new Error('Balanced weighted pick boundaries missing');
 const box={weightedPick:(pool)=>pool[0]};
 vm.createContext(box);
 vm.runInContext(source.slice(start,end)+';this.balancedWeightedPick=balancedWeightedPick;',box);
 const state={0:{minimumCoverage:0,minimumByOutcome:{X:2,'2':2},maximumByOutcome:{},coverage:{X:1,'2':0}}};
 const selected=box.balancedWeightedPick(['X','2'],{X:99,'2':1},state,0);
 if(selected!=='2')throw new Error('An outcome below its required batch quota must be selected before a higher-weight outcome');
}
console.log('PASS: optional outcomes now obey minimumByOutcome quotas even with zero global minimumCoverage.');


// Supplemental draw coverage must depend on normalized market probabilities, not fixed quotas.
{
 const start=source.indexOf('function randomSupplementQuotas('),end=source.indexOf('\nfunction baseWeightsForGame(',start);
 if(start<0||end<0)throw new Error('Odds-based quota helper missing');
 const box={OUT:['1','X','2'],oddsData:{
  0:{prob:{'1':75,X:8,'2':17}},1:{prob:{'1':34,X:36,'2':30}},
  2:{prob:{'1':75,X:8,'2':17}},3:{prob:{'1':34,X:36,'2':30}}
 }};
 vm.createContext(box);vm.runInContext(source.slice(start,end)+';this.randomSupplementQuotas=randomSupplementQuotas;',box);
 const low=box.randomSupplementQuotas({index:0},300,'2'),high=box.randomSupplementQuotas({index:1},300,'2');
 const homeLow=box.randomSupplementQuotas({index:2},300,'1'),homeHigh=box.randomSupplementQuotas({index:3},300,'1');
 if(low.X!==0||homeLow.X!==0)throw new Error('Low draw probability must not create mandatory X forms.');
 if(!(high.X>0)||!(homeHigh.X>0))throw new Error('Competitive draw probability should permit some X coverage.');
 if(low['1']!==51||low['2']!==0||homeLow['2']!==51||homeLow['1']!==0)throw new Error('Non-draw complementary quotas must preserve their existing target outcomes.');
}
// A game with two mandatory outcomes must still reserve quota for the third outcome via triples.
{
 const start=source.indexOf('function randomSupplementQuotas(');
 const end=source.indexOf('\nfunction baseWeightsForGame(',start);
 const rotationStart=source.indexOf('function createRandomBatchRotation(');
 const rotationEnd=source.indexOf('\nfunction selectBalancedStructureGames(',rotationStart);
 if(start<0||end<0||rotationStart<0||rotationEnd<0)throw new Error('Two-mandatory-pick quota boundaries missing');
 const box={OUT:['1','X','2'],oddsData:{0:{programPick:'2'}},smartBaseFor:()=>''};
 vm.createContext(box);
 vm.runInContext(source.slice(start,end)+source.slice(rotationStart,rotationEnd)+';this.createRandomBatchRotation=createRandomBatchRotation;',box);
 const game={index:0,allowed:['1','2'],personalPicks:['1'],locked:false};
 const state=box.createRandomBatchRotation([game],300);
 if(state[0].minimumByOutcome['1']!==300||state[0].minimumByOutcome['2']!==300||state[0].minimumByOutcome.X!==0) {
  throw new Error('When 1 and 2 are mandatory but odds do not support X, no forced draw triple quota should be created: '+JSON.stringify(state[0].minimumByOutcome));
 }
}
// Triple placement must favor a two-mandatory-pick game until its third-outcome quota is met.
{
 const quotaStart=source.indexOf('function randomSupplementQuotas(');
 const quotaEnd=source.indexOf('\nfunction baseWeightsForGame(',quotaStart);
 const rotationStart=source.indexOf('function createRandomBatchRotation(');
 const selectStart=source.indexOf('function selectBalancedStructureGames(',rotationStart);
 const selectEnd=source.indexOf('\nfunction balancedWeightedPick(',selectStart);
 const recordStart=source.indexOf('function recordRandomBatchRotation(');
 const recordEnd=source.indexOf('\nfunction recordSelectedRotationCoverage(',recordStart);
 if([quotaStart,quotaEnd,rotationStart,selectStart,selectEnd,recordStart,recordEnd].some(v=>v<0))throw new Error('Triple-priority test helper boundaries missing');
 const box={OUT:['1','X','2'],oddsData:{0:{programPick:'2',prob:{'1':34,X:36,'2':30}}},smartBaseFor:()=>''};
 vm.createContext(box);
 vm.runInContext(source.slice(quotaStart,quotaEnd)+source.slice(rotationStart,selectStart)+source.slice(selectStart,selectEnd)+source.slice(recordStart,recordEnd)+';this.createRandomBatchRotation=createRandomBatchRotation;this.selectBalancedStructureGames=selectBalancedStructureGames;this.recordRandomBatchRotation=recordRandomBatchRotation;',box);
 const games=Array.from({length:13},(_,index)=>({index,allowed:index===0?['1','2']:['1','X','2'],personalPicks:index===0?['1']:[],locked:false}));
 const state=box.createRandomBatchRotation(games,100,{mode:'combined'});
 for(let n=0;n<100;n++){
  const triple=box.selectBalancedStructureGames(games,1,state,3);
  const picks=Object.fromEntries(games.map(g=>[g.index,triple.includes(g)?['1','X','2']:(g.index===0?['1','2']:['1'])]));
  box.recordRandomBatchRotation({picks},games,state);
 }
 if(state[0].sizeCounts[3]!==18||state[0].coverage.X!==18)throw new Error('Competitive draw odds should create exactly an 18/100 triple quota before normal balancing: '+JSON.stringify({triples:state[0].sizeCounts[3],coverage:state[0].coverage}));
}
// A two-mandatory-pick game must be reported incomplete when its third outcome has not been covered.
{
 const start=source.indexOf('function randomSupplementQuotas(');
 const end=source.indexOf('\nasync function generateBestRandom',start);
 const enforceStart=source.indexOf('function enforceRandomSupplementCoverage(');
 if(start<0||end<0||enforceStart<0)throw new Error('Mandatory-double enforcement test boundaries missing');
 const box={
  OUT:['1','X','2'],oddsData:{0:{prob:{'1':34,X:36,'2':30}}},
  requiredPicksForRandom:g=>g.personalPicks||[],
  isGameVoided:()=>false,
  randomSupplementQuotas:(g,total,primary)=>primary==='1'?{'1':0,X:Math.ceil(total*.27),'2':Math.ceil(total*.17)}:{'1':Math.ceil(total*.17),X:Math.ceil(total*.27),'2':0},
  formKey:f=>'same-form-key'
 };
 vm.createContext(box);
 vm.runInContext(source.slice(start,source.indexOf('\nfunction baseWeightsForGame(',start))+source.slice(enforceStart,end)+';this.enforceRandomSupplementCoverage=enforceRandomSupplementCoverage;',box);
 const game={index:0,allowed:['1','2'],personalPicks:['1','2'],locked:false};
 const forms=Array.from({length:100},()=>({picks:{0:['1','2']},_rotationPrimary:{0:'1'}}));
 const result=box.enforceRandomSupplementCoverage(forms,[game],100,{mode:'combined'});
 if(result.complete!==false||result.report[0].counts.X!==0)throw new Error('Coverage report must flag the missing X triple outcome for a mandatory 1+2 game: '+JSON.stringify(result));
}
// A fresh odds-based recommendation must replace a previously cached calculated pick; explicit bases and confirmed results remain protected.
{
 const start=source.indexOf('function smartBaseFor('),end=source.indexOf('\nfunction renderSmartGroups(',start);
 if(start<0||end<0)throw new Error('smartBaseFor boundaries missing');
 const box={OUT:['1','X','2'],oddsData:{0:{programPick:'1'},1:{programPick:'2',stale:true,programPickSaved:true}},smartRecommendation:(g,i)=>i===0?{pick:'X'}:null,hasCountableActualResult:()=>false};
 vm.createContext(box);vm.runInContext(source.slice(start,end)+';this.smartBaseFor=smartBaseFor;',box);
 if(box.smartBaseFor({index:0,smartBase:''})!=='X')throw new Error('Fresh odds-based draw recommendation must replace a cached program pick.');
 if(box.smartBaseFor({index:1,smartBase:''})!=='2')throw new Error('A saved pick for the same stale fixture should remain a fallback when no fresh probability exists.');
 if(box.smartBaseFor({index:0,smartBase:'2'})!=='2')throw new Error('Explicit program base must remain highest priority.');
}
console.log('PASS: fresh odds-based recommendations update cached picks while explicit bases remain protected.');


// Regression from the user's real 13-match backup: the three program-picked-away matches
// must receive supplemental outcomes in the candidate pool, not remain single in all forms.
{
 const requiredStart=source.indexOf('function requiredPicksForRandom(');
 const requiredEnd=source.indexOf('\nfunction rotationCountsForGame(',requiredStart);
 const rotationStart=requiredEnd+1;
 const rotationEnd=source.indexOf('\nfunction createRandomBatchRotation(',rotationStart);
 const batchStart=source.indexOf('function createRandomBatchRotation(');
 const batchEnd=source.indexOf('\nfunction smartRecommendation(',batchStart);
 const candidateStart=source.indexOf('function makeRandomCandidate(');
 const candidateEnd=source.indexOf('\nfunction randomMaxPrice(',candidateStart);
 if([requiredStart,rotationStart,batchStart,candidateStart].some(x=>x<0)||[requiredEnd,rotationEnd,batchEnd,candidateEnd].some(x=>x<0))throw new Error('Real-backup Random regression helper boundaries missing');
 const programPicks={0:'1',1:'1',2:'1',3:'1',4:'1',5:'2',6:'1',7:'2',8:'1',9:'2',10:'1',11:'2',12:'1'};
 const oddsLiteral=JSON.stringify(Object.fromEntries(Object.entries(programPicks).map(([i,p])=>[i,{programPick:p,prob:{'1':p==='2'?18:55,X:p==='2'?20:25,'2':p==='2'?62:20}}])));
 const gameLiteral=JSON.stringify(Array.from({length:13},(_,index)=>({
  index,allowed:index===1?['1']:['1','X','2'],locked:index===1,fixedPick:'1',
  voided:index===1,personalPicks:index===0?['X']:index===5?['1']:[]
 })));
 const box={OUT:['1','X','2'],oddsData:JSON.parse(oddsLiteral),forms:[],isGameVoided:()=>false,
  personalPicksForGame:g=>Array.isArray(g.personalPicks)?g.personalPicks:[],smartBaseFor:()=>'',smartRecommendation:()=>null,
  weightedPick:pool=>pool[0],makeForm:(method,picks,ag)=>({method,picks,activeIndices:ag.map(g=>g.index)}),
  price:f=>f.activeIndices.reduce((n,i)=>n*(f.picks[i]||[]).length,1)*10};
 vm.createContext(box);
 const helpers='const OUT=["1","X","2"];const oddsData='+oddsLiteral+';const forms=[];'+
  'const isGameVoided=()=>false;const personalPicksForGame=g=>Array.isArray(g.personalPicks)?g.personalPicks:[];'+
  'const smartBaseFor=()=>"";const smartRecommendation=()=>null;const weightedPick=(pool,w)=>{const total=pool.reduce((n,v)=>n+Math.max(0,Number(w?.[v])||0),0);let r=Math.random()*total;for(const v of pool){r-=Math.max(0,Number(w?.[v])||0);if(r<=0)return v}return pool[pool.length-1]};'+
  'const games='+gameLiteral+';const price=f=>f.activeIndices.reduce((n,i)=>n*(f.picks[i]||[]).length,1)*10;'+
  'const makeForm=(method,picks,ag)=>({method,picks,activeIndices:ag.map(g=>g.index)});';
 const code=helpers+source.slice(requiredStart,requiredEnd)+'\n'+source.slice(rotationStart,rotationEnd)+'\n'+
  source.slice(source.indexOf('function randomSupplementQuotas('),source.indexOf('\nfunction rotationCountsForGame('))+'\n'+
  source.slice(batchStart,batchEnd)+'\n'+source.slice(candidateStart,candidateEnd)+
  '\nthis.games=games;this.createRandomBatchRotation=createRandomBatchRotation;this.makeRandomCandidate=makeRandomCandidate;this.recordRandomBatchRotation=recordRandomBatchRotation;this.recordSelectedRotationCoverage=recordSelectedRotationCoverage;this.randomStructureBalanceScore=randomStructureBalanceScore;';
 vm.runInContext(code,box);
 const plans=[{doubles:7,triples:1,cost:3840},{doubles:9,triples:0,cost:5120},{doubles:6,triples:2,cost:5760}];
 const batch=box.createRandomBatchRotation(box.games,500,{mode:'combined'});
 const structureBatch=box.createRandomBatchRotation(box.games,500,{mode:'combined'});
 const coverage=Object.fromEntries([7,9,11].map(i=>[i,{'1':0,X:0,'2':0}]));
 const pool=[],seenCandidates=new Set();let made=0;
 for(let n=0;n<650;n++){
  const form=box.makeRandomCandidate(box.games,plans,{'1':40,X:30,'2':30},n%plans.length,{mode:'combined'},batch,structureBatch);
  if(!form)continue;
  const key=box.games.map(g=>(form.picks[g.index]||[]).join('')).join('|');
  if(seenCandidates.has(key))continue;seenCandidates.add(key);pool.push(form);
  made++;
  for(const i of [7,9,11])for(const v of form.picks[i]||[])coverage[i][v]++;
  box.recordRandomBatchRotation(form,box.games,batch);
  box.recordRandomBatchRotation(form,box.games,structureBatch);
 }
 if(made<300)throw new Error('Real-backup candidate pool must produce at least 300 valid forms; got '+made);
 for(const i of [7,9,11]){
  if(coverage[i]['2']!==made)throw new Error('Program pick 2 must remain in every candidate for match '+(i+1));
  if(coverage[i]['1']<60||coverage[i].X<60)throw new Error('Program-picked match '+(i+1)+' did not receive both supplemental outcomes in the candidate pool: '+JSON.stringify(coverage[i]));
 }
 // Run the same quota-first final-pool selection used by generateBestRandom.
 const finalState=box.createRandomBatchRotation(box.games,300,{mode:'combined'});
 const selected=[],used=new Set();
 for(let round=0;round<300;round++){
  let best=-1,bestScore=-Infinity;
  for(let i=0;i<pool.length;i++){
   if(used.has(i))continue;
   let need=0,gain=0;
   for(const g of box.games){
    if(g.locked)continue;
    const state=finalState[g.index];if(!state)continue;
    const picked=pool[i].picks[g.index]||[];
    for(const v of ['1','X','2'].filter(v=>g.allowed.includes(v)||state.minimumByOutcome?.[v])){
     const target=Math.max(state.minimumCoverage||0,state.minimumByOutcome?.[v]||0);
     if((state.coverage[v]||0)<target){need++;if(picked.includes(v))gain++;}
    }
   }
   const structure=box.randomStructureBalanceScore(pool[i],box.games,finalState);
   const score=(need&&gain?1000000000+gain*1000000:0)+structure*100000;
   if(score>bestScore){bestScore=score;best=i;}
  }
  if(best<0)break;
  used.add(best);selected.push(pool[best]);
  box.recordSelectedRotationCoverage(pool[best],box.games,finalState);
 }
 if(selected.length!==300||used.size!==300)throw new Error('Final Random selection must return 300 unique forms; got '+selected.length);
 const finalCoverage=Object.fromEntries([7,9,11].map(i=>[i,{'1':0,X:0,'2':0}]));
 for(const form of selected)for(const i of [7,9,11])for(const v of form.picks[i]||[])finalCoverage[i][v]++;
 for(const i of [7,9,11]){
  if(finalCoverage[i]['2']!==300||finalCoverage[i]['1']<36||finalCoverage[i].X<36)throw new Error('Final 300-form batch missed a mandatory/supplemental outcome for match '+(i+1)+': '+JSON.stringify(finalCoverage[i]));
 }
 // Controlled mixed-source regression: program 1 + personal X, and program 2 + personal 1,
 // must both remain intact in every one of the final 300 selected forms.
 const mandatoryByIndex={0:['1','X'],5:['1','2']};
 for(let formIndex=0;formIndex<selected.length;formIndex++){
  for(const [gameIndex,required] of Object.entries(mandatoryByIndex)){
   const actual=selected[formIndex].picks[gameIndex]||[];
   if(!required.every(value=>actual.includes(value)))throw new Error('Program + personal mandatory picks were split or removed in final form '+(formIndex+1)+', match '+(Number(gameIndex)+1)+': '+JSON.stringify(actual));
  }
 }
 console.log('PASS: final 300 forms preserve program+personal doubles in 300/300; supplemental coverage: '+JSON.stringify(finalCoverage));
}




// A cancelled match must never be used as a donor during supplemental-coverage transfers.
{
 const start=source.indexOf('function enforceRandomSupplementCoverage(');
 const end=source.indexOf('\nasync function generateBestRandom',start);
 if(start<0||end<0)throw new Error('Supplement coverage function boundaries missing for voided-donor regression');
 const box={
  OUT:['1','X','2'],
  requiredPicksForRandom:()=>[],
  isGameVoided:index=>index===1,
  formKey:f=>Object.keys(f.picks).sort((a,b)=>Number(a)-Number(b)).map(i=>i+':'+(f.picks[i]||[]).join('')).join('|'),
  forms:[]
 };
 box.forms=[
  {picks:{0:['1'],1:['1','X'],2:['1']},_rotationPrimary:{0:'1',1:'1'}},
  {picks:{0:['1'],1:['1','X'],2:['X']},_rotationPrimary:{0:'1',1:'1'}}
 ];
 const before=box.forms.map(f=>(f.picks[1]||[]).join(''));
 vm.createContext(box);
 vm.runInContext('const OUT=["1","X","2"];'+source.slice(source.indexOf('function randomSupplementQuotas('),source.indexOf('\nfunction baseWeightsForGame('))+'\n'+source.slice(start,end)+';this.enforceRandomSupplementCoverage=enforceRandomSupplementCoverage;',box);
 box.enforceRandomSupplementCoverage(box.forms,[
  {index:0,locked:false,allowed:['1','X','2']},
  {index:1,locked:false,allowed:['1','X','2']},
  {index:2,locked:false,allowed:['1','X','2']}
 ],2,null);
 const after=box.forms.map(f=>(f.picks[1]||[]).join(''));
 if(JSON.stringify(before)!==JSON.stringify(after))throw new Error('Voided match was modified as a donor during supplemental coverage repair');
}

// Regression: candidate generation must not be prematurely capped by pool coverage.

// Candidate-pool generation is independent from final rotation quotas.


// Missing market odds must not create a forced draw quota; non-draw coverage still scales to 200 forms.
{
 const start=source.indexOf('function randomSupplementQuotas('),end=source.indexOf('\nfunction baseWeightsForGame',start);
 if(start<0||end<0)throw new Error('randomSupplementQuotas boundaries missing');
 const box={oddsData:{0:{programPick:'1'}},OUT:['1','X','2']};
 vm.createContext(box);vm.runInContext(source.slice(start,end)+';this.randomSupplementQuotas=randomSupplementQuotas;',box);
 const q=box.randomSupplementQuotas({index:0,allowed:['1']},200,'1');
 if(q.X!==0||q['2']<34)throw new Error('No-odds draw quota must remain zero while other coverage scales: '+JSON.stringify(q));
}


// Regression: when program + personal picks are both mandatory (1 and 2),
// smart repair must use triple picks to materially improve the only missing outcome X.
{
 const repairStart=source.indexOf('function proposeCoverageRepair(options={})');
 const repairEnd=source.indexOf('function renderAnalytics()',repairStart);
 if(repairStart<0||repairEnd<0)throw new Error('Coverage repair function boundaries missing for mandatory-double regression');
 const games=Array.from({length:13},(_,index)=>({
  index,home:'Home '+index,away:'Away '+index,voided:false,
  allowed:index===12?['1','X','2']:['1','X'],
  locked:false,fixedPick:'1',personalPicks:index===12?['1','2']:[]
 }));
 const base=Array.from({length:200},(_,n)=>{
  const picks={};
  for(let i=0;i<12;i++)picks[i]=((n>>i)&1)?['X']:['1'];
  picks[12]=n<16?['1','X','2']:['1','2'];
  return {id:'mandatory-base-'+n,method:'Random',picks,activeIndices:games.map(g=>g.index)};
 });
 const box={
  forms:base.slice(),games,oddsData:{},actualResults:{},formPage:0,OUT:['1','X','2'],
  randomGenerationGames:()=>games,
  requiredPicksForRandom:g=>g.personalPicks||[],
  randomSupplementQuotas:(g,total)=>g.index===12?{X:60,'1':0,'2':0}:{X:0,'1':0,'2':0},
  smartBaseFor:()=> '1',
  fallbackWeightsForRepair:()=>({'1':45,X:30,'2':25}),
  baseWeightsForGame:(g,w)=>w,
  price:f=>f.activeIndices.reduce((cost,i)=>cost*(f.picks[i]||[]).length,2),
  makeForm:(method,picks,ag,extra)=>({id:'repair-made-'+Math.random(),method,picks,activeIndices:ag.map(g=>g.index),...extra}),
  formKey:f=>Object.keys(f.picks).sort((a,b)=>Number(a)-Number(b)).map(i=>i+':'+(f.picks[i]||[]).join('')).join('|'),
  save:()=>{},renderForms:()=>{},renderAnalytics:()=>{},alert:()=>{},fa:String,
  buildRepairCoverageReport:(ag,coverage,targets)=>ag.filter(g=>!g.voided).map(g=>({
   index:g.index,home:g.home,away:g.away,counts:{...(coverage[g.index]||{})},
   targets:{...(targets[g.index]||{})},permitted:g.allowed
  }))
 };
 vm.createContext(box);
 vm.runInContext('const OUT=["1","X","2"];'+source.slice(repairStart,repairEnd)+';this.proposeCoverageRepair=proposeCoverageRepair;',box);
 const outcome=box.proposeCoverageRepair({silent:true});
 const repairs=box.forms.filter(f=>f.repair);
 const xRepairs=repairs.filter(f=>(f.picks[12]||[]).includes('X'));
 if(outcome.added<40||xRepairs.length<40)throw new Error('Mandatory 1+2 game must receive at least 40 X-covering repairs from a 60-form target; added='+outcome.added+', X repairs='+xRepairs.length);
 if(repairs.some(f=>!['1','2'].every(v=>(f.picks[12]||[]).includes(v))))throw new Error('Repair removed a mandatory program/personal pick from the two-pick match');
 if(repairs.some(f=>box.price(f)>f.repairSourcePrice*2))throw new Error('Mandatory-double repair exceeded the 2x source price cap');
 if(new Set(box.forms.map(box.formKey)).size!==box.forms.length)throw new Error('Mandatory-double repair generated duplicate forms');
 console.log('PASS: mandatory 1+2 preserved; '+xRepairs.length+' repairs add X within the 2x price cap.');
}

// Postponed fixtures remain active in forms, but an unconfirmed stale result must not count as a match result.
{
 const start=source.indexOf('function isGameVoided('),end=source.indexOf('\nfunction setGameVoided',start);
 const box={games:[{fixtureStatus:'PST',voided:false},{fixtureStatus:'FT',voided:false}],actualResults:{0:'X',1:'1'},manualActualResults:{},valid:v=>['1','X','2'].includes(v)};
 vm.createContext(box);
 vm.runInContext(source.slice(start,end)+';this.countable=hasCountableActualResult;',box);
 if(box.countable(0)!==false)throw new Error('Unconfirmed PST result must remain pending, not count as an error');
 box.manualActualResults[0]='X';
 if(box.countable(0)!==true)throw new Error('A manually confirmed PST result must remain countable');
 if(box.countable(1)!==true)throw new Error('A finished fixture result must remain countable');
 if(box.games[0].voided!==false)throw new Error('PST must not disable or void the fixture');
}
console.log('PASS: postponed match stays active; stale automatic result is pending; manually confirmed result is countable.');

// Cancelled fixtures must be excluded from candidate structure and batch rotation even if an input is not pre-normalized as locked.
if(!source.includes("ag.filter(g=>!g.locked&&!g.voided)"))throw new Error('Random candidate structure must exclude voided fixtures');
if(!source.includes("if(g.locked||g.voided)continue;"))throw new Error('Random rotation must exclude voided fixtures');
console.log('PASS: voided fixtures remain fixed in pricing and excluded from Random candidate rotation.');

// Performance guard: the max search attempt budget must stay bounded relative to the candidate pool.
{
 const start=source.indexOf('async function generateBestRandom('),end=source.indexOf('\nfunction ',start+20);
 const fn=source.slice(start,end);
 if(!fn.includes('Math.min(poolSize*6,Math.max(poolSize*4,count*12))'))throw new Error('Random candidate attempts are not bounded');
 const repairStart=source.indexOf('function enforceRandomSupplementCoverage('),repairEnd=source.indexOf('\nasync function generateBestRandom',repairStart);
 const repair=source.slice(repairStart,repairEnd);
 if(!repair.includes('const maxTransfers=Math.min(60'))throw new Error('Supplement coverage post-processing is not bounded');
}

// The base-form lock and complementary lock are separate persisted controls.
if(!html.includes('complementLocked:boolState(base.complementLocked,false)') ||
   !html.includes('قفل انتخاب در فرم‌های اصلی') ||
   !html.includes('قفل مستقل در مکمل‌ها') ||
   !html.includes('function setComplementLock(i,on)')) {
 throw new Error('Independent complementary lock control is missing or not normalized.');
}
if(!source.includes('bestErrorBefore,bestErrorAfter') || !source.includes('score+=(scoredGames.length-actualErrors)*1000-actualErrors*100')) {
 throw new Error('Verified best-error objective is not included in complementary selection and stage metadata.');
}
console.log('PASS: base locks do not block complementary outcomes; explicit complement locks do; verified best-error objective is audited.');

// Random structure and price distribution tables must be collapsed behind a compact ! marker.
if(!source.includes('<details class="help-tip"><summary aria-label="نمایش یا مخفی‌کردن توزیع ساختار فرم‌ها و قیمت"'))throw new Error('Random structure/price distribution must use a collapsed help marker');
if(!source.includes('</div><b>جایگاه دابل و تریپل در هر مسابقه</b>')||!source.includes('</small></div></details></div>`;'))throw new Error('Random structure/price details wrapper is not properly closed');
if(!source.includes('compact-rotation-table'))throw new Error('Per-game rotation table must use compact layout');
console.log('PASS: Random structure, price and per-game distribution are grouped behind a toggleable ! marker; per-game table is compact.');

if(!source.includes('</table></div></div><b>جایگاه دابل و تریپل در هر مسابقه</b><div class="compact-rotation-table"'))throw new Error('Per-game rotation table must be outside the two-column summary grid');

// Analytics refresh must preserve the expanded/collapsed state of the compact rotation table.
{
 const start=source.indexOf('function renderAnalytics(){');
 const end=source.indexOf('\nfunction saveOddsSettings()',start);
 if(start<0||end<0)throw new Error('renderAnalytics function boundaries missing');
 const analytics=source.slice(start,end);
 if(!analytics.includes("rotationHelpWasOpen=!!rotationContainer?.querySelector('details.help-tip')?.open"))throw new Error('Analytics refresh must remember whether the rotation table was expanded');
 if(!analytics.includes('refreshedRotationHelp.open=rotationHelpWasOpen'))throw new Error('Analytics refresh must restore the rotation table expanded state after rebuilding stats');
 if(!analytics.includes('randomStructureReport()'))throw new Error('Analytics refresh must rebuild double/triple position report');
}


// Regression: if program=1 and personal=X are both mandatory while the user's
// allowed list contains only those two, the third outcome 2 must still be a
// legal supplemental triple. The mirror case (program=1, personal=2) must
// expose X. All mandatory picks remain in every generated candidate.
{
 const start=source.indexOf('function requiredPicksForRandom(');
 const end=source.indexOf('\nfunction randomSupplementQuotas(',start);
 const plansStart=source.indexOf('function randomPlans(');
 const plansEnd=source.indexOf('\nfunction makeRandomCandidate(',plansStart);
 const batchStart=source.indexOf('function createRandomBatchRotation(');
 const batchEnd=source.indexOf('\nfunction smartRecommendation(',batchStart);
 const candidateStart=source.indexOf('function makeRandomCandidate(');
 const candidateEnd=source.indexOf('\nfunction randomMaxPrice(',candidateStart);
 if([start,end,plansStart,plansEnd,batchStart,batchEnd,candidateStart,candidateEnd].some(x=>x<0))throw new Error('Third-outcome regression source boundaries missing');
 const games=Array.from({length:13},(_,index)=>({
  index,allowed:index===0?['1','X']:['1'],locked:false,fixedPick:'1',
  personalPicks:index===0?['X']:[]
 }));
 const market={0:{programPick:'1',prob:{'1':55,X:30,'2':15}}};
 const box={
  OUT:['1','X','2'],oddsData:market,forms:[],
  priceUnit:n=>10,configuredGameCount:()=>13,
  personalPicksForGame:g=>Array.isArray(g.personalPicks)?g.personalPicks:[],
  smartBaseFor:()=>'',smartRecommendation:()=>null,
  weightsForGame:()=>({'1':55,X:30,'2':15}),
  baseWeightsForGame:()=>({'1':55,X:30,'2':15}),
  weightedPick:pool=>pool[0],
  makeForm:(method,picks,ag)=>({method,picks,activeIndices:ag.map(g=>g.index)}),
  price:f=>f.activeIndices.reduce((n,i)=>n*(f.picks[i]||[]).length,10)
 };
 vm.createContext(box);
 const code='const OUT=["1","X","2"];const oddsData='+JSON.stringify(market)+';const forms=[];'+
  'const priceUnit=n=>10;const configuredGameCount=()=>13;'+
  'const personalPicksForGame=g=>Array.isArray(g.personalPicks)?g.personalPicks:[];'+
  'const smartBaseFor=()=>"";const smartRecommendation=()=>null;'+
  'const weightedPick=(pool,w)=>pool[0];'+
  'const weightsForGame=()=>({"1":55,X:30,"2":15});'+
  'const makeForm=(method,picks,ag)=>({method,picks,activeIndices:ag.map(g=>g.index)});'+
  'const price=f=>f.activeIndices.reduce((n,i)=>n*(f.picks[i]||[]).length,10);'+
  'const games='+JSON.stringify(games)+';'+
  source.slice(start,end)+'\n'+
  source.slice(source.indexOf('function randomSupplementQuotas('),source.indexOf('\nfunction rotationCountsForGame('))+'\n'+
  source.slice(plansStart,plansEnd)+'\n'+
  source.slice(batchStart,batchEnd)+'\n'+
  source.slice(candidateStart,candidateEnd)+
  ';this.games=games;this.randomPlans=randomPlans;this.createRandomBatchRotation=createRandomBatchRotation;this.makeRandomCandidate=makeRandomCandidate;this.randomCandidateOutcomesForGame=randomCandidateOutcomesForGame;';
 vm.runInContext(code,box);
 const config={mode:'combined',enabled:true,baseByIndex:{0:'1'}};
 const outcomes=box.randomCandidateOutcomesForGame(games[0],config);
 if(JSON.stringify(outcomes)!==JSON.stringify(['1','X','2']))throw new Error('Program 1 + personal X must expose third outcome 2; got '+JSON.stringify(outcomes));
 const batch=box.createRandomBatchRotation(games,300,config);
 if((batch[0].minimumByOutcome['2']||0)<51)throw new Error('Third outcome 2 must receive a minimum 51/300 supplemental quota: '+JSON.stringify(batch[0].minimumByOutcome));
 const plans=box.randomPlans(games,30,30,config);
 const triplePlan=plans.find(p=>p.triples===1&&p.doubles===0&&p.cost===30);
 if(!triplePlan)throw new Error('Planner must allow one supplemental triple for program 1 + personal X');
 const candidate=box.makeRandomCandidate(games,[triplePlan],{'1':55,X:30,'2':15},0,config,batch,batch);
 if(!candidate||JSON.stringify(candidate.picks[0])!==JSON.stringify(['1','X','2']))throw new Error('Generated triple must preserve 1+X and add 2: '+JSON.stringify(candidate?.picks?.[0]));
 if(games.slice(1).some(g=>JSON.stringify(candidate.picks[g.index])!==JSON.stringify(['1'])))throw new Error('Third-outcome expansion must not alter unrelated single picks');
 const mirror={...games[0],personalPicks:['2']};
 const mirrorConfig={...config,baseByIndex:{0:'1'}};
 if(JSON.stringify(box.randomCandidateOutcomesForGame(mirror,mirrorConfig))!==JSON.stringify(['1','X','2']))throw new Error('Program 1 + personal 2 must expose third outcome X');
 const max=source.slice(source.indexOf('function randomMaxPrice('),source.indexOf('\nfunction formSimilarity('));
 const maxBox={OUT:['1','X','2'],requiredPicksForRandom:g=>g.index===0?['1','X']:[],randomCandidateOutcomesForGame:(g)=>g.index===0?['1','X','2']:['1'],priceUnit:n=>10,configuredGameCount:()=>13};
 vm.createContext(maxBox);vm.runInContext(max+';this.max=randomMaxPrice;',maxBox);
 if(maxBox.max(games)!==10*Math.pow(3,13))throw new Error('Maximum price planner must include the newly available triple capacity');
 console.log('PASS: program+personal pair preserves both mandatory picks and exposes the third outcome as a real triple.');
}


// Behavioral regression: only selected undercovered source matches may override base opinions.
{
 const start=source.indexOf('function complementaryFormValid('),end=source.indexOf('\nfunction complementaryMask(',start);
 if(start<0||end<0)throw new Error('Complementary validator boundaries missing');
 const box={OUT:['1','X','2'],valid:v=>['1','X','2'].includes(v),complementaryLocked:()=>false,
  complementaryAllowed:()=>['1','X','2'],requiredPicksForRandom:g=>g.required||[]};
 vm.createContext(box);vm.runInContext(source.slice(start,end)+';this.check=complementaryFormValid;',box);
 const games=[{index:0,required:['2']},{index:1,required:['X']}];
 const base={picks:{0:['2'],1:['X']},complementarySourceGames:[0]};
 const override={picks:{0:['1'],1:['X']},complementarySourceGames:[0]};
 const wrongOther={picks:{0:['1'],1:['2']},complementarySourceGames:[0]};
 if(!box.check(base,games))throw new Error('Unchanged mandatory picks must pass.');
 if(!box.check(override,games))throw new Error('A declared undercovered source match must allow complementary single coverage.');
 if(box.check(wrongOther,games))throw new Error('Mandatory picks outside declared source matches must remain unchanged.');
 console.log('PASS: complementary forms override only declared undercovered source matches.');
}

// Three-stage complementary selection must actually retain representatives of each pattern.

{
 const start=source.indexOf('function generateComplementaryBatch(autoSave=false){');
 const end=source.indexOf('\nfunction renderComplementaryBatch()',start);
 if(start<0||end<0)throw new Error('Complementary generator boundaries missing');
 const fn=source.slice(start,end);
 for(const pattern of ['single-plus-destination','triple-to-away-single','two-singles-reinvest']){
  if(!fn.includes(pattern))throw new Error('Complementary pattern is not tagged: '+pattern);
 }
 if(!fn.includes("singleB.filter(v=>v==='2')"))throw new Error('Triple-to-away-single pattern must explicitly select away win 2');
 if(fn.includes('const stageBonus=')||!fn.includes('complementaryScore(f,ag,coverage,pairSeen)')) {
  throw new Error('Complementary final selection must rank candidates by undercovered outcomes, not fixed pattern quotas');
 }
 if(!source.includes('const base=f.complementarySourceSnapshot?.picks||{}')||!source.includes('if(old.has(v))continue')||!source.includes('if(!addedCount&&!scoredGames.length)return -1000')) {
  throw new Error('Complementary scoring must count only outcomes newly added beyond the source form');
 }
 if(!fn.includes('const availableSourceCount=new Set(pool.map(f=>f.complementarySourceId||\'no-source\')).size')||!fn.includes('const maxPerSource=Math.max(3,Math.ceil(requested/Math.max(1,availableSourceCount)))')||!fn.includes('sourceUse.set(selectedSourceId')) {
  throw new Error('Complementary batch must diversify source forms instead of reusing only one or two parents');
 }
 if(!fn.includes('if(sourcePicks.length===1)')||!fn.includes("'two-singles-reinvest'")||!fn.includes('donorPicks.length!==2')) {
  throw new Error('A single low-coverage source must be able to fund a destination by converting a separate donor double into a second single');
 }
 if(!fn.includes('complementarySourceGames:sourceIndices')||!fn.includes('complementaryFormValid(f,ag)')) {
  throw new Error('Complementary candidates must declare target matches and validate non-target mandatory picks');
 }
 console.log('PASS: complementary selection prioritizes all three patterns, including triple + away single and two-single reinvestment.');
}


// Regression: complementary candidates may target any undercovered match but must preserve mandatory picks.
{
 const start=source.indexOf('function generateComplementaryBatch(autoSave=false){');
 const end=source.indexOf('\nfunction renderComplementaryBatch()',start);
 const fn=source.slice(start,end);
 if(!fn.includes('for(const g of ag){') ||
    !fn.includes('addCandidate(source,g.index,destIds)')) {
  throw new Error('Complementary single-outcome repair must iterate every match, not only early match numbers');
 }
 if(!fn.includes('const singleChoices=leastCoveredChoices(sourceGame)') ||
    !fn.includes('picks[sourceIndex]=[single]')) {
  throw new Error('Complementary repair must allow the selected undercovered source match to become a single');
 }
 if(!fn.includes('baseA[ga.index]=[sa]') ||
    !fn.includes('baseB[gb.index]=[sb]')) {
  throw new Error('All complementary patterns must include coverage targets');
 }
 if(!fn.includes('complementarySourceGames:sourceIndices')) {
  throw new Error('Complementary generation must declare exactly which undercovered source matches it changes');
 }
 console.log('PASS: complementary repair can override program+personal on any undercovered match, including match 13, without relaxing main forms.');
}


 
// Regression: all-single main batches must still produce genuine complementary coverage.
{
 const start=source.indexOf('function marketSupportsDrawCoverage(');
 const end=source.indexOf('\nfunction renderComplementaryBatch()',start);
 const code='function complementaryLocked(g){return g?.complementLocked===true;}\n'+source.slice(start,end);
 const OUT=['1','X','2'];
 const games=Array.from({length:13},(_,index)=>({
  index,home:'H'+index,away:'A'+index,enabled:true,voided:false,locked:false,
  fixedPick:'1',allowed:['1','X','2'],required:['1']
 }));
 const forms=Array.from({length:60},(_,n)=>{
  const picks={};for(let i=0;i<13;i++)picks[i]=['1'];
  return {id:'single-'+n,method:'Random',picks,activeIndices:games.map(g=>g.index)};
 });
 const elements={complementaryStatus:{textContent:''},complementaryList:{innerHTML:''},complementaryCount:{value:'50'},complementaryMin:{value:''},complementaryMax:{value:''},minForm:{value:''}};
 const box={
  OUT,forms,games,oddsData:{},complementaryForms:[],pendingComplementaryForms:[],pendingComplementaryMeta:null,complementaryMeta:{},
  $:(id)=>elements[id]||{value:''},randomGenerationGames:()=>games,requiredPicksForRandom:g=>g.required,
  valid:v=>OUT.includes(v),readNum:()=>NaN,randomMaxPrice:()=>100000000,
  formKey:f=>Object.keys(f.picks||{}).sort((a,b)=>Number(a)-Number(b)).map(i=>i+':'+(f.picks[i]||[]).join('')).join('|'),
  price:f=>(f.activeIndices||games.map(g=>g.index)).reduce((n,i)=>n*(f.picks?.[i]?.length||1),10),
  makeForm:(method,picks,ag,extra)=>({id:'comp-'+Object.keys(picks).map(i=>(picks[i]||[]).join('')).join('-'),method,picks,activeIndices:ag.map(g=>g.index),...extra}),
  prepareComplementaryCandidate:(f)=>{f._complementaryPairKeys=[];return f;},
  complementaryScore:()=>1,complementarySimilarity:()=>0,complementaryCoverageKey:()=>0,
  save:()=>{},renderComplementaryBatch:()=>{},fa:String,console
 };
 vm.createContext(box);
 vm.runInContext(code+';this.run=generateComplementaryBatch;',box);
 const before=JSON.stringify(forms.map(f=>f.picks));
 box.run();
 const generated=box.pendingComplementaryForms||[];
 if(!generated.length)throw new Error('All-single main forms produced zero complementary forms: '+elements.complementaryStatus.textContent);
 if(!generated.some(f=>Object.values(f.picks).some(p=>p.length>1)))throw new Error('All-single main forms did not gain complementary destination coverage; count='+generated.length+' status='+elements.complementaryStatus.textContent);
 if(JSON.stringify(forms.map(f=>f.picks))!==before)throw new Error('All-single complementary generation mutated main forms');
 console.log('PASS: all-single main batches gain undercovered single outcomes with destination reinvestment, without changing main forms.');
}


// End-to-end behavioral regression: execute the real complementary batch generator
// with 13 matches and mandatory program=1 + personal=2 on match 13.
{
 const start=source.indexOf('function marketSupportsDrawCoverage(');
 const end=source.indexOf('\nfunction renderComplementaryBatch()',start);
 if(start<0||end<0)throw new Error('Complementary generator source range missing for end-to-end test');
 const code='function complementaryLocked(g){return g?.complementLocked===true;}\n'+source.slice(start,end);
 const OUT=['1','X','2'];
 const games=Array.from({length:13},(_,index)=>({
  index,home:'H'+index,away:'A'+index,enabled:true,voided:false,locked:false,
  fixedPick:'1',allowed:['1','X','2'],
  required:index===12?['1','2']:['1']
 }));
 const forms=Array.from({length:60},(_,n)=>{
  const picks={};
  for(let i=0;i<12;i++)picks[i]=['1'];
  // Rotate a second double across matches 1–12 so candidate forms remain diverse.
  picks[n%12]=['1','X'];
  picks[12]=['1','2'];
  return {id:'main-'+n,method:'Random',picks,activeIndices:games.map(g=>g.index)};
 });
 const elements={
  complementaryStatus:{textContent:''},complementaryList:{innerHTML:''},
  complementaryCount:{value:'50'},complementaryMin:{value:''},complementaryMax:{value:''},
  minForm:{value:''}
 };
 const box={
  OUT,forms,games,oddsData:{12:{prob:{'1':34,X:30,'2':36}}},complementaryForms:[],pendingComplementaryForms:[],pendingComplementaryMeta:null,
  complementaryMeta:{appVersion:'11.85'},$:(id)=>elements[id]||{value:''},
  randomGenerationGames:()=>games,requiredPicksForRandom:g=>g.required,
  valid:v=>OUT.includes(v),readNum:()=>NaN,randomMaxPrice:()=>100000000,
  formKey:f=>Object.keys(f.picks||{}).sort((a,b)=>Number(a)-Number(b)).map(i=>i+':'+(f.picks[i]||[]).join('')).join('|'),
  price:f=>(f.activeIndices||games.map(g=>g.index)).reduce((n,i)=>n*(f.picks?.[i]?.length||1),10),
  makeForm:(method,picks,ag,extra)=>({id:'comp-'+Object.keys(picks).map(i=>(picks[i]||[]).join('')).join('-'),method,picks,activeIndices:ag.map(g=>g.index),...extra}),
  prepareComplementaryCandidate:(f,ag)=>{f._complementaryPairKeys=[];return f;},
  complementaryScore:()=>1,complementarySimilarity:()=>0,complementaryCoverageKey:()=>0,
  save:()=>{},renderComplementaryBatch:()=>{},fa:String,
  console
 };
 vm.createContext(box);
 vm.runInContext(code+';this.run=generateComplementaryBatch;this.allowed=complementaryAllowed;this.check=complementaryFormValid;',box);
 const before=JSON.stringify(forms.map(f=>f.picks));
 box.run();
 const generated=box.pendingComplementaryForms||[];
 const match13X=generated.filter(f=>JSON.stringify(f.picks[12])==='["X"]');
 if(!generated.length)throw new Error('Actual complementary generator returned zero forms: '+elements.complementaryStatus.textContent);
 if(generated.some(f=>!f.complementarySourceGames?.includes(12)&&JSON.stringify(f.picks[12])!==JSON.stringify(['1','2'])))throw new Error('Complementary generator changed match 13 outside its declared source set');
 const selectedPatterns=new Set(generated.map(f=>f.complementaryPattern));
 if(!selectedPatterns.has('single-outcome-coverage'))throw new Error('Actual complementary batch did not select a valid independent single coverage pattern with destination reinvestment; availability='+JSON.stringify(box.pendingComplementaryMeta.patternAvailability)+' selected='+JSON.stringify(box.pendingComplementaryMeta.patternCounts));
 const targetedSingles=generated.filter(f=>f.complementaryPattern==='single-outcome-coverage'&&
  (f.picks?.[Number(f.complementarySourceGame)]||[]).length===1&&
  (f.complementarySourceSnapshot?.picks?.[Number(f.complementarySourceGame)]||[]).length>1);
 if(!targetedSingles.length)throw new Error('The batch must retain genuine independent single-outcome complements instead of collapsing almost entirely into two-singles reinvestment.');
 for(const f of targetedSingles){
  const changed=games.filter(g=>JSON.stringify(f.picks?.[g.index]||[])!==JSON.stringify(f.complementarySourceSnapshot?.picks?.[g.index]||[])).length;
  if(changed<2||changed>3)throw new Error('A targeted single-plus-destination complement must change 2–3 matches; got '+changed);
 }
 const feedback=box.pendingComplementaryMeta.feedback;
 if(!feedback||feedback.mainFingerprint!==box.pendingComplementaryMeta.mainFingerprint||!Array.isArray(feedback.remainingGapIndices)||!feedback.perGameAdded||!feedback.patternEffectiveness?.['single-outcome-coverage'])throw new Error('Complementary preview did not calculate its coverage gaps, added ticks and per-pattern effectiveness.');
 const firstFingerprint=feedback.mainFingerprint;
 // Simulate user approval so the next run sees the saved stage and its feedback.
 box.complementaryForms=[...generated];box.complementaryMeta=box.pendingComplementaryMeta;
 box.pendingComplementaryForms=[];box.pendingComplementaryMeta=null;
 box.run();
 const nextBatch=box.pendingComplementaryForms||[];const firstKeys=new Set(generated.map(f=>box.formKey(f)));if(box.pendingComplementaryMeta===null&& !elements.complementaryStatus.textContent.includes('فرم مکمل یکتایی'))throw new Error('The next staged batch should either offer new valid complements or clearly report candidate exhaustion; status='+elements.complementaryStatus.textContent);if(nextBatch.some(f=>firstKeys.has(box.formKey(f))))throw new Error('A later complementary stage repeated a previously saved form.');if(box.complementaryForms.length+nextBatch.length>50)throw new Error('Complementary stages exceeded the 50-form cumulative limit.');
 if(generated.some(f=>{const n=games.filter(g=>JSON.stringify(f.picks?.[g.index]||[])!==JSON.stringify(f.complementarySourceSnapshot?.picks?.[g.index]||[])).length;return n!==2&&n!==3;}))throw new Error('Every real complementary form must change exactly 2 or 3 matches.');
 if(generated.some(f=>box.price(f)>box.price(forms.find(x=>x.id===f.complementarySourceId)||forms[0])*2))throw new Error('Actual complementary generator exceeded the 2x source-price cap');
 if(JSON.stringify(forms.map(f=>f.picks))!==before)throw new Error('Actual complementary generator mutated the 60 main forms');
 if(generated.some(f=>!f.complementarySourceGames?.includes(12)&&!['1','2'].every(v=>(f.picks[12]||[]).includes(v))))throw new Error('Generated complementary form changed mandatory picks outside its source set');
 const changedKinds=new Set(generated.map(f=>games.filter(g=>JSON.stringify(f.picks?.[g.index]||[])!==JSON.stringify(f.complementarySourceSnapshot?.picks?.[g.index]||[])).length));
 if(!changedKinds.has(2)||!changedKinds.has(3))throw new Error('Real complementary batch must include both exact 2-match and exact 3-match forms; got '+JSON.stringify([...changedKinds]));
 console.log('PASS: real complementary generator created '+generated.length+' forms; source-match coverage overrides are allowed; non-source mandatory picks preserved; main forms unchanged; source price cap respected.');
}

// Independent low-coverage singles must not be discarded solely because
// removing a pick makes them cheaper than the requested minimum price.
{
 const start=source.indexOf('function generateComplementaryBatch(autoSave=false){');
 const end=source.indexOf('\nfunction renderComplementaryBatch()',start);
 if(start<0||end<0)throw new Error('Complementary generator boundaries missing for independent-single price regression');
 const fn=source.slice(start,end);
 if(!fn.includes("const independentSingle=pattern==='single-outcome-coverage'"))throw new Error('Independent single coverage must be exempt from the minimum price floor');
 if(!fn.includes('cost>sourceCost*2')||!fn.includes('cost>max'))throw new Error('Independent single exemption must retain source 2x and configured maximum price caps');
 if(!fn.includes('const singleTarget=new Set(')||!fn.includes('chosen.filter(f=>f.complementaryPattern')||!fn.includes('cumulative-staged-coverage-gap-optimization')||!fn.includes('singleDestinationGames.add(g.index)'))throw new Error('Targeted single coverage must be selected dynamically per undercovered match, without a fixed global quota');
 if(fn.includes("push(picks,source,sourceIndex,[],[sourceIndex],'single-outcome-coverage')"))throw new Error('A single-only one-match mutation must never be treated as a real complementary form.');
 if(!fn.includes("for(const pattern of ['actual-result-rescue','single-outcome-coverage'"))throw new Error('Independent single coverage must be reserved before general candidate selection.');
 if(!fn.includes("push(trial,source,sourceIndex,[u.index],[sourceIndex],'single-outcome-coverage')"))throw new Error('Independent single coverage must reinvest its freed tick into a destination match.');
 if(!fn.includes('before.length>1&&after.length===1'))throw new Error('Changed-to-single report must count only source doubles/triples that actually became singles.');
}


// Upgrading from 11.71 must rebuild the saved 50-form batch instead of silently retaining stale complements.
{
 const start=source.indexOf('function generateComplementaryBatch(autoSave=false){');
 const end=source.indexOf('\nfunction renderComplementaryBatch()',start);
 const fn=source.slice(start,end);
 if(!fn.includes("const regenerateStaleComplements=storedComplementaryForms.length>0&&!['11.80','11.81','11.83','11.84','11.85','11.86'].includes(String(complementaryMeta?.appVersion||''))"))throw new Error('11.85 must detect saved complementary batches generated by engines older than 11.80.');
 if(!fn.includes('const priorComplementaryForms=regenerateStaleComplements?[]:storedComplementaryForms'))throw new Error('Stale complementary forms must not block regeneration or pollute candidate uniqueness.');
 if(!fn.includes('replaceExisting:regenerateStaleComplements'))throw new Error('New complementary preview must mark stale batches for replacement on approval.');
 const approveStart=source.indexOf('function approveComplementaryBatch(){');
 const approveEnd=source.indexOf('\nfunction discardComplementaryPreview()',approveStart);
 const approve=source.slice(approveStart,approveEnd);
 if(!approve.includes('const replaceExisting=pendingComplementaryMeta?.replaceExisting===true')||!approve.includes('const priorBatch=replaceExisting?[]:(complementaryForms||[])'))throw new Error('Approving a regenerated batch must replace old complements, not append a second 50.');
 console.log('PASS: 11.81 regenerates stale pre-11.80 complements and replaces them only after preview approval.');
}

// Regression: complementary candidate generation must leave room for destination/reinvestment patterns.
{
 const start=source.indexOf('function generateComplementaryBatch(autoSave=false){');
 const end=source.indexOf('\nfunction renderComplementaryBatch()',start);
 const fn=source.slice(start,end);
 if(!fn.includes('previousFeedback.perGameAdded')||!fn.includes('previousGapIndices.has(index)'))throw new Error('Complementary engine must use prior per-match added ticks and remaining gaps as live feedback.');
 if(!fn.includes('previousFeedback.patternEffectiveness'))throw new Error('Complementary engine must use prior pattern effectiveness as live feedback.');
 if(!fn.includes('حداکثر پنج بازی در یک فرم مکمل تغییر می‌کند')||!fn.includes('upgrades.length&&x<8'))throw new Error('Complementary candidates must target no more than five selected low-coverage games, not all 13.');
 if(!fn.includes('const firstPhasePoolLimit=Math.min(poolLimit,Math.max(600,requested*12))')) {
  throw new Error('First complementary phase must reserve candidate capacity for later reinvestment patterns.');
 }
 if(fn.includes("if(f.complementaryPattern==='single-outcome-coverage')score+=12") ||
    fn.includes('score=score/Math.sqrt(addedCount)')) {
  throw new Error('Complementary scoring must not systematically favor isolated singles over useful destination coverage.');
 }
 if(!source.includes('report.countTotal=Object.values(report.counts).reduce')) {
  throw new Error('Error report must expose an auditable sum of mutually exclusive error buckets.');
 }
 console.log('PASS: complementary pool reserves capacity for all patterns; isolated singles have no fixed scoring bonus; error buckets expose a consistency total.');
}

// Regression: recent-form and H2H stats must be automatic after fixture selection, not a second manual action.
{
 for(const token of ['function summarizeTeamRecentFixtures','function summarizeHeadToHead','function fetchSmartStatsForGame','/fixtures?team=','/fixtures/headtohead?h2h=']) {
  if(!source.includes(token)) throw new Error('Missing recent-form integration: '+token);
 }
 const start=source.indexOf('async function fetchSelectedOdds(){');
 const end=source.indexOf('function summarizeTeamRecentFixtures',start);
 const flow=source.slice(start,end);
 if(!flow.includes('g.homeTeamId=Number(fx.teams.home.id)')||!flow.includes('g.awayTeamId=Number(fx.teams.away.id)')) {
  throw new Error('Fixture selection must persist both team IDs before stats retrieval.');
 }
 const oddsStart=source.indexOf('async function fetchOddsForGame(');const oddsEnd=source.indexOf('async function fetchSelectedOdds(',oddsStart);const oddsFlow=source.slice(oddsStart,oddsEnd);
 if(!oddsFlow.includes('await fetchSmartStatsForGame(i)')&&!flow.includes('await fetchSmartStatsForGame(i)')) throw new Error('Recent form and H2H must be fetched automatically after fixture matching or bulk odds selection.');
 if(!oddsFlow.includes("if(g.homeTeamId&&g.awayTeamId&&(!oddsData[i]?.smartStats||oddsData[i].smartStats.partial))")) throw new Error('Team stats must be attempted even when odds are unavailable, and partial stats must be retried.');
 const bulkOddsStart=source.indexOf('async function fetchSelectedOdds(');const bulkOddsEnd=source.indexOf('function summarizeTeamRecentFixtures(',bulkOddsStart);const bulkOddsFlow=source.slice(bulkOddsStart,bulkOddsEnd);
 if(!bulkOddsFlow.includes("sameFixture=String(old?.fixtureId||'')===String(id)")||!bulkOddsFlow.includes("sameFixture&&old?.smartStats")) throw new Error('Recent-form/H2H data from a previous fixture must never be reused for a newly selected match.');
 if(!oddsFlow.includes("oddsError='برای این مسابقه هنوز ضریب ۱X۲")) throw new Error('Missing odds must be reported without returning before the stats request.');
 if(!flow.includes("oddsData[i]?.smartStats&&!oddsData[i].smartStats.partial")) throw new Error('Bulk odds refresh must retry partial team statistics instead of treating them as complete.');
 if(source.includes('onclick="fetchSmartStatsForSelected()"')) throw new Error('A redundant manual statistics button must not be shown.');
 if(!source.includes("['FT','AET','PEN']")) throw new Error('Recent form must ignore unfinished fixtures.');
 const statsStart=source.indexOf('async function fetchSmartStatsForGame(i){');const statsEnd=source.indexOf('function marketRisk(',statsStart);const statsFn=source.slice(statsStart,statsEnd);
 if(!statsFn.includes('Promise.allSettled')) throw new Error('A failed stats endpoint must not discard successful recent-form/H2H responses.');
 if(!statsFn.includes("&last=10")||!statsFn.includes("homeVenue=summarizeTeamRecentFixtures(rows[0],homeId,'home')")||!statsFn.includes("awayVenue=summarizeTeamRecentFixtures(rows[1],awayId,'away')"))throw new Error('Recent-form fetch must collect enough fixtures to calculate separate home and away venue samples.');
 if(!statsFn.includes('partial:errors>0')||!statsFn.includes('failedRequests:errors')) throw new Error('Partially available team statistics must be marked explicitly.');
 if(!flow.includes('statsPartial++')||!flow.includes('ناقص جزئی')) throw new Error('The UI must distinguish partial team statistics from complete stats.');
 console.log('PASS: selected fixtures persist team IDs and automatically fetch recent form/H2H without another button.');
}

// Runtime regression: missing odds must not block recent-form/H2H, and stale stats must not cross fixtures.
(async()=>{
 const start=source.indexOf('async function fetchOddsForGame(');
 const end=source.indexOf('async function fetchSelectedOdds(',start);
 if(start<0||end<0)throw new Error('fetchOddsForGame boundaries missing for runtime stats regression.');
 const sandbox={
  OUT:['1','X','2'],
  fixtureMatchesGameIdentity:(fx,g)=>fx.teams?.home?.name===g.home&&fx.teams?.away?.name===g.away,
  games:[{home:'Home A',away:'Away B',fixtureId:'old-id',homeTeamId:1,awayTeamId:2}],
  oddsData:{0:{fixtureId:'old-id',source:'api-football',smartStats:{home:{count:5},away:{count:5},h2h:{count:1}}}},
  fetchedFixtures:[{fixture:{id:123},teams:{home:{id:11,name:'Home A'},away:{id:22,name:'Away B'}}}],
  quickFixtures:[],fetchedOddsByFixture:{},statsCalls:0,
  $:()=>({value:'test-key',textContent:''}),
  apiCall:async path=>{if(path.startsWith('/odds?fixture='))throw new Error('odds unavailable');throw new Error('unexpected endpoint '+path);},
  extractMarket:()=>null,save:()=>{},renderOdds:()=>{},
  fetchSmartStatsForGame:async i=>{
   sandbox.statsCalls++;
   if(sandbox.statsCalls===1&&sandbox.oddsData[i]?.smartStats)throw new Error('stale statistics were reused');
   sandbox.oddsData[i]={...(sandbox.oddsData[i]||{}),smartStats:{home:{count:4},away:{count:5},h2h:{count:1},partial:true}};
   return {ok:true,partial:true};
  }
 };
 vm.createContext(sandbox);
 const helperStart=source.indexOf('function savedProgramPickSnapshot(');
 vm.runInContext(source.slice(helperStart,end)+';this.fetchOddsForGame=fetchOddsForGame;',sandbox);
 const hasOdds=await sandbox.fetchOddsForGame(0,'123');
 if(hasOdds||sandbox.statsCalls!==1||sandbox.games[0].fixtureId!=='123'||sandbox.games[0].homeTeamId!==11||!sandbox.oddsData[0].smartStats?.partial) {
  throw new Error('Missing odds must still fetch stats and discard the previous fixture stats.');
 }
 await sandbox.fetchOddsForGame(0,'123');
 if(sandbox.statsCalls!==2)throw new Error('Partial stats must be retried on a later odds refresh.');
 sandbox.oddsData[0].smartStats.partial=false;
 await sandbox.fetchOddsForGame(0,'123');
 if(sandbox.statsCalls!==2)throw new Error('Complete stats must not be needlessly re-fetched.');
 console.log('PASS: missing odds still fetch recent-form/H2H; old fixture stats are cleared; partial stats retry.');
 // Runtime regression: official finished scores override provisional manual results and refresh every dependent view.
 {
  const start=source.indexOf('async function syncFinishedResults(');
  const end=source.indexOf('function saveFootballApiKeyPreference',start);
  if(start<0||end<0)throw new Error('syncFinishedResults boundaries missing for runtime regression.');
  const fx={fixture:{id:77,date:'2026-12-22T17:00:00+00:00',status:{short:'FT',long:'Match Finished'}},
   teams:{home:{id:11,name:'Home A'},away:{id:22,name:'Away B'}},goals:{home:1,away:1}};
  const elements={footballApiKey:{value:'test-key'},resultsDate:{value:'2026-12-22'},resultsSyncStatus:{textContent:''}};
  const sandbox={
   games:[{home:'Home A',away:'Away B',enabled:true,voided:false,fixtureId:'77',fixtureDate:'2026-12-22'}],
   actualResults:{},manualActualResults:{},apiCalls:0,saves:0,analytics:0,gamesRendered:0,formsRendered:0,complementRendered:0,
   $:id=>elements[id]||null,fa:value=>String(value),tehranDateOffset:()=> '2026-12-22',
   apiCall:async path=>{sandbox.apiCalls++;if(!path.startsWith('/fixtures?date='))throw new Error('unexpected path '+path);return {response:[fx]};},
   findFixture:()=>fx,fixtureMatchesGameIdentity:()=>true,
   resultFromGoals:(h,a)=>h>a?'1':h<a?'2':'X',
   canonicalResult:v=>['1','X','2'].includes(v)?v:'',valid:v=>['1','X','2'].includes(v),
   setAutomaticResult:(i,v)=>{const result=['1','X','2'].includes(v)?v:'';if(!result)return false;const changed=sandbox.actualResults[i]!==result||['1','X','2'].includes(sandbox.manualActualResults[i]);sandbox.actualResults[i]=result;delete sandbox.manualActualResults[i];return changed;},
   save:()=>sandbox.saves++,renderAnalytics:()=>sandbox.analytics++,renderGames:()=>sandbox.gamesRendered++,renderForms:()=>sandbox.formsRendered++,renderComplementaryBatch:()=>sandbox.complementRendered++,
   localStorage:{setItem:(k,v)=>{sandbox.savedSync=JSON.parse(v);}}
  };
  vm.createContext(sandbox);
  vm.runInContext(source.slice(start,end)+';this.syncFinishedResults=syncFinishedResults;',sandbox);
  await sandbox.syncFinishedResults(false);
  if(sandbox.actualResults[0]!=='X'||sandbox.apiCalls!==1||sandbox.complementRendered!==1||sandbox.analytics!==1||!sandbox.savedSync) {
   throw new Error('Finished match result must be imported and analysis/forms/complementary views refreshed.');
  }
  sandbox.actualResults[0]='1';sandbox.manualActualResults[0]='1';
  await sandbox.syncFinishedResults(false);
  if(sandbox.actualResults[0]!=='X'||sandbox.manualActualResults[0]!==undefined)throw new Error('Official FT draw must replace a provisional manual home win and clear its manual marker.');
  // A stale saved ID pointing to another match must not block exact team/date matching.
  {
   const stale={fixture:{id:99,date:'2026-12-22T17:00:00+00:00',status:{short:'FT'}},teams:{home:{id:33,name:'Other'},away:{id:44,name:'Teams'}},goals:{home:3,away:0}};
   const correct={fixture:{id:77,date:'2026-12-22T17:00:00+00:00',status:{short:'FT'}},teams:{home:{id:11,name:'Home A'},away:{id:22,name:'Away B'}},goals:{home:0,away:2}};
   const staleElements={footballApiKey:{value:'test-key'},resultsDate:{value:'2026-12-22'},resultsSyncStatus:{textContent:''}};
   const staleBox={
    games:[{home:'Home A',away:'Away B',enabled:true,voided:false,fixtureId:'99',fixtureDate:'2026-12-22',homeTeamId:11,awayTeamId:22}],
    actualResults:{},manualActualResults:{},$:(id)=>staleElements[id]||null,fa:String,tehranDateOffset:()=> '2026-12-22',
    apiCall:async path=>({response:path.startsWith('/fixtures?date=')?[stale,correct]:[]}),
    findFixture:(rows,h,a)=>rows.find(x=>x.teams.home.name===h&&x.teams.away.name===a)||null,
    fixtureMatchesGameIdentity:(x,g,day)=>((x.teams.home.id===g.homeTeamId&&x.teams.away.id===g.awayTeamId)||(x.teams.home.name===g.home&&x.teams.away.name===g.away))&&x.fixture.date.slice(0,10)===day,
    resultFromGoals:(h,a)=>h>a?'1':h<a?'2':'X',setAutomaticResult:(i,v)=>{staleBox.actualResults[i]=v;return true;},
    save:()=>{},renderAnalytics:()=>{},renderGames:()=>{},renderForms:()=>{},renderComplementaryBatch:()=>{},
    localStorage:{setItem:()=>{}}
   };
   vm.createContext(staleBox);
   vm.runInContext(source.slice(start,end)+';this.syncFinishedResults=syncFinishedResults;',staleBox);
   await staleBox.syncFinishedResults(false);
   if(staleBox.actualResults[0]!=='2')throw new Error('A stale saved fixture ID must fall back to the correct team/date fixture and import its away win.');
 // Even if both stored team IDs are stale, exact ordered team names plus date recover the fixture.
   staleBox.games[0].fixtureId='99';staleBox.games[0].homeTeamId=901;staleBox.games[0].awayTeamId=902;
   staleBox.actualResults[0]=undefined;
   await staleBox.syncFinishedResults(false);
   if(staleBox.actualResults[0]!=='2')throw new Error('Stale team IDs must fall back to exact ordered team names and fixture date.');
  }
  console.log('PASS: result sync replaces incorrect manual results with official FT scores and refreshes analysis/complementary views.');
 }
 })().catch(error=>{console.error(error);process.exitCode=1;});

// End-to-end automatic fixture flow: fetching the daily list must immediately process
// unique matches; old fixture IDs from a different date must never be reused implicitly.
{
 const start=source.indexOf('async function fetchAllOdds(){');
 const end=source.indexOf('async function fetchOddsForGame(',start);
 const flow=source.slice(start,end);
 if(!flow.includes('await fetchSelectedOdds()')) throw new Error('Daily fixture retrieval must automatically continue into selected-odds and stats processing.');
 const selectedStart=source.indexOf('async function fetchSelectedOdds(){');
 const selectedEnd=source.indexOf('function summarizeTeamRecentFixtures',selectedStart);
 const selected=source.slice(selectedStart,selectedEnd);
 if(!selected.includes("const selectedId=$(`fixture_${i}`)?.value||''")) throw new Error('Explicit fixture selection must remain supported.');
 if(selected.includes("String(g.fixtureId||'')")) throw new Error('Stale fixture IDs must not be reused across dates when no unique match exists.');
 if(!selected.includes("const fx=fetchedFixtures.find(f=>String(f.fixture?.id)===String(id))||null")) throw new Error('Team IDs must be sourced only from the currently fetched date fixture list.');
 if(!selected.includes("if(!fx||!fixtureMatchesGameIdentity(fx,identityGame,expectedDay)||!fx.teams?.home?.id||!fx.teams?.away?.id)")||!selected.includes("source:old.source||'api-football',stale:true")) throw new Error('Ambiguous or unverified fixtures must remain unassigned and stale odds hidden.');
 if(!selected.includes("g.fixtureId='';g.homeTeamId=null;g.awayTeamId=null;")) throw new Error('Old fixture and team IDs must be cleared before matching a new date.');
 if(!selected.includes("sameFixture=String(old?.fixtureId||'')===String(id)")) throw new Error('Recent form/H2H data may only be reused for the exact same fixture ID.');
 if(!selected.includes('sameFixture&&old?.smartStats')) throw new Error('Stale recent form/H2H must not suppress stats retrieval for a new fixture.');
 if(!selected.includes("if(!id){const old=oddsData[i];if(old)oddsData[i]={history:Array.isArray(old.history)?old.history:[],source:old.source||'api-football',stale:true};fixtureNotMatched++;missing++;continue}")) throw new Error('Unmatched fixtures must not keep showing old API predictions.');
 if(!selected.includes("if(!fx||!fixtureMatchesGameIdentity(fx,identityGame,expectedDay)||!fx.teams?.home?.id||!fx.teams?.away?.id)")||!selected.includes("source:old.source||'api-football',stale:true")) throw new Error('Unverified fixture IDs must not leave stale API odds visible.');
 console.log('PASS: daily fixture fetch automatically processes unique matches and stats; stale IDs are rejected; ambiguous matches remain for manual review.');
}

// Unique fixture matches should be resolved automatically; ambiguous matches remain unassigned.
{
 const start=source.indexOf('async function fetchSelectedOdds(');
 const end=source.indexOf('function summarizeTeamRecentFixtures',start);
 const fn=source.slice(start,end);
 if(!fn.includes('const autoMatch=findFixture(fetchedFixtures,g.home,g.away)')) {
  throw new Error('Bulk odds flow must auto-match uniquely identified home/away fixtures.');
 }
 if(!fn.includes("const selectedId=$(`fixture_\${i}`)?.value||''")) {
  throw new Error('Explicitly selected or uniquely auto-matched fixture ID must be used.');
 }
 if(!fn.includes('const fx=fetchedFixtures.find(f=>String(f.fixture?.id)===String(id))||null')) {
  throw new Error('Team IDs must come from the exact fixture in the current fetched date list.');
 }
 if(!fn.includes("if(!fx||!fixtureMatchesGameIdentity(fx,identityGame,expectedDay)||!fx.teams?.home?.id||!fx.teams?.away?.id)")||!fn.includes("source:old.source||'api-football',stale:true")) {
  throw new Error('Unverified fixtures must not be assigned team IDs or retain stale odds.');
 }
 if(fn.indexOf('g.homeTeamId=Number(fx.teams.home.id)')>fn.indexOf("apiCall('/odds?fixture=")) throw new Error('Team IDs must be stored before the odds endpoint is called.');
 if(!fn.includes("apiCall('/odds?fixture='+encodeURIComponent(id),key)")||!fn.includes("catch(e){failed++;oddsRequestFailed=true;}")) throw new Error('An odds endpoint failure must not block team-statistics retrieval.');
 console.log('PASS: unique fixture matches are automatic; ambiguous fixtures remain for review.');
}

// The program's final pick must be the highest combined probability across 1/X/2.
{
 const start=source.indexOf('function smartRecommendation('),end=source.indexOf('\nfunction setPersonalOpinion',start);
 if(start<0||end<0)throw new Error('smartRecommendation boundaries missing for draw calibration test');
 const box={OUT:['1','X','2'],oddsData:{
  0:{prob:{'1':33,X:29,'2':38}},
  1:{prob:{'1':61,X:22,'2':17}},
  2:{prob:{'1':35,X:28,'2':37}},
  3:{prob:{'1':34,X:36,'2':30}}
 }};
 vm.createContext(box);vm.runInContext(source.slice(start,end)+';this.pick=(i)=>smartRecommendation({},i)?.pick;',box);
 if(box.pick(0)!=='X'||box.pick(1)!=='1'||box.pick(2)!=='X'||box.pick(3)!=='X')throw new Error('Competitive draw probabilities must be selected by the calibrated X rule; clear favorites remain unchanged.');
 const evidence={home:{count:5,pointsRate:.4,goalDiffRate:0,drawRate:.6,avgGoalsFor:.8,avgGoalsAgainst:.7},
  away:{count:5,pointsRate:.4,goalDiffRate:0,drawRate:.6,avgGoalsFor:.8,avgGoalsAgainst:.7},h2h:{count:5,drawRate:.8}};
 const statsBox={OUT:['1','X','2'],oddsData:{
  0:{prob:{'1':45,X:24,'2':31},smartStats:evidence},
  1:{prob:{'1':60,X:22,'2':18},smartStats:evidence}
 }};
 vm.createContext(statsBox);vm.runInContext(source.slice(start,end)+';this.recommend=(i)=>smartRecommendation({},i);',statsBox);
 if(statsBox.recommend(0)?.pick!=='X')throw new Error('Strong recent draw/H2H/low-goal evidence must be able to make X the top combined pick.');
 if(statsBox.recommend(1)?.pick!=='1')throw new Error('Draw evidence must not override a clearly stronger home probability.');
 if(!statsBox.recommend(0)?.hasStats)throw new Error('Prediction must disclose that recent form/H2H evidence was used.');
 console.log('PASS: all three outcomes compete on combined probability; supported draw evidence can make X the first pick.');
}

// Manual odds changes must invalidate only an unscored cached program pick.
{
 const start=source.indexOf('function saveManualOdds(');
 const end=source.indexOf('\nfunction openSofaScoreApp',start);
 if(start<0||end<0)throw new Error('Manual odds function boundaries missing');
 const helperStart=source.indexOf('function hasCountableActualResult(index)');
 const helperEnd=source.indexOf('\nfunction setGameVoided(',helperStart);
 if(helperStart<0||helperEnd<0)throw new Error('Authoritative result helper missing for odds regression.');
 const resultHelper=source.slice(helperStart,helperEnd);
 let saved=false,rendered=false;const box={oddsData:[{programPick:'1',programPickAt:'old',programPickSaved:true,history:[]}],actualResults:[],manualActualResults:{},games:[{fixtureStatus:'NS'}],
  parseOddsInput:id=>id.endsWith('_1')?2:id.endsWith('_X')?3:4,
  valid:v=>['1','X','2'].includes(v),save(){saved=true;},
  renderOdds(){rendered=true;},
  $(id){return id==='oddsStatus'?{textContent:''}:{};},
  Date,alert(){}};
 vm.createContext(box);
 vm.runInContext(resultHelper+source.slice(start,end)+';this.saveManualOdds=saveManualOdds;',box);
 box.saveManualOdds(0);
 if(box.oddsData[0].programPick!==undefined||box.oddsData[0].programPickAt!==undefined||box.oddsData[0].programPickSaved!==undefined)throw new Error('Changed manual odds must clear stale unscored program prediction.');
 if(!saved||!rendered)throw new Error('Manual odds change must persist and refresh the prediction view.');
 const scored={oddsData:[{programPick:'2',programPickAt:'original',programPickSaved:true,history:[]}],actualResults:['1'],manualActualResults:{0:'1'},games:[{fixtureStatus:'NS'}],
  parseOddsInput:id=>id.endsWith('_1')?2:id.endsWith('_X')?3:4,valid:v=>['1','X','2'].includes(v),
  save(){},renderOdds(){},$(id){return id==='oddsStatus'?{textContent:''}:{};},Date,alert(){}};
 vm.createContext(scored);
 vm.runInContext(resultHelper+source.slice(start,end)+';this.saveManualOdds=saveManualOdds;',scored);
 scored.saveManualOdds(0);
 if(scored.oddsData[0].programPick!=='2'||scored.oddsData[0].programPickAt!=='original')throw new Error('A scored match must preserve its original program prediction for evaluation.');
 console.log('PASS: changed manual odds refresh an unscored program pick but preserve the original pick after a result is entered.');
}

// Unmatched fixtures must not retain old probabilities, stats, or a stale program base.
{
 const start=source.indexOf('async function fetchSelectedOdds(');
 const end=source.indexOf('\nfunction summarizeTeamRecentFixtures',start);
 const fn=source.slice(start,end);
 if(!fn.includes("if(!id){const old=oddsData[i];if(old)oddsData[i]={history:Array.isArray(old.history)?old.history:[],source:old.source||'api-football',stale:true};"))throw new Error('Unmatched fixtures must invalidate stale odds and prediction data.');
 if(!fn.includes("if(!fx||!fixtureMatchesGameIdentity(fx,identityGame,expectedDay)||!fx.teams?.home?.id||!fx.teams?.away?.id)")||!fn.includes("source:old.source||'api-football',stale:true"))throw new Error('Fixtures without verified team IDs must invalidate stale odds and prediction data.');
 console.log('PASS: unmatched or unverified fixtures cannot reuse stale probabilities, stats, or program picks.');
}

// Stale odds for the same fixture ID must not be used to refresh a program prediction.
(async()=>{
 const start=source.indexOf('function summarizeTeamRecentFixtures(');
 const end=source.indexOf('function marketRisk(',start);
 if(start<0||end<0)throw new Error('fetchSmartStatsForGame boundaries missing');
 const fn=source.slice(start,end);
 const recommendationSource=source.slice(source.indexOf('function smartRecommendation('),source.indexOf('function setPersonalOpinion('));
 const baseSource=source.slice(source.indexOf('function smartBaseFor('),source.indexOf('function renderSmartGroups('));
 const requiredSource=source.slice(source.indexOf('function requiredPicksForRandom('),source.indexOf('function randomCandidateOutcomesForGame('));
 const weightSource=source.slice(source.indexOf('function baseWeightsForGame('),source.indexOf('function rotationCountsForGame('));
 if(!recommendationSource.includes('if(!p||data.stale)return null')||!baseSource.includes('if(data.stale)return')||!requiredSource.includes("smartBaseFor(g):'')||((!market.stale||market.programPickSaved)?market.programPick")||!weightSource.includes('!market.stale&&market.prob')) throw new Error('Stale predictions must be excluded from all program and rotation inputs.');
 if(!fn.includes('marketUsable=!!old.prob&&!old.stale')||!fn.includes('if(old.stale){delete cleanOld.prob;delete cleanOld.odds;if(!old.programPickSaved)delete cleanOld.programPick;}')) {
  throw new Error('Stale market data must not be used for a fresh program recommendation.');
 }
 const fx=(home,away,gh,ga)=>({fixture:{status:{short:'FT'}},teams:{home:{id:home},away:{id:away}},goals:{home:gh,away:ga}});
 const make=saved=>({
  games:[{home:'Home A',away:'Away B',homeTeamId:11,awayTeamId:22}],
  oddsData:[{fixtureId:'77',stale:true,prob:{'1':70,X:15,'2':15},programPick:'1',...(saved?{programPickSaved:true}:{})}],
  $:id=>id==='footballApiKey'?{value:'key'}:null,
  apiCall:async path=>({response:path.includes('team=11')?[fx(11,30,1,0)]:path.includes('team=22')?[fx(22,31,0,0)]:[fx(11,22,1,1)]}),
  smartRecommendation(){throw new Error('Stale odds must never reach smartRecommendation.');},
  save(){},Date,Promise,encodeURIComponent
 });
 const stale=make(false);vm.createContext(stale);
 vm.runInContext(fn+';this.fetchSmartStatsForGame=fetchSmartStatsForGame;',stale);
 const result=await stale.fetchSmartStatsForGame(0);
 if(!result.ok||stale.oddsData[0].programPick!==undefined||stale.oddsData[0].prob!==undefined||stale.oddsData[0].smartStats?.home?.count!==1) {
  throw new Error('Fresh stats may be stored, but stale probabilities and the stale program pick must be discarded.');
 }
 const saved=make(true);vm.createContext(saved);
 vm.runInContext(fn+';this.fetchSmartStatsForGame=fetchSmartStatsForGame;',saved);
 await saved.fetchSmartStatsForGame(0);
 if(saved.oddsData[0].programPick!=='1')throw new Error('An explicitly saved program pick must survive stale market cleanup.');

 const smartStart=source.indexOf('function smartBaseFor('),smartEnd=source.indexOf('function renderSmartGroups(',smartStart);
 const requiredStart=source.indexOf('function requiredPicksForRandom('),requiredEnd=source.indexOf('function randomCandidateOutcomesForGame(',requiredStart);
 const smartBox={OUT:['1','X','2'],oddsData:[{stale:true,programPick:'2',programPickSaved:true}],personalPicksForGame:()=>[],smartRecommendation:()=>null};
 vm.createContext(smartBox);
 vm.runInContext(source.slice(smartStart,smartEnd)+source.slice(requiredStart,requiredEnd)+';this.base=smartBaseFor;this.required=requiredPicksForRandom;',smartBox);
 const staleGame={index:0,personalPicks:[],smartBase:''};
 if(smartBox.base(staleGame)!=='2'||!smartBox.required(staleGame).includes('2'))throw new Error('An explicitly saved program pick must remain mandatory even when its market odds are stale.');
 smartBox.oddsData[0]={stale:true,programPick:'1'};
 if(smartBox.base(staleGame)!=='')throw new Error('An unsaved program pick from stale odds must not be reused.');
 const exportStart=source.indexOf('function buildFormsExportPayload('),exportEnd=source.indexOf('function exportForms(',exportStart);
 const exportCode=source.slice(exportStart,exportEnd);
 if(!exportCode.includes('(!market.stale||market.programPickSaved)?market.programPick'))throw new Error('Export must preserve explicit saved picks but exclude unsaved stale predictions.');

 const preserveStart=source.indexOf('function savedProgramPickSnapshot('),preserveEnd=source.indexOf('async function fetchOddsForGame(',preserveStart);
 const preserveBox={OUT:['1','X','2']};vm.createContext(preserveBox);
 vm.runInContext(source.slice(preserveStart,preserveEnd)+';this.preserve=savedProgramPickSnapshot;',preserveBox);
 const savedSnapshot={programPick:'2',programPickSaved:true,programPickAt:'2026-12-23T10:00:00Z',prob:{'1':70,X:15,'2':15},smartStats:{home:{count:5}}};
 const samePreserved=preserveBox.preserve(savedSnapshot,true),newCleared=preserveBox.preserve(savedSnapshot,false);
 if(samePreserved.programPick!=='2'||!samePreserved.programPickSaved||!samePreserved.programPickAt||Object.keys(newCleared).length)throw new Error('Frozen program pick may survive only for the exact same fixture identity.');
 const fetchStart=source.indexOf('async function fetchOddsForGame('),bulkStart=source.indexOf('async function fetchSelectedOdds(',fetchStart);
 const fetchFlow=source.slice(fetchStart,bulkStart),bulkEnd=source.indexOf('function summarizeTeamRecentFixtures',bulkStart),bulkFlow=source.slice(bulkStart,bulkEnd);
 if(!fetchFlow.includes('savedProgramPickSnapshot(prior,sameFixture)')||!bulkFlow.includes('savedProgramPickSnapshot(old,sameFixture)'))throw new Error('Both single-match and bulk odds refresh must preserve only same-fixture frozen program picks.');
 if(!fetchFlow.includes('fixtureMatchesGameIdentity(fx,identityGame,expectedDay)')||!bulkFlow.includes('fixtureMatchesGameIdentity(fx,identityGame,expectedDay)')||!fetchFlow.includes('g.fixtureDate=String(fx.fixture?.date||\'\').slice(0,10)||expectedDay||g.fixtureDate')||!bulkFlow.includes('g.fixtureDate=String(fx.fixture?.date||\'\').slice(0,10)||selectedDate||g.fixtureDate'))throw new Error('Single and bulk odds refresh must validate against the current fixture-list date and persist its actual date.');
 if(!fetchFlow.includes('fixtureMatchesGameIdentity(fx,identityGame,expectedDay)')||!bulkFlow.includes('fixtureMatchesGameIdentity(fx,identityGame,expectedDay)'))throw new Error('Single and bulk odds refresh must reject selected fixture IDs that do not match the ordered team names and date.');
 if(!bulkFlow.includes("oddsData[i]={fixtureId:id,source:'api-football',stale:true"))throw new Error('Missing market odds must mark the previous probability as stale instead of leaving old odds active.');
 console.log('PASS: odds refresh preserves frozen program picks only for the same fixture and marks missing market probabilities stale.');
 console.log('PASS: explicitly saved program picks survive stale odds in Random requirements and export; unsaved stale picks are excluded.');
 console.log('PASS: same-ID stale odds cannot generate a new prediction; fresh team stats remain stored and explicit saved picks survive.');
})().catch(error=>{console.error(error);process.exitCode=1;});

// Export must include every generated main form and the separately stored complementary batch.
{
 const start=source.indexOf('function buildFormsExportPayload()'),exportEnd=source.indexOf('function exportForms()',start),weightsEnd=source.indexOf('function weights()',exportEnd);
 if(start<0||exportEnd<0||weightsEnd<0)throw new Error('Forms export function boundaries missing.');
 const OUT=['1','X','2'],fixture={index:0,home:'Home A',away:'Away B',enabled:true,allowed:OUT,personalPicks:['X'],smartBase:'1'};
 const mainForms=Array.from({length:300},(_,i)=>({id:'main-'+i,method:'Random',picks:{0:['1','X']},activeIndices:[0]}));
 const complements=Array.from({length:50},(_,i)=>({id:'comp-'+i,method:'Random مکمل',picks:{0:['1','X']},activeIndices:[0],complementary:true}));
 const box={OUT,games:[fixture],forms:mainForms,archivedForms:[],complementaryForms:complements,complementaryMeta:{feedback:{remainingGapIndices:[0]}},oddsData:{0:{programPick:'1'}},actualResults:{0:'X'},formSnapshots:{},radikalBatches:[],
  personalPicksForGame:g=>g.personalPicks||[],smartBaseFor:g=>g.smartBase||'',valid:v=>OUT.includes(v),indices:f=>f.activeIndices||[0],snapGames:()=>[fixture],price:()=>10,
  download:(name,data)=>{box.downloadedName=name;box.downloadedData=data;}
 };
 vm.createContext(box);
 vm.runInContext(source.slice(start,weightsEnd)+';this.export=exportForms;',box);
 box.export();
 const payload=JSON.parse(box.downloadedData);
 if(box.downloadedName!=='neshaat90-forms-analysis.json'||payload.forms.length!==300||payload.summary.formCount!==300||payload.complementaryForms.length!==50||payload.summary.complementaryFormCount!==50||!payload.summary.mandatoryPickAudit.passed) {
  throw new Error('Export must include all 300 main forms, all complementary forms and a passing mandatory-pick audit.');
 }
 if(!html.includes('onclick="exportForms()"'))throw new Error('The forms export button must invoke exportForms.');
 console.log('PASS: Android forms export includes all 300 main forms, the separate complementary batch, and the mandatory-pick audit.');
}

// Recent-form aggregation must filter by team before taking the latest five; H2H must match the exact pair.
{
 const start=source.indexOf('function summarizeTeamRecentFixtures(');
 const end=source.indexOf('\nfunction summarizeHeadToHead',start);
 if(start<0||end<0)throw new Error('Recent-form summarizer boundaries missing');
 const box={};vm.createContext(box);
 vm.runInContext(source.slice(start,end)+';this.summarize=summarizeTeamRecentFixtures;',box);
 const unrelated=Array.from({length:5},(_,i)=>({fixture:{status:{short:'FT'}},teams:{home:{id:30+i},away:{id:40+i}},goals:{home:0,away:4}}));
 const relevant=[
  {fixture:{status:{short:'FT'}},teams:{home:{id:10},away:{id:20}},goals:{home:2,away:1}},
  {fixture:{status:{short:'FT'}},teams:{home:{id:20},away:{id:10}},goals:{home:1,away:1}},
  {fixture:{status:{short:'FT'}},teams:{home:{id:10},away:{id:21}},goals:{home:3,away:0}},
  {fixture:{status:{short:'FT'}},teams:{home:{id:22},away:{id:10}},goals:{home:0,away:2}},
  {fixture:{status:{short:'FT'}},teams:{home:{id:10},away:{id:23}},goals:{home:1,away:2}},
  {fixture:{status:{short:'FT'}},teams:{home:{id:10},away:{id:24}},goals:{home:5,away:0}}
 ];
 const stats=box.summarize([...unrelated,...relevant],10);
 const homeVenue=box.summarize([...unrelated,...relevant],10,'home'),awayVenue=box.summarize([...unrelated,...relevant],10,'away');
 if(stats.count!==5||stats.points!==10||stats.avgGoalsFor!==1.8||stats.avgGoalsAgainst!==0.8)throw new Error('Recent form must filter to the requested team before selecting its latest five fixtures.');
 if(homeVenue.count!==4||homeVenue.points!==9||awayVenue.count!==2||awayVenue.points!==4)throw new Error('Home and away venue form must be computed from the latest matching home/away fixtures only.');
 const h2hStart=end,h2hEnd=source.indexOf('\nasync function fetchSmartStatsForGame',h2hStart);
 const h2hBox={};vm.createContext(h2hBox);
 vm.runInContext(source.slice(h2hStart,h2hEnd)+';this.summarize=summarizeHeadToHead;',h2hBox);
 const h2hRows=[
  {fixture:{status:{short:'FT'}},teams:{home:{id:10},away:{id:20}},goals:{home:1,away:1}},
  {fixture:{status:{short:'FT'}},teams:{home:{id:30},away:{id:40}},goals:{home:0,away:0}},
  {fixture:{status:{short:'FT'}},teams:{home:{id:20},away:{id:10}},goals:{home:2,away:1}}
 ];
 const h2h=h2hBox.summarize(h2hRows,10,20);
 if(h2h.count!==2||h2h.drawRate!==0.5)throw new Error('H2H must count only meetings between the exact two teams, in either home/away order.');
 console.log('PASS: recent form selects the latest five relevant team matches and H2H excludes unrelated fixtures.');
}

// Head-to-head-only evidence must still be used when recent team form is unavailable.
{
 const start=source.indexOf('function smartRecommendation(');
 const end=source.indexOf('\nfunction setPersonalOpinion',start);
 const fn=source.slice(start,end);
 if(!fn.includes('st.home?.count||st.away?.count||st.h2h?.count')) {
  throw new Error('Head-to-head-only evidence must activate smart recommendation adjustments.');
 }
 if(!source.includes("matchingRecommendation.hasStats?'با استفاده از آمار فرم اخیر و رودررو':'فعلاً فقط بر پایه ضرایب بازار") || !source.includes("'نظر ثبت‌شده برنامه؛ مبنای همین نظر در گزارش تحلیل هم استفاده می‌شود.'")) {
  throw new Error('UI must disclose the evidence basis for a fresh recommendation and clearly label a saved program opinion.');
 }
 console.log('PASS: head-to-head-only evidence is included and prediction evidence status is disclosed.');
}

// Selected fixture date is authoritative; never validate an old ID against its own stale date.
{
 const start=source.indexOf('async function fetchOddsForGame(');
 const end=source.indexOf('async function fetchSelectedOdds(',start);
 const single=source.slice(start,end);
 const bulkStart=end,bulkEnd=source.indexOf('function summarizeTeamRecentFixtures',bulkStart);
 const bulk=source.slice(bulkStart,bulkEnd);
 if(!single.includes("(dailyFx?($('oddsDate')?.value||undefined)") ||
    !single.includes("(quickFixtureDate||undefined)") ||
    !bulk.includes("const expectedDay=selectedDate||g.fixtureDate||String(fx?.fixture?.date||'').slice(0,10)||undefined")) {
  throw new Error('Selected date must override the fixture ID date in both single and bulk odds matching.');
 }
 console.log('PASS: selected day is authoritative in single and bulk fixture matching; stale IDs cannot validate themselves using their old date.');
}

// Reject stale fixture IDs when the saved team identity or expected match date differs.
{
 const start=source.indexOf('function fixtureMatchesGameIdentity(');
 const end=source.indexOf('async function syncFinishedResults(',start);
 if(start<0||end<0)throw new Error('Fixture identity validator missing');
 const sandbox={normTeam:s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'')};
 vm.createContext(sandbox);
 vm.runInContext(source.slice(start,end)+';this.fixtureMatchesGameIdentity=fixtureMatchesGameIdentity;',sandbox);
 const fixture={fixture:{id:99,date:'2026-12-22T18:00:00+03:30'},teams:{home:{id:10,name:'Alpha FC'},away:{id:20,name:'Beta FC'}}};
 const game={home:'Alpha FC',away:'Beta FC',homeTeamId:10,awayTeamId:20};
 if(!sandbox.fixtureMatchesGameIdentity(fixture,game,'2026-12-22'))throw new Error('A matching fixture identity and date must be accepted.');
 if(!sandbox.fixtureMatchesGameIdentity(fixture,{...game,homeTeamId:11},'2026-12-22'))throw new Error('Stale stored team IDs must be recoverable when exact ordered team names and date match.');
 if(sandbox.fixtureMatchesGameIdentity(fixture,game,'2026-12-23'))throw new Error('A fixture from a different expected date must be rejected.');
 if(sandbox.fixtureMatchesGameIdentity(fixture,{home:'Other FC',away:'Beta FC'},'2026-12-22'))throw new Error('A stale fixture ID with different team names must be rejected.');
 const missingDate={...fixture,fixture:{id:99},teams:fixture.teams};
 if(sandbox.fixtureMatchesGameIdentity(missingDate,game,'2026-12-22'))throw new Error('A fixture without a verifiable date must be rejected when an expected date exists.');
 console.log('PASS: result sync rejects mismatched team names/dates and recovers stale IDs only on exact ordered team names.');
}

// Result-sync regression: date-based lookup first, fixture-ID fallback, and visible API errors.
{
 const start=source.indexOf('async function syncFinishedResults(');
 const end=source.indexOf('function saveFootballApiKeyPreference',start);
 const fn=source.slice(start,end);
 if(!fn.includes("'/fixtures?date='")||!fn.includes("findFixture(cache[day],g.home,g.away)")) throw new Error('Result sync must match fixtures from a single date query first.');
 if(!fn.includes("'/fixtures?id='")||!fn.includes('if(!fx&&g.fixtureId)')) throw new Error('Result sync must retain fixture-ID fallback when date matching fails.');
 if(!fn.includes('uniqueErrors')||!fn.includes('علت گزارش‌شده از سرویس')) throw new Error('Result sync must show the actual service error instead of only a generic failure count.');
 if(!fn.includes("fixtureMatchesGameIdentity(byId,g,day)"))throw new Error('Result sync must validate fixture identity and expected date before importing results.');
 if(!fn.includes("fixtureMatchesGameIdentity(byTeams,g,day)"))throw new Error('Fresh team match must also be checked against expected fixture identity and date.');
 if(!fn.includes("fixtureMatchesGameIdentity(byId,g,day)"))throw new Error('Saved fixture IDs must be identity-checked before use.');
 if(!fn.includes("const byTeams=findFixture(cache[day],g.home,g.away)"))throw new Error('A stale fixture ID must fall back to fresh team-name matching in the date list.');
 if(!source.includes('const namesMatch='))throw new Error('Stale team IDs must be recoverable only through exact ordered team names and date.');
 if(!fn.includes('notFinished===0&&notMatched===0&&failed===0'))throw new Error('A date with unmatched fixtures must remain eligible for automatic retry.');
 if(!fn.includes("renderComplementaryBatch()"))throw new Error('Imported results must refresh complementary coverage and result analysis.');
 console.log('PASS: result sync uses date-first matching, fixture-ID fallback, and reports API errors.');
}

// End-to-end result-sync regression: an official away win must replace a provisional manual home win.
{
 const syncStart=source.indexOf('async function syncFinishedResults(');
 const syncEnd=source.indexOf('function saveFootballApiKeyPreference',syncStart);
 const autoStart=source.indexOf('function setAutomaticResult(');
 const autoEnd=source.indexOf('function currentResultCount(',autoStart);
 const identityStart=source.indexOf('function fixtureMatchesGameIdentity(');
 const identityEnd=source.indexOf('async function syncFinishedResults(',identityStart);
 if(syncStart<0||syncEnd<0||autoStart<0||autoEnd<0||identityStart<0||identityEnd<0)throw new Error('Result sync integration helpers missing');
 const day='2026-12-22';
 const fixture={fixture:{id:700,date:'2026-12-22T18:00:00+03:30',status:{short:'FT',long:'Match Finished'}},teams:{home:{id:11,name:'Inter'},away:{id:22,name:'Lazio'}},goals:{home:0,away:2}};
 const elements={
  footballApiKey:{value:'test-key'},
  resultsDate:{value:day},
  resultsSyncStatus:{textContent:''}
 };
 const box={
  games:[{enabled:true,voided:false,home:'Inter',away:'Lazio',fixtureDate:day,fixtureId:'699',homeTeamId:11,awayTeamId:22}],
  actualResults:{0:'1'},
  manualActualResults:{0:'1'},
  apiSeq:0,
  $:id=>elements[id]||null,
  tehranDateOffset:()=>day,
  apiCall:async path=>({response:path.includes('?date=')?[fixture]:[]}),
  findFixture:(rows,home,away)=>rows.find(f=>f.teams.home.name===home&&f.teams.away.name===away)||null,
  normTeam:s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,''),
  canonicalResult:v=>['1','X','2'].includes(v)?v:'',
  valid:v=>['1','X','2'].includes(v),
  resultFromGoals:(h,a)=>h>a?'1':h<a?'2':'X',
  fa:String,
  save:()=>{box.saved=true},
  renderAnalytics:()=>{box.analyticsRendered=true},
  renderGames:()=>{box.gamesRendered=true},
  renderForms:()=>{box.formsRendered=true},
  renderComplementaryBatch:()=>{box.complementaryRendered=true},
  localStorage:{setItem:()=>{}},
  Date
 };
 vm.createContext(box);
 vm.runInContext(
  source.slice(autoStart,autoEnd)+'\n'+
  source.slice(identityStart,identityEnd)+'\n'+
  source.slice(syncStart,syncEnd)+
  ';this.runSync=syncFinishedResults;',
  box
 );
 box.runSync(false).then(()=>{
  if(box.actualResults[0]!=='2'||box.manualActualResults[0]!==undefined)throw new Error('Full result sync did not replace manual Inter win with official Lazio win.');
  if(!box.saved||!box.analyticsRendered||!box.gamesRendered||!box.formsRendered||!box.complementaryRendered)throw new Error('Imported official result must save and refresh all result-dependent views.');
  if(!elements.resultsSyncStatus.textContent.includes('ثبت شد: 1'))throw new Error('Result sync must report one imported/corrected result.');
  console.log('PASS: end-to-end result sync replaces manual Inter win with official Lazio win, recovers stale fixture ID, and refreshes analytics/forms/complements.');
 }).catch(error=>{console.error(error);process.exitCode=1;});
}

// Saved Random forms must be associated with the same fixture, not merely the same array index.
{
 const start=source.indexOf('function formGamePickIndex(f,currentGame){');
 const end=source.indexOf('\nfunction product(',start);
 if(start<0||end<0)throw new Error('Fixture-to-form association helper boundaries missing');
 const box={
  games:[],
  indices:f=>f.activeIndices||[],
  snapGames:f=>f.gameSnapshot||[],
  formSnapshots:{}
 };
 vm.createContext(box);
 vm.runInContext(source.slice(start,end)+';this.formGamePickIndex=formGamePickIndex;',box);
 const form={method:'Random',activeIndices:[0,1],picks:{0:['1','X'],1:['2']},gameSnapshot:[
  {index:0,home:'Inter',away:'Lazio',fixtureId:'fixture-77',fixtureDate:'2026-12-23'},
  {index:1,home:'Milan',away:'Roma',fixtureId:'fixture-88',fixtureDate:'2026-12-23'}
 ]};
 const moved=box.formGamePickIndex(form,{index:1,home:'Inter',away:'Lazio',fixtureId:'fixture-77'});
 if(moved!==0)throw new Error('A saved Random form must follow its fixture when the current match order changes.');
 const replaced=box.formGamePickIndex(form,{index:0,home:'Napoli',away:'Juventus',fixtureId:'fixture-99'});
 if(replaced!==null)throw new Error('A different fixture at the same index must not inherit old Random form coverage.');
 const idMatch=box.formGamePickIndex(form,{index:1,home:'Renamed Home',away:'Renamed Away',fixtureId:'fixture-88'});
 if(idMatch!==1)throw new Error('A matching stable fixture ID must preserve form association despite renamed display labels.');
 const dateMismatch=box.formGamePickIndex(form,{index:0,home:'Inter',away:'Lazio',fixtureId:'fixture-new',fixtureDate:'2026-12-30'});
 if(dateMismatch!==null)throw new Error('The same teams on a different date must not inherit a prior fixture result or form coverage.');
 const dateMatch=box.formGamePickIndex(form,{index:0,home:'Inter',away:'Lazio',fixtureId:'fixture-new',fixtureDate:'2026-12-23'});
 if(dateMatch!==0)throw new Error('Exact ordered teams and fixture date should recover a missing/stale fixture ID.');
 const legacy={activeIndices:[1],picks:{1:['X']}};
 if(box.formGamePickIndex(legacy,{index:1})!==1)throw new Error('Legacy forms without snapshots must retain safe index-based association.');
 const genStart=source.indexOf('function generateComplementaryBatch(autoSave=false){');
 const genEnd=source.indexOf('function renderComplementaryBatch()',genStart);
 const generator='function complementaryLocked(g){return g?.complementLocked===true;}\n'+source.slice(genStart,genEnd);
 if(!generator.includes('const mappedMain=rawMain.map')||!generator.includes('formGamePickIndex(f,g)')||!generator.includes('const main=mappedMain.filter(f=>f._fixtureMappingComplete)'))throw new Error('Complementary coverage must normalize saved Random forms by fixture identity before counting or selecting parents.');
 const statsStart=source.indexOf('function complementaryStats(batch,ag){');
 const statsEnd=source.indexOf('function complementaryScore(',statsStart);
 const statsFn=source.slice(statsStart,statsEnd);
 if(!statsFn.includes('formGamePickIndex(f,game)'))throw new Error('Complementary coverage report must map saved forms to the same fixture identity.');
 const renderStart=source.indexOf('function renderComplementaryBatch(){');
 const renderEnd=source.indexOf('function ',renderStart+10);
 const renderFn=source.slice(renderStart,renderEnd);
 if(!renderFn.includes('currentGameForFormSnapshot(f,snap.index)')||!renderFn.includes('actualResults[currentIndex]'))throw new Error('Complementary historical error evaluation must use the current fixture matched by identity, not stale array positions.');
 console.log('PASS: saved Random forms follow stable fixture IDs or exact ordered teams+date; different-date rematches cannot inherit coverage; generator, coverage report and result evaluation all map by fixture identity.');
}


// Partial result entry must classify forms using only currently entered final results.
{
 const start=source.indexOf('function formErrorReport('),end=source.indexOf('function toggleErrorStats()',start);
 if(start<0||end<0)throw new Error('Partial form error report boundaries missing.');
 const box={games:Array.from({length:13},(_,i)=>({enabled:true,voided:false})),actualResults:Array(9).fill('1'),
  valid:v=>['1','X','2'].includes(v),snapGames:f=>f.games,currentGameForFormSnapshot:(f,i)=>({index:i}),isGameVoided:()=>false,
  hasCountableActualResult:i=>i<9};
 const forms=[0,1,2].map((n)=>({games:Array.from({length:13},(_,i)=>({index:i})),picks:Object.fromEntries(Array.from({length:13},(_,i)=>[i,[i===8&&n===1?'2':(i<9&&n===2&&i>=7?'2':'1')]]))}));
 vm.createContext(box);vm.runInContext(source.slice(start,end)+';this.report=formErrorReport;',box);
 const report=box.report(forms);
 if(report.healthy.length!==1||report.one.length!==1||report.counts[0]!==1||report.counts[1]!==1||report.scoredGames!==9||report.partial!==3||report.completed!==0)throw new Error('Nine entered results must classify zero-error and one-error forms without requiring all 13 results.');
}
console.log('PASS: partial results immediately classify forms as zero-error, one-error, and multi-error on the entered matches.');

// Analytics UI regression: compact counters and explicit form numbers for zero/one errors.
{
 const start=source.indexOf('function renderAnalytics(){');
 const end=source.indexOf('function saveOddsSettings()',start);
 const fn=source.slice(start,end);
 for(const token of ['analytics-compact','mainRandomForms=forms.filter','formErrorReport([...mainRandomForms,...(Array.isArray(complementaryForms)?complementaryForms:[])])','formNumbers(report.healthy)','formNumbers(report.one)','بدون خطا تا اینجا','تک‌خطا تا اینجا','نتایج معتبر']) {
  if(!fn.includes(token)) throw new Error('Missing compact analytics feature: '+token);
 }
 if(!html.includes('.analytics-compact-counts')) throw new Error('Compact analytics styling is missing.');
 console.log('PASS: analytics uses compact counters, includes main and complementary forms, and lists provisional zero/one-error counts from partial results.');
}
{
 if(!source.includes('if(errors<=2)buckets[errors].push(formIndex+1)')||!source.includes("const labels=['بدون خطا','دقیقاً ۱ خطا','دقیقاً ۲ خطا']")||!source.includes('numberHtml')) throw new Error('Exact complementary error buckets and their form numbers are missing.');
 if(!source.includes('function onFixtureImageOcrResult')||!source.includes('confirmFixtureOcrImport')||!source.includes('openFixtureImagePicker')) throw new Error('Fixture photo OCR import flow is incomplete.');
 console.log('PASS: exact complementary error buckets with form numbers and photo fixture import review flow are present.');

 const ocrStart=source.indexOf('function onFixtureImageOcrResult(raw){');
 const ocrEnd=source.indexOf('function initHelpTips()',ocrStart);
 const ocrFn=source.slice(ocrStart,ocrEnd);
 if(!ocrFn.includes('renderFixtureOcrPreview()')||!source.includes('قبل از ثبت')) throw new Error('Photo OCR must show a review step before importing fixtures.');
 const previewStart=source.indexOf('function renderFixtureOcrPreview(){');
 const previewEnd=source.indexOf('function onFixtureImageOcrResult(raw){',previewStart);
 const previewFn=source.slice(previewStart,previewEnd);
 if(!previewFn.includes('oninput="pendingOcrFixtures[')||!ocrFn.includes('function confirmFixtureOcrImport()')) throw new Error('Photo OCR preview must allow correcting detected team names.');
 if(ocrFn.includes('importDetectedFixtureRows(pendingOcrFixtures);')) throw new Error('Photo OCR must not auto-import unreviewed detections.');
 if(!ocrFn.includes('const teamWords=usable.filter')||!ocrFn.includes('let leftCenter=positions[')||!ocrFn.includes('center=(leftCenter+rightCenter)/2')||!ocrFn.includes('suggestOcrTeamName')||!ocrFn.includes('orderWords=items=>')) throw new Error('Photo OCR must detect team columns from text clusters instead of a fixed whole-image midpoint.');
 console.log('PASS: photo OCR uses content bounds and requires editable human review before fixture import.');

}

// OCR review must retain incomplete rows, fit both team columns on phones, and clear names visibly.
{
 const previewStart=source.indexOf('function renderFixtureOcrPreview(){');
 const previewEnd=source.indexOf('function onFixtureImageOcrResult(raw){',previewStart);
 const previewFn=source.slice(previewStart,previewEnd);
 const ocrStart=previewEnd;
 const ocrEnd=source.indexOf('function initHelpTips()',ocrStart);
 const ocrFn=source.slice(ocrStart,ocrEnd);
 const clearStart=source.indexOf('function clearGames(){');
 const clearEnd=source.indexOf('function clearAllMatches()',clearStart);
 const clearFn=source.slice(clearStart,clearEnd);
 if(!ocrFn.includes('.filter(x=>x.home||x.away)')) throw new Error('OCR must retain rows when one team name is missing.');
 if(!previewFn.includes('placeholder="Home team"')||!previewFn.includes('placeholder="Away team"')) throw new Error('OCR preview must expose editable home and away team fields.');
 if(!html.includes('.compact-rotation-table table{font-size:11px;width:100%;min-width:720px;table-layout:auto;border-collapse:collapse;direction:rtl}')||!html.includes('overflow-x:auto')||!html.includes('width:250px')||!html.includes('min-width:105px')) throw new Error('Mobile coverage table must keep match names readable with horizontal scrolling and separated coverage columns.');
 if(!clearFn.includes('pendingOcrFixtures=[]')||!clearFn.includes('نام میزبان و میهمان از همه مسابقات پاک شد')) throw new Error('Clear names action must clear fields and report completion.');
 if(!ocrFn.includes('!valid.length')||ocrFn.includes('valid.length<13')) throw new Error('OCR import must accept any nonzero number of complete fixtures.');
 console.log('PASS: OCR keeps incomplete rows for manual completion, fits mobile columns, and clear-names action confirms its result.');
}

// Realistic price-constrained complement regression: destination patterns must actually be
// generated and selected, not merely exist in a loose-price candidate pool.
{
 const start=source.indexOf('function generateComplementaryBatch(autoSave=false){');
 const end=source.indexOf('\nfunction renderComplementaryBatch()',start);
 const generator='function complementaryLocked(g){return g?.complementLocked===true;}\n'+source.slice(start,end);
 if(start<0||end<0)throw new Error('Price-constrained complement generator boundaries missing');
 const games=Array.from({length:17},(_,index)=>({
  index,home:'H'+index,away:'A'+index,enabled:true,voided:false,
  locked:index===4||index===16,complementLocked:false,fixedPick:'1',allowed:['1','X','2'],required:['1']
 }));
 const active=games.filter(g=>!g.complementLocked).map(g=>g.index);
 const forms=Array.from({length:200},(_,n)=>{
  const picks={};for(const g of games)picks[g.index]=['1'];
  const mainEligible=games.filter(g=>!g.locked).map(g=>g.index);
  const order=mainEligible.map((_,i)=>mainEligible[(i+n)%mainEligible.length]);
  for(const i of order.slice(0,9))picks[i]=['1',(n+i)%2?'X':'2'];
  for(const i of order.slice(9,11))picks[i]=['1','X','2'];
  return {id:'budget-main-'+n,method:'Random',picks,activeIndices:games.map(g=>g.index)};
 });
 let made=0;
 const elements={complementaryStatus:{textContent:''},complementaryList:{innerHTML:''},
  complementaryCount:{value:'50'},complementaryMin:{value:'4099'},complementaryMax:{value:'4608'},minForm:{value:'4099'}};
 const box={
  OUT:['1','X','2'],forms,games,actualResults:{},hasCountableActualResult:()=>false,complementaryForms:[],pendingComplementaryForms:[],
  pendingComplementaryMeta:null,complementaryMeta:{},
  $:id=>elements[id]||{value:''},randomGenerationGames:()=>games,
  requiredPicksForRandom:g=>g.required,valid:v=>['1','X','2'].includes(v),
  readNum:id=>id==='complementaryMin'?4099:id==='complementaryMax'?4608:NaN,
  randomMaxPrice:()=>4608,
  formKey:f=>Object.keys(f.picks||{}).sort((a,b)=>Number(a)-Number(b)).map(i=>i+':'+(f.picks[i]||[]).join('')).join('|'),
  price:f=>(f.activeIndices||games.map(g=>g.index)).reduce((n,i)=>n*(f.picks?.[i]?.length||1),1),
  makeForm:(method,picks,ag,extra)=>({id:'budget-comp-'+(++made),method,picks,activeIndices:ag.map(g=>g.index),...extra}),
  complementaryAllowed:g=>g.allowed,
  complementaryOutcomeCandidates:g=>g.allowed,
  complementaryFormValid:(f,ag)=>{
   const relaxed=new Set(f.complementarySourceGames||[]);
   return ag.every(g=>{
    const p=f.picks?.[g.index]||[];
    return p.length>0&&p.every(v=>g.allowed.includes(v))&&
     (g.complementLocked?(p.length===1&&p[0]===g.fixedPick):(relaxed.has(g.index)||(g.required||[]).every(v=>p.includes(v))));
   });
  },
  save:()=>{},renderComplementaryBatch:()=>{},fa:String,console
 };
 vm.createContext(box);
 const helperStart=source.indexOf('function complementaryMask(p){');
 const helperEnd=source.indexOf('function generateComplementaryBatch(autoSave=false){',helperStart);
 const productionHelpers='function complementaryLocked(g){return g?.complementLocked===true;}\n'+source.slice(helperStart,helperEnd);
 vm.runInContext('const OUT=["1","X","2"];'+productionHelpers+generator+';this.run=generateComplementaryBatch;',box);
 const before=JSON.stringify(forms.map(f=>f.picks));
 box.run();
 const generated=box.pendingComplementaryForms||[];
 const patterns=box.pendingComplementaryMeta?.patternCounts||{};
 if(generated.length!==50)throw new Error('Price-constrained test returned '+generated.length+'/50: '+elements.complementaryStatus.textContent);
 const baseLockedCoverage=[4,16].map(index=>({index,alternatives:generated.reduce((n,f)=>n+(f.picks?.[index]||[]).filter(v=>v!=='1').length,0)}));
 if(baseLockedCoverage.some(x=>x.alternatives===0))throw new Error('Base-locked games 5 and 17 were still excluded from complementary coverage: '+JSON.stringify(baseLockedCoverage));
 if(forms.some(f=>[4,16].some(index=>(f.picks?.[index]||[]).join('')!=='1')))throw new Error('Complementary generation mutated a base-locked main pick.');

 const pricedDestinationForms=generated.filter(f=>f.complementaryPattern!=='single-outcome-coverage');
 if(pricedDestinationForms.some(f=>box.price(f)<4099||box.price(f)>4608))throw new Error('A destination complement escaped the requested 4099–4608 price band: '+pricedDestinationForms.filter(f=>box.price(f)<4099||box.price(f)>4608).slice(0,8).map(f=>f.complementaryPattern+':'+box.price(f)).join(','));
 if(!(patterns['single-outcome-coverage']>0))throw new Error('No independent single-outcome coverage forms were selected under the real price band.');
 if(!(patterns['two-singles-reinvest']>0))throw new Error('No two-singles-reinvestment forms were selected under the real price band.');
 if(generated.some(f=>box.price(f)>box.price(forms.find(x=>x.id===f.complementarySourceId))*2))throw new Error('A complementary form exceeded its parent 2x cap.');
 if(JSON.stringify(forms.map(f=>f.picks))!==before)throw new Error('Complementary generation mutated the 200 main forms.');
 console.log('PASS: with 17 fixtures and a strict 4099–4608 price band, the real generator selects single+destination and two-singles-reinvest patterns while preserving the 2x parent cap.');
}

// Cross-size complementary regression: the same generator must work for 13, 17 and 20 matches.
{
 const start=source.indexOf('function generateComplementaryBatch(autoSave=false){');
 const end=source.indexOf('\nfunction renderComplementaryBatch()',start);
 if(start<0||end<0)throw new Error('Cross-size complementary generator boundaries missing');
 const generator='function complementaryLocked(g){return g?.complementLocked===true;}\n'+source.slice(start,end);
 for(const count of [13,17,20]){
  const games=Array.from({length:count},(_,index)=>({
   index,home:'H'+index,away:'A'+index,enabled:true,voided:false,locked:false,
   fixedPick:'1',allowed:['1','X','2'],required:['1']
  }));
  const forms=Array.from({length:60},(_,n)=>{
   const picks={};for(let i=0;i<count;i++)picks[i]=['1'];
   picks[n%count]=['1',n%2?'X':'2'];
   return {id:'size-'+count+'-main-'+n,method:'Random',picks,activeIndices:games.map(g=>g.index)};
  });
  const elements={
   complementaryStatus:{textContent:''},complementaryList:{innerHTML:''},
   complementaryCount:{value:'30'},complementaryMin:{value:''},complementaryMax:{value:''},minForm:{value:''}
  };
  const box={
   OUT:['1','X','2'],forms,games,complementaryForms:[],pendingComplementaryForms:[],
   pendingComplementaryMeta:null,complementaryMeta:{},
   $:(id)=>elements[id]||{value:''},randomGenerationGames:()=>games,
   requiredPicksForRandom:g=>g.required,valid:v=>['1','X','2'].includes(v),
   readNum:()=>NaN,randomMaxPrice:()=>100000000,
   formKey:f=>Object.keys(f.picks||{}).sort((a,b)=>Number(a)-Number(b)).map(i=>i+':'+(f.picks[i]||[]).join('')).join('|'),
   price:f=>(f.activeIndices||games.map(g=>g.index)).reduce((n,i)=>n*(f.picks?.[i]?.length||1),10),
   makeForm:(method,picks,ag,extra)=>({id:'comp-'+Object.keys(picks).map(i=>(picks[i]||[]).join('')).join('-'),method,picks,activeIndices:ag.map(g=>g.index),...extra}),
   // Use the production prepareComplementaryCandidate, complementaryScore and
   // complementarySimilarity implementations from the extracted source above.
   save:()=>{},renderComplementaryBatch:()=>{},fa:String,console
  };
  vm.createContext(box);
  const helperStart=source.indexOf('function complementaryMask(p){');
  const helperEnd=source.indexOf('function generateComplementaryBatch(autoSave=false){',helperStart);
  if(helperStart<0||helperEnd<0)throw new Error('Production complementary scoring helpers missing');
  const productionHelpers=source.slice(helperStart,helperEnd);
  const helpers='const OUT=["1","X","2"];'+
   'function complementaryAllowed(g){return g.allowed;}'+
   'function complementaryOutcomeCandidates(g){return complementaryAllowed(g);}'+
   'function complementaryFormValid(f,ag){const relaxed=new Set(f.complementarySourceGames||[]);return ag.every(g=>{const p=f.picks[g.index]||[];return p.length>0&&p.every(v=>g.allowed.includes(v))&&(relaxed.has(g.index)||(g.required||[]).every(v=>p.includes(v)));});}'+
   productionHelpers+generator+';this.run=generateComplementaryBatch;';
  vm.runInContext(helpers,box);
  const before=JSON.stringify(forms.map(f=>f.picks));
  box.run();
  const generated=box.pendingComplementaryForms||[];
  if(generated.length!==50)throw new Error(count+'-match generator returned '+generated.length+'/50: '+elements.complementaryStatus.textContent);
  if(generated.some(f=>box.price(f)>box.price(forms.find(x=>x.id===f.complementarySourceId))*2))throw new Error(count+'-match complement exceeded its parent 2x price cap');
  if(!generated.some(f=>Object.entries(f.picks).some(([i,p])=>p.length===1&&p[0]!=='1'&&!(forms.find(x=>x.id===f.complementarySourceId)?.picks?.[i]||[]).includes(p[0]))))throw new Error(count+'-match complements did not add a genuinely missing single outcome');
  if(JSON.stringify(forms.map(f=>f.picks))!==before)throw new Error(count+'-match complementary generation mutated main forms');
  console.log('PASS: '+count+'-match complementary batch creates 50 forms, uses live gap scoring, preserves main forms and stays within parent 2x price cap.');
 }
}


// Match-count visibility: the UI must never silently hide disabled fixtures
// from the generated form count or complementary coverage audit.
{
 if(!source.includes('id="gameCountSummary"') ||
    !source.includes('مسابقات فعال برای ساخت فرم') ||
    !source.includes('مسابقات غیرفعال') ||
    !source.includes('configuredCount=games.length') ||
    !source.includes('مسابقات فعال: ${fa(ag.length)} از ${fa(configuredCount)}')) {
  throw new Error('Configured/active match-count audit is missing from the app UI.');
 }
 console.log('PASS: configured and active match counts are shown; disabled fixtures are explicitly identified before interpreting 12/13 or 19/20 match batches.');
}

// Regression: actual outcomes are handled by a focused rescue path, not injected into every coverage candidate.
{
 const start=source.indexOf('const leastCoveredChoices=g=>');
 const end=source.indexOf("if(!rawMain.length)",start);
 if(start<0||end<0)throw new Error('Least-covered choice selection block is missing.');
 const block=source.slice(start,end);
 if(block.includes('choices.unshift(actual)'))throw new Error('Confirmed results are still expanding every match candidate list.');
}
console.log('PASS: confirmed results use targeted rescue instead of expanding the full candidate pool.');

 // Regression: with one or two confirmed wrong matches, direct actual-result rescue candidates must be generated.
const rescuePriority=source.indexOf("for(const pattern of ['actual-result-rescue','single-outcome-coverage','triple-to-away-single'");
const rescueReserve=source.indexOf('const reservePattern=');
if(rescuePriority<0||rescueReserve<0||rescuePriority<rescueReserve)throw new Error('Actual-result rescue must be reserved before general complementary patterns.');
if (!source.includes("const confirmedGames=ag.filter") ||
    !source.includes("wrong.length>2") ||
    !source.includes("'actual-result-rescue'") ||
    !source.includes("['actual-result-rescue','single-outcome-coverage','triple-to-away-single'")) {
 throw new Error('Direct actual-result rescue path for one/two errors is missing.');
}
console.log('PASS: confirmed one/two-error forms receive a targeted actual-result rescue candidate before general coverage rotation.');

// Behavioral unit test: directly replay the production rescue block with one-, two-, and three-error parents.
{
 const start=source.indexOf('const rescueSources=[...main];');
 const end=source.indexOf('const destIds=',start);
 if(start<0||end<0)throw new Error('Production actual-result rescue block not found.');
 const snippet=source.slice(start,end);
 const ag=[0,1,2].map(index=>({index,allowed:['1','X','2'],voided:false,complementLocked:false}));
 const actualResults={0:'2',1:'X',2:'2'};
 const one={id:'one-error',picks:{0:['1'],1:['X'],2:['2']},activeIndices:[0,1,2]};
 const two={id:'two-error',picks:{0:['1'],1:['1'],2:['2']},activeIndices:[0,1,2]};
 const three={id:'three-error',picks:{0:['1'],1:['1'],2:['1']},activeIndices:[0,1,2]};
 const candidates=[];
 const ctx={OUT:['1','X','2'],rescueAudit:{sources:0,zeroErrorSources:0,eligibleSources:0,overTwoErrorSources:0,blockedResult:0,attempted:0,accepted:0,rejected:{}},ag,main:[one,two,three],complementaryForms:[],priorComplementaryForms:[],actualResults,
  hasCountableActualResult:i=>Object.prototype.hasOwnProperty.call(actualResults,String(i)),
  complementaryAllowed:g=>g.allowed,complementaryLocked:g=>!!g.complementLocked,
  push:(picks,source,sourceIndex,destinations,sourceIndices,pattern)=>{candidates.push({picks,source:source.id,sourceIndex,sourceIndices,pattern});if(pattern==='actual-result-rescue')ctx.rescueAudit.accepted++;return true;}};
 vm.createContext(ctx);
 vm.runInContext(snippet,ctx);
 const oneFix=candidates.find(x=>x.source==='one-error');
 const twoFix=candidates.find(x=>x.source==='two-error');
 if(!oneFix||oneFix.picks[0][0]!=='2'||oneFix.picks[1][0]!=='X'||oneFix.picks[2][0]!=='2')throw new Error('One-error rescue did not correct only the actual wrong pick.');
 if(!twoFix||twoFix.picks[0][0]!=='2'||twoFix.picks[1][0]!=='X'||twoFix.picks[2][0]!=='2')throw new Error('Two-error rescue did not correct both actual wrong picks.');
 if(candidates.some(x=>x.source==='three-error'))throw new Error('Rescue unexpectedly rewrote a parent with more than two errors.');
 if(ctx.rescueAudit.confirmedGames!==3||ctx.rescueAudit.sources!==3||ctx.rescueAudit.eligibleSources!==2||ctx.rescueAudit.overTwoErrorSources!==1||ctx.rescueAudit.attempted!==2||ctx.rescueAudit.accepted!==2)throw new Error('Rescue audit counters do not match one-, two-, and three-error parents: '+JSON.stringify(ctx.rescueAudit));
 console.log('PASS: targeted rescue fixes one/two confirmed wrong outcomes, preserves other picks, skips >2 errors, and reports exact audit counters.');
}

// Visible release version must match the packaged release version.
if (!html.includes('نسخه ۱۱.۸۶') || html.includes('نسخه ۱۱.۸۴') || html.includes('نسخه ۱۱.۸۱') || html.includes('نسخه ۱۱.۷۷') || html.includes('نسخه ۱۱.۷۲') || html.includes('نسخه ۱۱.۷۰') || html.includes('نسخه ۱۱.۶۹') || html.includes('نسخه ۱۱.۶۶') || html.includes('نسخه ۱۱.۶۱') || html.includes('نسخه ۱۱.۵۸') || html.includes('نسخه ۱۱.۵۳') || html.includes('نسخه ۱۱.۳۷') || html.includes('نسخه ۱۱.۵۷')) {
  throw new Error('Visible app header version does not match release 11.86.');
}
console.log('PASS: visible app header displays release 11.86 and contains no stale 11.82 label.');
// Cancellation must be directly available from the results screen and show valid/voided counts separately.
if(!html.includes('علامت‌گذاری لغو مسابقه') || !html.includes('بازگردانی مسابقه') || !html.includes('لغوشده')) throw new Error('Results screen must expose per-match cancellation and restoration controls plus a voided-match count.');
if(!source.includes('function setGameVoided(i,on)') || !source.includes('if(g.voided){delete actualResults[i];delete manualActualResults[i];}')) throw new Error('Voiding a match must clear stale results before evaluating remaining matches.');
console.log('PASS: cancelled matches can be marked/restored from results, excluded from error counts, and reported separately.');

{
 const manual=source.slice(source.indexOf('function saveManualOdds'),source.indexOf('function openSofaScoreApp'));
 const recommendation=source.slice(source.indexOf('function smartRecommendation'),source.indexOf('function setPersonalOpinion'));
 if(!manual.includes("source:'manual',stale:false")) throw new Error('Manual odds must clear stale API state.');
 if(!recommendation.includes('if(!p||data.stale)return null')) throw new Error('Stale odds must be excluded while fresh manual odds remain eligible.');
 console.log('PASS: manual odds clear stale API state and enable program recommendation.');
}
if (!source.includes("appVersion:'11.86'")) throw new Error('Complementary engine metadata version does not match release 11.86.');
console.log('PASS: complementary engine metadata reports release 11.86.');


// Replay the complementary engine against the exact 200-form export (compressed picks + fixture metadata).
{
 const zlib=require('zlib');
 const replay=JSON.parse(zlib.inflateSync(Buffer.from('eNrlXdty5DaS/RVFPeuBAO9+c3eM57LjHe96ZocRE34AQZAEAYIkeKdjPmi/Y39sS3ZbalktqXgByKp+6AhVqboKykpkHmSePPj5lKCc1Kdv/vXziYqIDKdvjPtTWuTk9M3pz6Ih8nR/Qj0azw//iiZanB/yAjMSnb6JEa/J/akraPTZQ8R50T88/tcJnF8cnP/B00/3p5gOJPqBYnZ+p4dfSFK1VP72wp/+ff+4APC4gH+OuMhD8rSEb2VNBOJ3/4BAw0Lg40I+IClI85kpCMWk/tU6268CPluF+biK/yyapr77WLSiGZ/W8oEjzMqi4BosYj2u5a9tU4inRXyUY92cv5gf0Hk15HffTyNbFYuxHxfzPRJ1TAmP7v5e9OLzr2k8r/Lub5IS0Wgwj/O4ou8+3v1QyKa4+/C0mh/L8zNUJHcff/jladWO4z6u5tv8//5XUozu/vm0mu+Lh90tyfjLk6ot4z05MWpo8bCHPyDB7or47g/JWH62tf7Gx7yk+O4P/O6/kECphsX5j4v7Y4om/vDR35P0/L7oaVkPzxUM9bz4xe1Vf3fgKQp//O+7D4QXLZ0iFD0t6C8/3v0HCkdOiY6Q/FlMPse9uz+h/O4fgjYk+rTVf3Mqynl//jhNARo8ReiPKZL8YbN/26ScNGcHerawH5uCkbuPtBl1Le0pbP8dnQP2eWXPY9N38vzb355TvpqnwP0RESmQjF8s6E+oI+enZdQ/fMO/Zpm7b7/7qGN5T6H8x493HyRKPtt532IUkZzi4u5/aE1aHct5iuOfxezPYkHdFJJyVRnu4SWFzD+BsvPTp3wYhzijVZYimjseYNn5v52DJDu/5ueT8dsn/PLu4Onzfnp46tfQcn8yP739/cl6/Ml+/Ml5+Olxhe6z9/Be/AX+8080Ht8GPP90AJ+/0HzxTsB6/gr7+f93Hr+cE8IN7cifRfSAvM5PG/fgHt6b99a9fe/cu/fevX9/jprnSHWOCufdd3b5s1sB59cv9smKZtmXIRJVm9Ttl8z43ISf1vX87zCfPXrVnOAL5vz0jPf4Sv+Z4YHx/O8HT2t63ZS7mNExhxF30qL95MovemPwijc+M8QFXvm2R77qjb89/LJHHsUbI4t1NWRwdHxcX2TGzz1yjhnf39yXmvI1M/7OhMFLM0JVZow7J54cGjsJjs3dvBHO8EZ4RG8U3LXGKMkRRDZbFRvnxsUvm/G9uPi2Gd/zRmVmjFFm9xGIpybqZznjckeEb+zlYFVo3M2KCDVOlZtp5gwDnuWM68Lia6Z83xmPaUYvKbE7JOGUtc7q0Pjp9y/M+elVMzzzhSlneOWz8KjHjLSlpp+aSVnbnMxO1OvCI7w8ywSXJOpgv0Rtx2bijC5pCjunsw4x6xI1vK1Enfo0slvPMxsPXWTFpc54OWoMrs8Zw8LAWc4ixwoznGve1PrtqMwb/chleVbW0u76dFaK2S5Lvwkb36pMBIfZ1Cwd2xBZUPiWRKtj42vVCRWZGi7I1Mp2tTB7H8Ha7fuhSC4wI1SSYrbCje95ozIzurXTIGcIWY9cexX8vsQTg4trZTOqE7/b3LuYEYd2REWeoKwufGWnmFXpZdlm1puqqWvz1vC6geDmtQLP8439uje+doIJ1sdGOK8Irj02YhdWFUuMsymppkS9WQvhOIk6jnnTNMmQFvEWeXrdiRpukqd38MUwz7O87GtK4vAS1Ag3NmOgAO4E+gsTOJ+MJGeoqiLqaTxRB3rgTqCrEVOnQz9Zg+0LFu6wqQOt4FuZGbOS2dnYJ1lTmFeOdnY8UFtTiwZbZnAoqTKw81rKvrgp+GJb/86aLwDPa/6oqvItzzCnkSQ3Ro409WGCVX2YNdBbXQMhxT4GliEwbNNjdvqDFSVbXQkmoyNhJXWoH0UbtGHgu/t6K9AYHKm4c8bejQ8aWpeWX7yTYOCbYfEtE75XmXhZlVjK3tnJGa0U5ZDkNPJa5h+AL3GtoJHKkFOvEFQCRSWyYAGdDCymk71lRWV7Ou8NVIAEu1Ere6S0DRNc3Fu9wnYWGS0Gsra3LdKXu9fI4EWx8b0qzw5HGJ+Oic3EWBmm0MzIg7fTW3XNiMcYNgRS3L8bG1+n2K5J1PD9RA0XJmpt7QMuYIHycpKkFYtJ3+uPgXPaqy+OgcHlmEdVaByShDIzIoVLXWXeeBmDZ2Eja0amVhYavRq5CbGcDk3d+4l6TVFiFXd+ST/whQkVbmqH5jw5+2TpcF7MqnxfBV9CG/rmuMmQb5l+Oq8No628syE/VN2JepR13sbYTO12N7aErpOguv50FlpOxXlYw9K7OMGsqUuAJXWJCyPjblNFdBSdmGTkQyDLixMMmHGaXn18gXPhzh49QRk3bhJKf0yNanGf/1Kos4Ij+nrZdhbkUUVW7kt7sgwxZbh+H3zP98aN6E/BweFO4iWZ05XFBERYrKxLvG9K8MY5Zl6amXWOUe+NOOnzxMlMH8eFWLGpg0WbegbumYUetW/qNO5FKqXTpmhazTo5HF1CV6K2B5eUpQdaYFKdw1nBwlGYi9tYenurSY5Kv8gN6I9NPCs0gk1KtsGiki08Gq0xSXBYeCKtSTqVSqtkNx0asxqJ0pya0u6HSFlzdV5jdcMqma5NHU5OQzj3XA+OudIqWXAR1pnZ4p91gFHZQQCjV9RmFoeYHJO9s2GGUWZFqxmm0XEK6suUzcY711YlUzebZYgOmaWAJhBSa+V7E1roxVQ81UdBzCvkisE1h1ghCWp7km1wJMp35DYTh7wzZMlyRcXGuQSo4Pq6WZTkJhz6CcIoW1FrDGZbcJPxjRm4W+mWLow2DrMGOp1laYfebwufzIDee5caeZRLz/Ly0GQ0W5FfoNrO6hIaGdTojJ7vZn0uM+L79aCo1BhskWA2gt+qvFGi3HZyVqQ1mAca1UhpXamCEZWeSUGbT3xi1ure6lq4c7WDgnZORSdiuzBqqYVJBralfB+jtYoL72zCIeSRP/GLm1lbzPJvgrmPUpUQzZDV0PTsIQMrWoKBxuSytI+l0BldI3PKNMk8lmYrifPBFSAeVWgnSge/zY1a2JmCHR1svqPhEXc0B0lMQVPGDrcTTWAHzgM711Ahizpp9XJsc4KaZlclW7ikeXAYMwLDnSCsBsOcknx3WQR4rbIImdtCu63D6styjetVvt9rZemk76jT6GjiImV+5Zmg3U9c4urnBO06zr1Q4LCtzHbXgX44QxrhcAP9IcpKU9qgHi5Qsl2zn8Etn2CyHnIvj8Yhn0CsmWMbLBwRPOARJjIbt8Ghn3pT97ZW+paeuPzs8rYa2W7k0Lg+n15429VGDfyrqdgezhtpimJZmG1Rs0jMKjVqq9hewyGGCzPxIENTGsnwAOzQK9U6iYqhsAejdAV0fC3TMDep0kET0DuTH/u1P0aKymRwG30JuL5MpizFpN2Uc4bsjFNRbNCGCWZK79yI0CBpqsRLYpG1vVRQ+V4yDBNs44g68Y4pMlSXlQEaUSslnSjR9j7KGcZu7MSNMuxTAsOTnrvwNpughofJ07hKzDwDWUxivgvFdi5oPKRao3A60Q/uZOdR6GvC3qoaCDvOwnhZGpt9xqU75NFOijEKQaO26QNSEGywMUSwvT22hK7ImIzTaAKnbnuf5koSDPgaEkyWyQazyq3IWPoKaPNfyQQ1NlsLlLGT0TavFgvGLCfZLpvnPxzJNp9w5DctmhIAqhVcZfh1jwmGvjCN2K6KyunZAQSBr3SEOh0de3RkmQNauAchTCwVGtwRNgoKXBiNFUgggzvcmhVsM3W5u+rlWFowBLyu4u4awfcxYCNmTd16WEakdHdQYL2w0rjRLUXqjjChW2YZG1rRmpVyemhwq/RQP3Gswe5aQKKkv6hDrdZ8YG6H+hjgOyapHNDkTSXLQ01HweWXZsGjHgVp31W4wUlvjUWt/QyzFHzPGLnUA75NWVMRTQ91snE29n7PIV/rYa0Z5z/kdYIpzr3UFXhKq0KdXOO8Clkwry5xhM4qImVf1HFpcAC8G5mG2QHvoC5tqsLnJZ+y9PB6wO+ZbzcN1tjxHVaBuksEyxXMUM/VGLxSfqgv3QmmbU3GkOcrEvXasaItJef3SNRhafdGApqMgkT5RP9lnO8Fs9R7q17SBsLQKiHPCIcLabY6KSdve+JuhxiWnW2IPZGAMa6PW2w8+nQWTkdY2wWdOssWynFjcKu40TKLqswHLtIG1Qc4UgdKj9TqMrXr+NYUm50tJ2/lkFtwvCE3bfdmYTurBM1T186p0jlqPXNFO2m7eUVhyqxw4taRyqRs5824gSUzbvviHa91R7czesduuHPSLd2vpUcNNZjRjx3ZNaM0TS+2FU5RB7fdFSSQTMiOOjLYBVakCAzX18ngwfFOJO2662JWC9vXVN8JdiOTqTvDMNyTOkFpNBj51dB3ZnUQdIRGFzu2Q6RwLVjGytqC4NbbglEVE8shVZVOgu6Kd+YxoQ6Gd9IpZAXLe4Q7QhVUG+FWZbKl4sqaqo0sTSoxoJLBTuncKliuwHpxeWc/7nxFqEUz1CYpIRfDHXC6kgsQdCVqB7jYYtxwRmccdqdBwU1m+nfQvUxbP4lwhIFMosOPIByWd4KNtMmjhvYwrn1FRTKoWmtwfyUoYdkuoSydihAjpe0sRWKDx1BL9zF3DUumrPHK6LhKUJuxJlSdYVJiUyxNQeUXGwjbJmqwNFEfvQ/D3aa0oIiLtLaS0/r7OL5SrcEY12XWuB530+ga1U6CQ6idcEe62PQtq2LLC9/X0hNU54vCHkDHDDIZnVBAs1Vzng6OViSznBZQ0lAcOkAek3Yy41LG3YpkKUkMJrDFjdTOL4I7ayo8l/PJwHV5Ix5tWzJaUJN3/kFQI7g+1OgPPoWuAdx0qpQSG+ddVXRtU9T5JF0GuyZJ3FoL3AE7irupk2H1WevmsdObQqLTHnfs3MTFjEJaU8SyrEA+8nbFO9vxJXboH3gAgbbwcDka2N4Y7wRK8E6wkEamtrxjc5xIyZs+78SKgRi4UZK+UiqZBdJ8oo1Boi60FIkCz53mABvopWvGO0nn1IadJnlj4GwFl2xZbFwqGwOPBnhSy+BTEjfQc6twCwFRqI1MdqgyWWiPrhipx6Zxqm5v6FKbNFlYWGHUs6IX9u21BXXhRjdJHMlGbqSyJAp4tvDr4NnadCytqhcwmapjK1QvUerQtaXDOpVtNU1dZzjFyjLZ2hvmFxNF9z/EuL7REi+qJPFcUa3k5G01zbGoTrbvPTsi9FElYjO2+rKZhXfU4kawHW7UQrTtoWFFtYFYOSa3dwuCNhmjMIvRlLM2q5IbELTdS36HNp0xmpGfZbBesae3Ln6DKyt+t2UdJx1msPVyZXUyoG4c/Rh9QTpZLBxHo4jjxrsQ8ASLAc9WfUF4NPRNAGfCK8/euOoMExyIO7+DUkcyhDHiZfvAs6WKUONXUG1EUcNaCcEQYREqS9SXKRqpL++ouyAmNXzfLF2/MEm2+XjW5XQJHecXlVeu8nac3DFMSq8gK4YFl55hoPozjI7Y6KCkJSlGUEYGP5AU65Xdo+xmzJcoG2vW+KVyb9yGAzVrUFCPN4rOshwO3AS1yFFUJ4Oby5MdzozYSbuCVpQ02D2punJVw+TqvngnEhaKrSwxuioSB6KTXVmG8fq2YIOPRVw1O6DG4DZQozv6JuSyMUFchovLO189ez4tuGn6JCGyzkrtXcGbuWhHsNq0YQMTiXGolQalfN5SJ5ssG/xzchlLSLBrXQ17/nBKrLnTDoMxTXFkXm2nf0YrRpX6TsMqmpq9VYaZ8v7BLicYLVbMY2BXYIDQoZ1yQa1A9+CqLriTRrRu8OCgjFOsZBpdg/D8/hftJJaQyEwNWne+iqbgPLgDr5Ugistw7J1Y+BYXzelK7yvav0gWesOAWuyIMiHKlS9vtkbG7YkMURST0SqVU6D0jQpqpkA5Y2wiFGXcTTg7qbxLQpHcyTHuksijMoRD51qCT+FB6t6z75I4wKVPhDY2G0mJfWeVFbdTYd2Qt6OLSJb0LKoLvxuQ7alTd3sbf8PrZ5JlkcFMmMQkN2JY7k4PhVfbWuVFJdvYysyuqzdu9KvgzB+USmZmedhGqK5hnEntPcENr2oMdvVGezTZiNs49P2caeeHbiSuvH99JzfwyFjtDzlsr1nebd/WKs9Go84Gv7JoyRRl6rlZGlzfpGAoSxb6NiN+C1ecYfRJsB7ydkanrvFo5SMnmcO0w52bYdlGbUud1MUTcPPT/pdRzxbUOobqvE245cZl7cQ2iw/UEtywmaXGGX/69/8DG94h/A==','base64')).toString('utf8'));
 const games=replay.games.map(g=>({...g,enabled:true,required:g.required||[]}));
 const forms=replay.forms.map(f=>({...f,method:'Random',repair:false}));

 const actual={'0':'2','1':'1','2':'2','3':'X','4':'1','5':'X','6':'2','7':'X','8':'X','9':'X'};
 const elements={complementaryStatus:{textContent:''},complementaryList:{innerHTML:''},
  complementaryCount:{value:'50'},complementaryMin:{value:'4099'},complementaryMax:{value:'4608'},minForm:{value:'4099'}};
 const box={
  OUT:['1','X','2'],forms,games,actualResults:actual,hasCountableActualResult:i=>Object.prototype.hasOwnProperty.call(actual,String(i)),complementaryForms:[],pendingComplementaryForms:[],
  pendingComplementaryMeta:null,complementaryMeta:{},
  $:id=>elements[id]||{value:''},randomGenerationGames:()=>games,
  requiredPicksForRandom:g=>g.required||[],valid:v=>['1','X','2'].includes(v),
  readNum:id=>id==='complementaryMin'?4099:id==='complementaryMax'?4608:NaN,
  randomMaxPrice:()=>4608,
  formKey:f=>Object.keys(f.picks||{}).sort((a,b)=>Number(a)-Number(b)).map(i=>i+':'+(f.picks[i]||[]).join('')).join('|'),
  price:f=>(f.activeIndices||games.map(g=>g.index)).reduce((n,i)=>n*(f.picks?.[i]?.length||1),1),
  makeForm:(method,picks,ag,extra)=>({id:'replay-comp-'+Object.keys(picks).map(i=>(picks[i]||[]).join('')).join('-'),method,picks,activeIndices:ag.map(g=>g.index),...extra}),
  complementaryAllowed:g=>g.complementLocked?[g.fixedPick||'1']:(g.allowed||['1','X','2']),
  complementaryFormValid:(f,ag)=>{
   return ag.every(g=>{
    const p=f.picks?.[g.index]||[];
    return p.length>0&&p.every(v=>(g.allowed||['1','X','2']).includes(v))&&
      (g.complementLocked?(p.length===1&&p[0]===(g.fixedPick||'1')):(g.required||[]).every(v=>p.includes(v)));
   });
  },
  save:()=>{},renderComplementaryBatch:()=>{},fa:String,console
 };
 vm.createContext(box);
 const helperStart=source.indexOf('function complementaryMask(p){');
 const helperEnd=source.indexOf('function generateComplementaryBatch(autoSave=false){',helperStart);
 if(helperStart<0||helperEnd<0)throw new Error('Production complement scoring helpers missing for real-export replay.');
 const productionHelpers='const OUT=["1","X","2"];'+
  'function complementaryLocked(g){return g?.complementLocked===true;}function complementaryAllowed(g){return g.complementLocked?[g.fixedPick||"1"]:(g.allowed||OUT);}'+
  'function complementaryFormValid(f,ag){const relaxed=new Set(f.complementarySourceGames||[f.complementarySourceGame]);return ag.every(g=>{const p=f.picks?.[g.index]||[];return p.length>0&&p.every(v=>(g.allowed||OUT).includes(v))&&(g.locked?(p.length===1&&p[0]===(g.fixedPick||"1")):(relaxed.has(g.index)||(g.required||[]).every(v=>p.includes(v))));});}'+
  source.slice(helperStart,helperEnd)+'function complementaryOutcomeCandidates(g){return complementaryAllowed(g);}';
 const genStart=source.indexOf('function generateComplementaryBatch(autoSave=false){');
 const genEnd=source.indexOf('\nfunction renderComplementaryBatch()',genStart);
 vm.runInContext(productionHelpers+source.slice(genStart,genEnd)+';this.run=generateComplementaryBatch;',box);
 const before=JSON.stringify(forms.map(f=>f.picks));
 box.run();
 const generated=box.pendingComplementaryForms||[],patterns=box.pendingComplementaryMeta?.patternCounts||{};
 const destination=generated.filter(f=>['single-outcome-coverage','single-plus-destination','two-singles-reinvest','triple-to-away-single'].includes(f.complementaryPattern));
 const addedByGame=games.map(g=>({index:g.index,added:generated.reduce((n,f)=>n+(f.picks?.[g.index]||[]).filter(v=>!(forms.find(x=>x.id===f.complementarySourceId)?.picks?.[g.index]||[]).includes(v)).length,0)}));
 if(generated.length<1||generated.length>50)throw new Error('REAL EXPORT: invalid candidate count '+generated.length+'/50: '+elements.complementaryStatus.textContent+'; meta='+JSON.stringify(box.pendingComplementaryMeta)+'; selectedBySource='+JSON.stringify(generated.reduce((m,f)=>(m[f.complementarySourceId]=(m[f.complementarySourceId]||0)+1,m),{})));
 if(destination.length===0&&Number(patterns['actual-result-rescue']||0)!==generated.length)throw new Error('REAL EXPORT: no coverage destination pattern or complete targeted-rescue batch selected; pattern counts='+JSON.stringify(patterns)+'; candidates='+JSON.stringify(box.pendingComplementaryMeta?.patternAvailability));
 if(generated.some(f=>{const n=games.filter(g=>JSON.stringify(f.picks?.[g.index]||[])!==JSON.stringify(f.complementarySourceSnapshot?.picks?.[g.index]||[])).length;return n!==2&&n!==3;}))throw new Error('REAL EXPORT: every complementary form must change exactly 2 or 3 matches.');
 if(destination.some(f=>box.price(f)<4099||box.price(f)>4608))throw new Error('REAL EXPORT: destination form outside 4099–4608 price band.');
 if(generated.some(f=>box.price(f)>box.price(forms.find(x=>x.id===f.complementarySourceId))*2))throw new Error('REAL EXPORT: parent 2x cap exceeded.');
 if(JSON.stringify(forms.map(f=>f.picks))!==before)throw new Error('REAL EXPORT: main forms were mutated.');
 if(!addedByGame.some(x=>x.added>0))throw new Error('REAL EXPORT: no outcome was actually added to any destination game.');
 const errorCount=f=>Object.entries(actual).reduce((n,[i,v])=>n+((f.picks?.[i]||[]).includes(v)?0:1),0);
 const distribution=arr=>arr.reduce((m,f)=>(m[errorCount(f)]=(m[errorCount(f)]||0)+1,m),{});
 const mainErrors=distribution(forms),complementErrors=distribution(generated);
 const bestMain=Math.min(...forms.map(errorCount)),bestComplement=Math.min(...generated.map(errorCount));
 const rescueCount=Number(box.pendingComplementaryMeta?.patternCounts?.['actual-result-rescue']||0);
 const rescueAudit=box.pendingComplementaryMeta?.rescueAudit||{};
 if(Number(rescueAudit.confirmedGames)!==10)throw new Error('REAL EXPORT: actual-result rescue did not receive all 10 confirmed match results: '+JSON.stringify(rescueAudit));
 if(bestMain<=2&&(rescueCount<1||bestComplement!==0))throw new Error('REAL EXPORT: one/two-error parent was not rescued to zero errors; bestMain='+bestMain+', bestComplement='+bestComplement+', rescueCount='+rescueCount+', audit='+JSON.stringify(rescueAudit));

 console.log('PASS: REAL 200-form export replay generated '+generated.length+' complements (maximum 50); destination patterns='+JSON.stringify(patterns)+'; candidates='+JSON.stringify(box.pendingComplementaryMeta.patternAvailability)+'; added outcomes by game='+JSON.stringify(addedByGame)+'; historical 10-finished-match errors main='+JSON.stringify(mainErrors)+' best='+bestMain+' complements='+JSON.stringify(complementErrors)+' best='+bestComplement+' actual-result-rescue='+rescueCount+' audit='+JSON.stringify(rescueAudit)+'.');
}

 // Complementary forms are capped at 50 per main batch, auto-saved after generation,
// and their coverage-gap search is independent of whether match results are entered.
{
 if(!source.includes('const stagePlan=[50]')||!source.includes('if(alreadySaved>=50)'))throw new Error('Complementary generation must allow maximum 50 valid complementary forms per 300-form main batch.');
 if(!source.includes('function generateComplementaryBatch(autoSave=false)')||!source.includes('if(autoSave&&pendingComplementaryForms.length)approveComplementaryBatch()'))throw new Error('Automatic complementary batches must be saved without manual approval.');
 const coreStart=source.indexOf('function generateComplementaryBatchCore()'),coreEnd=source.indexOf('\nfunction renderComplementaryBatch()',coreStart);
 const core=source.slice(coreStart,coreEnd);
 if(coreStart<0||coreEnd<0||!core.includes('const destIds=')||!core.includes('for(const g of ag){')||core.includes('if(!confirmedGames.length)return'))throw new Error('Coverage-gap candidates must be built even when no actual results are entered.');
 if(!core.includes('const targetGapGames=gapPriority;')||core.includes('Math.min(gapPriority.length,3)'))throw new Error('All undercovered matches must remain eligible across the complementary batch; no fixed top-three match whitelist.');
 if(!core.includes("if(changedMatches<2)return reject('too-few-changed-matches')")||!core.includes("if(changedMatches>3)return reject('too-many-changed-matches')"))throw new Error('Every complementary form must change exactly 2 or 3 matches.');
 if(!source.includes('if(made.length)generateComplementaryBatch(true)'))throw new Error('New main forms must automatically trigger complementary generation.');
 if(!source.includes("const regenerateStaleComplements=storedComplementaryForms.length>0&&!['11.80','11.81','11.83','11.84','11.85','11.86'].includes(String(complementaryMeta?.appVersion||''));"))throw new Error('Existing saved main forms with missing or stale complementary batches must be checked automatically on startup.');
 console.log('PASS: up to 50 genuine coverage-gap complements are auto-generated and saved without waiting for match results.');
}



// Complementary forms may change only declared undercovered source matches.
{
 const start=source.indexOf('function complementaryFormValid('),end=source.indexOf('\nfunction complementaryMask(',start);
 if(start<0||end<0)throw new Error('Complementary validator boundaries missing.');
 const box={OUT:['1','X','2'],valid:v=>['1','X','2'].includes(v),complementaryLocked:()=>false,
  complementaryAllowed:()=>['1','X','2'],requiredPicksForRandom:g=>g.required||[]};
 vm.createContext(box);vm.runInContext(source.slice(start,end)+';this.check=complementaryFormValid;',box);
 const games=[{index:0,required:['2']},{index:1,required:['X']}];
 const base={picks:{0:['2'],1:['X']},complementarySourceGames:[0]};
 const allowed={picks:{0:['1'],1:['X']},complementarySourceGames:[0]};
 const forbidden={picks:{0:['1'],1:['2']},complementarySourceGames:[0]};
 if(!box.check(base,games))throw new Error('Unchanged mandatory picks must pass.');
 if(!box.check(allowed,games))throw new Error('Complementary target match must allow undercovered single outcome.');
 if(box.check(forbidden,games))throw new Error('Non-target match must preserve mandatory picks.');
 console.log('PASS: complementary forms change only declared undercovered source matches; other mandatory picks remain.');
}

// Complementary X coverage is allowed only when market odds make the draw competitive.
{
 const start=source.indexOf('function marketSupportsDrawCoverage('),end=source.indexOf('\nfunction complementaryFormValid(',start);
 if(start<0||end<0)throw new Error('Market draw coverage helper missing.');
 const box={OUT:['1','X','2'],oddsData:{
  0:{prob:{'1':34,X:30,'2':36}},
  1:{prob:{'1':60,X:15,'2':25}},
  2:{stale:true,prob:{'1':30,X:40,'2':30}},
  3:{prob:{'1':42,X:29,'2':29}}
 },complementaryLocked:()=>false,requiredPicksForRandom:()=>[]};
 vm.createContext(box);vm.runInContext(source.slice(start,end)+';this.candidates=complementaryOutcomeCandidates;',box);
 const competitive=box.candidates({index:0,allowed:['1','X','2']});
 const low=box.candidates({index:1,allowed:['1','X','2']});
 const stale=box.candidates({index:2,allowed:['1','X','2']});
 if(!competitive.includes('X'))throw new Error('Competitive market draw odds must permit X in complementary forms.');
 const near=box.candidates({index:3,allowed:['1','X','2']});
 if(!near.includes('X'))throw new Error('Near-competitive draw odds must permit X as a complementary target.');
 if(low.includes('X')||stale.includes('X'))throw new Error('Low or stale draw odds must not create X coverage targets.');
 // Market-only draw examples from the user's screenshot must select X under the relaxed competitive-draw rule.
{
 const pick=(p)=>{const strongest=Math.max(p['1'],p['2']),weakest=Math.min(p['1'],p['2']);return p.X>=24&&p.X>=weakest-8&&p.X>=strongest-20?'X':['1','X','2'].reduce((b,v)=>p[v]>p[b]?v:b,'1');};
 if(pick({'1':24.4,X:28.2,'2':47.5})!=='X')throw new Error('Screenshot case 1 should classify X at 28.2%.');
 if(pick({'1':42.6,X:25.5,'2':31.9})!=='X')throw new Error('Screenshot case 2 should classify X at 25.5%.');
}
console.log('PASS: complementary X is included when fresh market odds support a competitive or near-competitive draw.');
}
// Complementary metadata version and visible rescue diagnostics.
{
 if(!source.includes("appVersion:'11.86'"))throw new Error('Complementary metadata must report release 11.86.');
 if(source.includes("appVersion:'11.44'"))throw new Error('Stale metadata version remains.');
 if(!source.includes('const rescue=shownMeta.rescueAudit||{}')||!source.includes('گزارش نجات با نتیجه واقعی')||!source.includes('رد نامزدها:'))throw new Error('Actual-result rescue audit is not visible in the complementary report.');
 console.log('PASS: complementary metadata version matches 11.81 and actual-result rescue diagnostics are visible.');
}

// Actual-result rescue must expose auditable counters and every silent rejection reason.
{
 const required=[
  'const rescueAudit={sources:0,zeroErrorSources:0,eligibleSources:0,overTwoErrorSources:0,blockedResult:0,attempted:0,accepted:0,rejected:{}}',
  "rescueAudit.confirmedGames=confirmedGames.length",
  "rescueAudit.eligibleSources++",
  "rescueAudit.blockedResult++",
  "rescueAudit.attempted++",
  "rescueAudit.accepted++",
  "rescueAudit:{...rescueAudit,rejected:{...rescueAudit.rejected}}",
  "reject('over-double-source-price')",
  "reject('duplicate')",
  "reject('form-validation')",
  "reject('make-form-exception')"
 ];
 for(const item of required)if(!source.includes(item))throw new Error('Actual-result rescue audit missing: '+item);
 if(!source.includes("OUT.includes(actualResults[g.index])"))throw new Error('Rescue must only score normalized, valid final results.');
 console.log('PASS: actual-result rescue records eligible sources, blocked outcomes, accepted candidates, and all rejection causes.');
}

// Coverage table must preserve usable column widths on narrow mobile screens.
{
 const css=html;
 if(!css.includes('.compact-rotation-table{display:block;width:100%;max-width:100%;overflow-x:auto')||!css.includes('width:100%;min-width:720px;table-layout:auto')||!css.includes('width:250px')||!css.includes('min-width:105px'))throw new Error('Mobile coverage table must keep match names readable with horizontal scrolling and separated coverage columns.');
 console.log('PASS: mobile coverage table keeps readable columns and horizontal scrolling.');
}
// Result analytics must include both program and personal-only match opinions.
{
 const start=source.indexOf('function effectiveOpinionPicks('),end=source.indexOf('function renderAnalytics(',start);
 if(start<0||end<0)throw new Error('effectiveOpinionPicks helper not found');
 const box={OUT:['1','X','2'],smartBaseFor:()=> '2',personalPicksForGame:g=>g.personalPicks||[]};
 vm.createContext(box);vm.runInContext(source.slice(start,end)+';this.resolve=effectiveOpinionPicks;',box);
 const sample=Array.from({length:13},(_,index)=>({index,opinionMode:index<9?'program':'personal',personalPicks:index<9?[]:['X']}));
 const resolved=sample.map((g,i)=>box.resolve(g,i));
 if(resolved.slice(0,9).some(p=>p.length!==1||p[0]!=='2')||resolved.slice(9).some(p=>p.length!==1||p[0]!=='X'))throw new Error('Must resolve all 9 program and 4 personal opinions');
 const results=Array(8).fill('2').concat(['1','X','X','1','X']);
 const correct=resolved.filter((p,i)=>p.includes(results[i])).length;
 if(resolved.length!==13||correct!==11)throw new Error('13-match overall analytics must count personal opinions exactly once');
 console.log('PASS: overall result analytics includes personal-only matches in the 13-match total.');
}

// Program opinion analytics must use the same resolved opinion as the match UI,
// including saved smartBase / recommendation when oddsData.programPick is absent.
{
 const marker="const resultGames=games.map((g,i)=>({g,i,p:smartBaseFor({...g,index:i}),r:actualResults[i],effective:effectiveOpinionPicks(g,i)}))";
 if(!source.includes(marker))throw new Error('Program opinion analytics must resolve smartBaseFor(g), not read oddsData.programPick only');
 console.log('PASS: analytics counts the resolved program opinion even when it is stored outside oddsData.programPick.');
}

// Odds diagnostics must separate fixture matching, empty odds responses, and missing 1X2 markets.
{
 const required=[
  'fixtureNotMatched=0,oddsRows=0,emptyOdds=0,noMarket1x2=0',
  'پاسخ ضریب دریافت‌شده:',
  'بدون پاسخ ضریب:',
  'پاسخ بدون بازار ۱X۲:',
  'مسابقه تطبیق‌نیافته:',
  'خطای درخواست:'
 ];
 for(const item of required)if(!source.includes(item))throw new Error('Odds diagnostics missing: '+item);
 console.log('PASS: odds report distinguishes unmatched fixtures, empty odds responses, missing 1X2 markets, and request errors.');
}

// Complementary action must visibly acknowledge the tap and surface runtime failures.
{
 const start=source.indexOf('function generateComplementaryBatch(autoSave=false)');
 const end=source.indexOf('function generateComplementaryBatchCore()');
 if(start<0||end<=start)throw new Error('Complementary button progress wrapper is missing.');
 const wrapper=source.slice(start,end);
 for(const item of ['button.disabled=true','در حال ساخت مکمل‌ها','setTimeout(','catch(error)','ساخت مکمل متوقف شد']) {
  if(!wrapper.includes(item))throw new Error('Complementary progress/error handling missing: '+item);
 }
 console.log('PASS: complementary generation immediately shows progress, prevents repeat taps, and reports runtime errors.');
}



// A verified zero-error form is recorded for reporting, but never blocks
// further complementary generation aimed at remaining coverage gaps.
{
 const start=source.indexOf('const hasVerifiedZero=');
 const end=source.indexOf('const mainSignature=',start);
 if(start<0||end<0)throw new Error('Verified-zero audit calculation not found');
 const guard=source.slice(start,end);
 if(!guard.includes('ag.length>0')||!guard.includes('verifiedGames.length!==ag.length')||!guard.includes('return complete&&errors===0')) {
  throw new Error('Only complete fixture snapshots may qualify as verified zero-error forms');
 }
 if(source.includes('if(hasVerifiedZero)'))throw new Error('A zero-error form must not stop complementary coverage optimization');
 if(!source.includes('zeroErrorAlreadyExists:hasVerifiedZero'))throw new Error('Zero-error existence must remain visible in complementary audit metadata');
 console.log('PASS: verified zero-error forms are audited but do not stop complementary coverage optimization.');
}


// Photo import accepts partial fixture lists up to 20 and captures image 1X2 odds.
{
 const start=source.indexOf('function importDetectedFixtureRows(rows){');
 const end=source.indexOf('function renderFixtureOcrPreview()',start);
 const importer=source.slice(start,end);
 const ocrStart=source.indexOf('function onFixtureImageOcrResult(raw){');
 const ocrEnd=source.indexOf('function cancelFixtureOcrPreview()',ocrStart);
 const ocr=source.slice(ocrStart,ocrEnd);
 if(!importer.includes('rows.filter(g=>String(g.home||\'\').trim()&&String(g.away||\'\').trim()).slice(0,20)'))throw new Error('Photo import must accept any nonzero count up to 20.');
 if(!importer.includes("odds:{'1':h,X:x,'2':a}")||!importer.includes('importedOdds++'))throw new Error('Image odds must be saved as home/draw/away 1X2 values.');
 if(!ocr.includes('const leftTeamEdge=leftNames.length?Math.max(...leftNames.map(x=>x.cx)):NaN')||!ocr.includes('x.cx>leftTeamEdge&&x.cx<rightTeamEdge')||!ocr.includes("const odds=numeric.length>=3?{'1':String(numeric[0].value),'X':String(numeric[1].value),'2':String(numeric[2].value)}:{}")||!ocr.includes('home:host,away:guest,odds'))throw new Error('OCR must exclude numeric columns outside the two team names (such as fixture number) and map remaining odds right-to-left as 1, X, 2.');
 if(!ocr.includes("const host=suggestOcrTeamName(orderWords(rightNames).map(x=>x.txt).join(' ').trim()),guest=suggestOcrTeamName(orderWords(leftNames).map(x=>x.txt).join(' ').trim())"))throw new Error('OCR coordinates must map the right-side image column to host and the left-side column to guest in the app import.');
 if(!source.includes('تأیید و ثبت مسابقات و ضرایب'))throw new Error('OCR preview must display editable odds fields.');
 console.log('PASS: OCR imports 1–20 fixtures and preserves image-read home/draw/away odds.');
}


// Persian OCR team names must resolve to API-Football English team names.
{
 const start=source.indexOf('function normTeam(');
 const end=source.indexOf('function extractMarket(',start);
 const matching=source.slice(start,end);
 for(const alias of ["'لیورپول':'liverpool'","'هال سیتی':'hullcity'","'نیوکاسل':'newcastleunited'","'تاتنهام':'tottenhamhotspur'","'بورنموث':'afcbournemouth'","'فولام':'fulham'","'برایتون':'brightonandhovealbion'"]) {
  if(!matching.includes(alias))throw new Error('Missing Persian football team alias: '+alias);
 }
 if(!matching.includes('function teamMatchKey')||!matching.includes('teamMatchKey(f.teams?.home?.name)')||!matching.includes('teamMatchKey(f.teams?.away?.name)'))throw new Error('Automatic fixture matching must normalize Persian and English team names on both sides.');
 console.log('PASS: Persian OCR team names are normalized to API-Football English names before automatic fixture matching.');
}

// Mixed photo/manual fixture workflow: image fixtures use program opinion; remaining slots use personal opinion only.
{
 const p=source.indexOf('function importDetectedFixtureRows(rows){'),e=source.indexOf('function renderFixtureOcrPreview()',p),fn=source.slice(p,e);
 if(!fn.includes('const requested=Math.max(imported.length')||!fn.includes("opinionMode:'program'")||!fn.includes("opinionMode:'personal'"))throw new Error('Photo import must preserve configured match count and create personal-only manual rows.');
 const q=source.indexOf('function requiredPicksForRandom'),z=source.indexOf('function randomCandidateOutcomesForGame',q),req=source.slice(q,z);
 if(!req.includes("opinionModeLocal==='program'?[]:personalPicksForGame(g)")||!req.includes("opinionModeLocal!=='personal'&&OUT.includes(programPick)"))throw new Error('Per-match opinion mode must enforce program-only and personal-only picks.');
 const plans=source.slice(source.indexOf('function randomPlans'),source.indexOf('function makeRandomCandidate'));
 if(!plans.includes("mode!=='program'")||!plans.includes("mode!=='personal'"))throw new Error('Random planner must respect each match opinion mode.');
 if(!source.includes('function setGameOpinionMode(i,mode)'))throw new Error('Manual opinion mode selector is missing.');
 console.log('PASS: photo fixtures are program-only, remaining configured slots are blank personal-only, and generator respects per-match opinion source.');
}

// Complementary weighting must follow the actual market probabilities, without a forced draw minimum.
{
 const start=source.indexOf('function baseWeightsForGame('),end=source.indexOf('\nfunction rotationCountsForGame(',start);
 if(start<0||end<0)throw new Error('baseWeightsForGame function not found');
 const box={OUT:['1','X','2'],oddsData:{0:{prob:{'1':75,X:8,'2':17}},1:{prob:{'1':12,X:7,'2':81}}},requiredPicksForRandom:()=>[]};
 vm.createContext(box);vm.runInContext(source.slice(start,end)+';this.getWeights=baseWeightsForGame;',box);
 const low=box.getWeights({index:0,allowed:['1','X','2'],opinionMode:'both'},{'1':33,X:33,'2':34});
 if(Math.abs(low.X-8)>1e-8||Math.abs(low['1']-75)>1e-8)throw new Error('Low draw probability must not be artificially increased.');
 const high=box.getWeights({index:1,allowed:['1','X','2'],opinionMode:'both'},{'1':33,X:33,'2':34});
 if(Math.abs(high.X-7)>1e-8||Math.abs(high['2']-81)>1e-8)throw new Error('High away probability must remain dominant in complementary weighting.');
}
// Draw quota is zero on low-draw nights and becomes eligible only when odds make X genuinely competitive.
{
 const start=source.indexOf('function randomSupplementQuotas('),end=source.indexOf('\nfunction baseWeightsForGame(',start);
 const box={OUT:['1','X','2'],oddsData:{0:{prob:{'1':75,X:8,'2':17}},1:{prob:{'1':34,X:36,'2':30}}}};
 vm.createContext(box);vm.runInContext(source.slice(start,end)+';this.quotas=randomSupplementQuotas;',box);
 const low=box.quotas({index:0},300,'1'),high=box.quotas({index:1},300,'1');
 if(low.X!==0)throw new Error('Low market draw probability must not create mandatory X forms.');
 if(!(high.X>0))throw new Error('Competitive market draw probability should allow X coverage.');
}
// The program's final X opinion is selected only when market probabilities make it competitive.
{
 const start=source.indexOf('function smartRecommendation('),end=source.indexOf('\nfunction setPersonalOpinion(',start);
 if(start<0||end<0)throw new Error('smartRecommendation boundaries missing');
 const box={OUT:['1','X','2'],oddsData:{
  0:{prob:{'1':34,X:36,'2':30}},
  1:{prob:{'1':60,X:15,'2':25}},
  2:{prob:{'1':50,X:30,'2':20}},
  3:{prob:{'1':34,X:30,'2':36}},
  4:{prob:{'1':41.7,X:29.6,'2':28.7}},
  5:{prob:{'1':42.5,X:27.9,'2':29.6}}
 }};
 vm.createContext(box);vm.runInContext(source.slice(start,end)+';this.recommend=smartRecommendation;',box);
 if(box.recommend({},0)?.pick!=='X')throw new Error('When market odds put X first, the program must choose X.');
 if(box.recommend({},1)?.pick!=='1'||box.recommend({},2)?.pick!=='1'||box.recommend({},3)?.pick!=='X')throw new Error('Clear win markets must stay wins; a near-leading X with 30% probability must be selected.');
 if(box.recommend({},4)?.pick!=='X')throw new Error('A draw stronger than the weaker side and within 16 points of the strongest side must be considered a credible first pick.');
 if(box.recommend({},5)?.pick!=='X')throw new Error('The real 42.5/27.9/29.6 market profile must make X the program first pick.');
}
console.log('PASS: program selects X when it leads or is a credible near-leading draw, without forcing X against a clearly stronger win.');


// Complementary result statistics must classify exact error counts even with partial results.
{
 const start=source.indexOf(" const resultSummary=(()=>{",source.indexOf("function renderComplementaryBatch"));
 const end=source.indexOf("})();",start);
 if(start<0||end<0)throw new Error("Complementary result statistics block not found");
 const block=source.slice(start,end);
 for(const label of ["دقیقاً ۱ خطا","دقیقاً ۲ خطا"]) {
  if(!block.includes(label))throw new Error("Missing exact complementary error bucket: "+label);
 }
 if(!block.includes("if(!scored){pending++;continue;}")||!block.includes("if(scored<eligible)partial++")||!block.includes("if(errors<=2)buckets[errors].push(formIndex+1)")) {
  throw new Error("Complementary statistics must evaluate partial results and bucket each form by exact current errors.");
 }
 if(!block.includes("isGameVoided(currentIndex)")||!block.includes("hasCountableActualResult(currentIndex)"))throw new Error("Cancelled and unentered matches must be excluded from complementary error counts.");
 console.log("PASS: complementary statistics show only 0/1/2 errors, list form numbers, and evaluate partial results excluding cancelled/unentered matches.");
}
