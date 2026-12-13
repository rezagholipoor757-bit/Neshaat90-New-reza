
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

const sandbox = {};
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

// نتیجه خودکار نباید نتیجه دستی را بازنویسی کند.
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
if (resultSandbox.setAutomaticResult(0, '2') || resultSandbox.actualResults[0] !== 'X') {
  throw new Error('Automatic result must not overwrite manual draw');
}
if (resultSandbox.setAutomaticResult(1, 'invalid')) {
  throw new Error('Invalid automatic result must be rejected');
}

// ترمیم باید کمبود گزینه‌های جایگزین زیر حداقل 35٪ را تشخیص دهد، حداکثر 30 فرم اضافه کند و مسابقه قفل‌شده را تغییر ندهد.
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
  return { method: 'Random', picks, activeIndices: repairGames.map(g => g.index) };
});
const repairSandbox = {
  forms: repairForms,
  games: repairGames,
  actualResults: {},
  valid: value => ['1', 'X', '2'].includes(value),
  formPage: 0,
  OUT: ['1', 'X', '2'],
  active: () => repairGames,
  requiredPicksForRandom: g => g.personalPicks || [],
  makeForm: (method, picks, ag, extra) => ({
    method,
    picks,
    activeIndices: ag.map(g => g.index),
    ...extra
  }),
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
repairSandbox.proposeCoverageRepair();
const repairs = repairSandbox.forms.filter(f => f.repair);
if (repairs.length !== 30 || repairSandbox.forms.length !== 230) {
  throw new Error('Coverage repair must append exactly 30 unique forms to a 200-form batch');
}
if (repairs.some(f => JSON.stringify(f.picks[14]) !== JSON.stringify(['1']))) {
  throw new Error('Coverage repair must preserve locked match fixed pick');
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
  requiredPicksForRandom: () => [],
  makeForm: (method, picks, ag, extra) => ({
    method,
    picks,
    activeIndices: ag.map(g => g.index),
    ...extra
  }),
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
const probabilityPriorityStart = source.indexOf("const better=objective==='probability'");
const probabilityQualityPriority = source.indexOf('baseScore>bestQualityScore+1e-12', probabilityPriorityStart);
const probabilityStructurePriority = source.indexOf('structureScore>bestStructureScore+1e-12', probabilityPriorityStart);
const probabilityCoveragePriority = source.indexOf('gain>bestCoverageGain', probabilityPriorityStart);
if (!source.includes('const structureScore=randomStructureBalanceScore(pool[i],ag,selectedRotation);') ||
    probabilityPriorityStart < 0 ||
    probabilityQualityPriority < probabilityPriorityStart ||
    probabilityStructurePriority < probabilityQualityPriority ||
    probabilityCoveragePriority < probabilityStructurePriority ||
    !source.includes('gain>bestCoverageGain') ||
    !source.includes('structureScore>bestStructureScore+1e-12') ||
    !source.includes('baseScore>bestQualityScore')) {
  throw new Error('Probability objective must prioritize quality first, preserve structure balance second, and coverage third; other objectives must retain coverage-first selection');
}

// در حالت بیشترین پوشش، احتمال فقط tie-breaker نهایی است؛ gain و تعادل ساختار همچنان اولویت بالاتری دارند.
if (!source.includes("const tieBreakScore=objective==='coverage'?pool[i].probabilityScore:pool[i].rankScore;const baseScore=tieBreakScore*.72+(1-maxSimilarity[i])*.28;")) {
  throw new Error('Coverage objective must use probability only as a final quality tie-breaker after coverage gain and structure balance');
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

// انتخاب نهایی باید سقف ساختاری هر مسابقه را رعایت کند و گردش را متعادل نگه دارد.
const quotaStart = source.indexOf('function randomStructureQuotaPlan(');
const quotaEnd = source.indexOf('async function generateBestRandom(', quotaStart);
if (quotaStart < 0 || quotaEnd < 0) throw new Error('Final structure quota helpers not found');
const quotaSandbox = {};
vm.createContext(quotaSandbox);
vm.runInContext(
  source.slice(quotaStart, quotaEnd) +
  ';this.randomStructureQuotaPlan=randomStructureQuotaPlan;' +
  ';this.randomStructureQuotaAllows=randomStructureQuotaAllows;',
  quotaSandbox
);
const quotaGames = Array.from({ length: 13 }, (_, index) => ({ index, locked: false }));
const quotaPool = Array.from({ length: 260 }, (_, n) => {
  const tripleAt = n % 13;
  const picks = {};
  const others = Array.from({ length: 13 }, (_, j) => j).filter(j => j !== tripleAt);
  const doubleStart = (n * 7) % 12;
  const doubleGames = new Set(Array.from({ length: 7 }, (_, k) => others[(doubleStart + k) % 12]));
  for (let j = 0; j < 13; j++) picks[j] = j === tripleAt ? ['1','X','2'] : doubleGames.has(j) ? ['1','X'] : ['1'];
  return { picks };
});
const quotaPlan = quotaSandbox.randomStructureQuotaPlan(quotaPool, quotaGames, 200);
const quotaState = Object.fromEntries(quotaGames.map(g => [g.index, { sizeCounts: { 2: 0, 3: 0 } }]));
const quotaSelected = [];
const remainingPool = [...quotaPool];
for (let round = 0; round < 200; round++) {
  let best=-1,bestScore=-Infinity;
  for(let i=0;i<remainingPool.length;i++){
    const f=remainingPool[i];
    if(!quotaSandbox.randomStructureQuotaAllows(f,quotaGames,quotaState,quotaPlan))continue;
    let score=0;
    for(const g of quotaGames){
      const size=f.picks[g.index].length;
      if(size===2||size===3)score+=1/(1+quotaState[g.index].sizeCounts[size]);
    }
    if(score>bestScore){best=i;bestScore=score;}
  }
  if(best<0)throw new Error('Balanced structure caps must allow all 200 candidates; stopped at '+round);
  const chosen=remainingPool.splice(best,1)[0];quotaSelected.push(chosen);
  for(const g of quotaGames){const size=chosen.picks[g.index].length;if(size===2||size===3)quotaState[g.index].sizeCounts[size]++;}
}
for(const size of [2,3]){
  const counts=quotaGames.map(g=>quotaState[g.index].sizeCounts[size]);
  if(Math.max(...counts)-Math.min(...counts)>1)throw new Error('Final '+size+'-tick rotation must be balanced within one: '+counts.join(','));
}
if(quotaSelected.some(f=>Object.values(f.picks).filter(p=>p.length===1).length!==5||Object.values(f.picks).filter(p=>p.length===2).length!==7||Object.values(f.picks).filter(p=>p.length===3).length!==1)){
 throw new Error('Every selected candidate must preserve exact 5-single/7-double/1-triple structure');
}

console.log(
  'PASS: inline JavaScript syntax; price-plan tests for 15 singles, 10 singles + 5 doubles, and locked games.'
);

// Trigger CI for the latest Random repair cost and diversification assertions.
