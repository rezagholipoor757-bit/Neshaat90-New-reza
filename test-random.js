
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
// All supported legacy game counts must use the exact same shared price function in Random planning.
for (const [gameCount, expectedUnit] of [[13,10],[14,5],[15,2],[17,1],[20,0.05]]) {
  const gamesForCount=Array.from({length:gameCount},(_,index)=>({index,allowed:index===0?['1','X']:['1'],locked:false}));
  const plansForCount=null;
  if (priceSandbox.priceUnit(gameCount)!==expectedUnit) throw new Error('Shared price unit mismatch for '+gameCount+' games');
}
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
  source.slice(priceUnitStart, priceUnitEnd) + '\n' + source.slice(start, end) + '\nthis.randomPlans = randomPlans;',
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

// قیمت‌های دلخواه باید فقط همان قیمت‌های دقیق را برگردانند.
const targetPlans = sandbox.randomPlans(singles, 4, 6, { targetPrices: [4, 6] });
if (targetPlans.length !== 2 || targetPlans.some(p => ![4, 6].includes(p.cost))) {
  throw new Error('Target-price mode must return only the exact requested prices');
}
const impossibleTarget = sandbox.randomPlans(singles, 5, 5, { targetPrices: [5] });
if (impossibleTarget.length !== 0) {
  throw new Error('Unbuildable target price must not be substituted');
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
  randomGenerationGames: () => repairGames,
  requiredPicksForRandom: g => g.personalPicks || [],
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
if (repairs.length < 1 || repairs.length > 30 || repairSandbox.forms.length !== 200 + repairs.length) {
  throw new Error('Coverage repair must append between 1 and 30 unique forms to a 200-form batch; got ' + repairs.length);
}
if (repairs.some(f => JSON.stringify(f.picks[14]) !== JSON.stringify(['1']))) {
  throw new Error('Coverage repair must preserve locked match fixed pick');
}
const repairBaseCost = repairSandbox.price(repairForms[0]);
if (repairs.some(f => !Number.isFinite(repairSandbox.price(f)) || repairSandbox.price(f) > repairBaseCost * 4)) {
  throw new Error('Every Random repair form must cost no more than 4x its source base form');
}
if (repairs.some(f => f.price !== repairSandbox.price(f))) {
  throw new Error('Random repair form price field must match the product of its own picks');
}

// مسابقه لغوشده باید در قیمت‌گذاری تیک ثابت بماند، اما وارد چرخش و ارزیابی نشود.
const voidPriceGames = Array.from({length:13},(_,index)=>({
 index, enabled:true, voided:index===12, allowed:['1','X','2'],
 locked:index===12, fixedPick:'1'
}));
const voidPricePlans = sandbox.randomPlans(voidPriceGames,3800,3860,{mode:'combined'});
if (!voidPricePlans.some(p=>p.cost===3840 && p.doubles===7 && p.triples===1)) {
 throw new Error('13-game price basis must remain available when one game is voided; 3840-toman plan should exist');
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
const voidErrorGame={index:0,enabled:true,voided:true,allowed:[],fixedPick:'1',personalPicks:['2'],locked:false};
const voidErrorSandbox={games:[voidErrorGame],OUT:['1','X','2'],normalizeGame:(g,index)=>({...g,index})};
vm.createContext(voidErrorSandbox);
vm.runInContext(voidGenerationSource+';this.randomGenerationGames=randomGenerationGames;',voidErrorSandbox);
const safeVoided=voidErrorSandbox.randomGenerationGames()[0];
if(!safeVoided.locked||safeVoided.fixedPick!=='1'||safeVoided.allowed.join(',')!=='1'||safeVoided.personalPicks.length!==0){
 throw new Error('Voided match with empty allowed picks or conflicting personal pick must become one fixed neutral selection, not a Random validation error');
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

const voidRotationStart = source.indexOf('function rotationCountsForGame(index)');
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

const voidReportStart = source.indexOf('function formErrorReport()');
const voidReportEnd = source.indexOf('\nfunction toggleErrorStats()', voidReportStart);
if (voidReportStart < 0 || voidReportEnd < 0) throw new Error('Form result evaluator not found');
const voidReportSandbox = {
  forms: [{ method: 'Random', activeIndices: [0, 1], picks: { 0: ['1'], 1: ['1'] } }],
  games: [{ voided: false }, { voided: true }],
  actualResults: { 0: '1', 1: '2' },
  valid: value => ['1', 'X', '2'].includes(value),
  indices: form => form.activeIndices,
  snapGames: form => [],
  isGameVoided: index => !!voidReportSandbox.games[index]?.voided
};
vm.createContext(voidReportSandbox);
vm.runInContext(
  source.slice(voidReportStart, voidReportEnd) + ';this.formErrorReport=formErrorReport;',
  voidReportSandbox
);
const voidReport = voidReportSandbox.formErrorReport();
if (voidReport.completed !== 1 || voidReport.healthy.length !== 1 ||
    voidReport.one.length !== 0 || voidReport.counts[0] !== 1) {
  throw new Error('Voided match must not create an error or affect form evaluation');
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
    !source.includes('(need&&gain?1000000+gain*1000:0)+structureScore*100000+baseScore') ||
    !source.includes('const baseScore=pool[i].rankScore*.72+(1-maxSimilarity[i])*.28+priceBalance*.10;')) {
  throw new Error('Final Random selection must preserve coverage priority while giving structure and combined quality meaningful weight');
}
const combinedSelectionScore=(need,gain,structure,quality)=>(need&&gain?1000000+gain*1000:0)+structure*100+quality;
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
 'rotationPrimaryCountsForGame','weightsForGame','weightedPick','balancedWeightedPick',
 'selectBalancedStructureGames','createRandomBatchRotation','recordRandomBatchRotation',
 'randomStructureBalanceScore','recordSelectedRotationCoverage','searchProfile',
 'scenarioCoverage','formKey','makeRandomCandidate','simulateRandomScenarios','randomTripleScheduledForRound','interleaveRandomTripleForms','generateBestRandom'
];
const integrationSetup = [
 "function priceUnit(gameCount){if(gameCount===13)return 10;if(gameCount===14)return 5;if(gameCount===15)return 2;if(gameCount===17)return 1;if(gameCount===20)return 0.05;return 1;}",
 "const OUT=['1','X','2'];",
 "let forms=[],oddsData={},activeObjective='coverage',activeLevel='fast';",
  "this.setDiagnosticOddsData=d=>{oddsData=d;};",
 "const smartBaseFor=()=> '';",
 "const fa=v=>String(v);",
 "const $=id=>({value:id==='searchLevel'?activeLevel:id==='bestObjective'?activeObjective:'',textContent:''});",
 "const yieldToUI=async()=>{};",
 "const snapGames=f=>f.gameSnapshot||[];",
 "const makeForm=(method,picks,ag)=>({method,picks,gameSnapshot:ag.map(g=>({...g,allowed:[...g.allowed]}))});",
 "const price=f=>Object.values(f.picks).reduce((p,picks)=>p*picks.length,1)*10;",
 "this.diagnosticPrice=price;",
 "this.diagnosticFormKey=formKey;",
 "this.runRandomDiagnostic=async(seed,count=200,objective='coverage',level='fast',fixture='balanced')=>{activeObjective=objective;activeLevel=level;const makeRng=seed=>{let state=seed>>>0;return ()=>{state=(state+0x6D2B79F5)>>>0;let t=state;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;};};const rng=makeRng(seed);Math.random=rng;const probs=Array.from({length:13},(_,i)=>fixture==='balanced'?[40,30,30]:fixture==='favorites'?([[70,20,10],[62,23,15],[55,25,20],[48,30,22],[38,32,30]][i%5]):([[74,16,10],[35,33,32],[14,24,62],[58,27,15],[33,34,33]][i%5]));const games=Array.from({length:13},(_,index)=>({index,home:'Home '+index,away:'Away '+index,allowed:['1','X','2'],locked:false,fixedPick:'1',personalPicks:[],smartBase:''}));oddsData=Object.fromEntries(probs.map((p,i)=>[i,{prob:{'1':p[0],X:p[1],'2':p[2]}}]));const profile=searchProfile(level);const scenarios=await simulateRandomScenarios(games,{'1':50,X:30,'2':20},profile.scenarios,null);Math.random=makeRng(seed);const result=await generateBestRandom(games,count,3840,3840,{'1':50,X:30,'2':20},0,[],null);const cleanPerScenario=scenarios.map(sc=>result.made.filter(f=>games.every(g=>(f.picks[g.index]||[]).includes(sc[g.index]))).length).sort((a,b)=>a-b);const quantile=q=>cleanPerScenario[Math.min(cleanPerScenario.length-1,Math.floor((cleanPerScenario.length-1)*q))]||0;return {keys:result.made.map(formKey),count:result.made.length,stats:result.stats,sizes:result.made.map(f=>Object.values(f.picks).map(p=>p.length)),metrics:{coverage:result.made.reduce((n,f)=>n+(f.simCoverage||0),0)/Math.max(1,result.made.length),probability:result.made.reduce((n,f)=>n+(f.probabilityLog||0),0)/Math.max(1,result.made.length),expectedCleanForms:cleanPerScenario.reduce((a,b)=>a+b,0)/Math.max(1,cleanPerScenario.length),p10CleanForms:quantile(.10),medianCleanForms:quantile(.50),p90CleanForms:quantile(.90),zeroCleanScenarioRate:cleanPerScenario.filter(n=>n===0).length/Math.max(1,cleanPerScenario.length)}};};"
].join('\n');
function buildRandomDiagnosticSandbox(useExpandedPool=false) { const code=randomFnNames.map(name=>{let fn=extractRandomFn(name);if(useExpandedPool&&name==='generateBestRandom')fn=fn.replace('poolSize=profile.pool','poolSize=Math.min(900,Math.max(profile.pool,Math.ceil(count*1.5)))');return fn;}).join('\n')+'\n'+integrationSetup; const sandbox={};vm.createContext(sandbox);vm.runInContext(code,sandbox);return sandbox; }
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
 // End-to-end exact target-price generation: never substitute an unrequested price.
 const targetSandbox=buildRandomDiagnosticSandbox();
 const targetGames=Array.from({length:13},(_,index)=>({index,home:'Target Home '+index,away:'Target Away '+index,allowed:['1','X','2'],locked:false,fixedPick:'1',personalPicks:[],smartBase:''}));
 targetSandbox.setDiagnosticOddsData(Object.fromEntries(targetGames.map(g=>[g.index,{prob:{'1':50,X:30,'2':20}}])));
 const requestedTargets=[3840,5760];
 const targetBatch=await targetSandbox.generateBestRandom(targetGames,30,3840,5760,{'1':50,X:30,'2':20},0,[],{targetPrices:requestedTargets});
 const targetCosts=targetBatch.made.map(f=>targetSandbox.diagnosticPrice(f));
 if(targetBatch.made.length!==30)throw new Error('Target-price mode should produce 30 unique forms when candidate supply allows; got '+targetBatch.made.length);
 if(new Set(targetBatch.made.map(f=>targetSandbox.diagnosticFormKey(f))).size!==targetBatch.made.length)throw new Error('Target-price mode produced duplicate forms');
 if(targetCosts.some(cost=>!requestedTargets.includes(cost)))throw new Error('Target-price mode substituted an unrequested price: '+targetCosts.join(','));
 if(new Set(targetCosts).size!==requestedTargets.length)throw new Error('Quality-weighted target-price mode failed to allocate forms to every buildable requested price: '+[...new Set(targetCosts)].join(','));
 console.log('PASS: end-to-end target-price mode returns 30 unique forms across all buildable requested prices ('+[...new Set(targetCosts)].join(', ')+').');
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
 // Compare all search levels across three market-risk profiles, five seeds, and realistic 300-form batches.
 const riskProfileRuns={};
 for(const fixture of ['balanced','favorites','mixed-risk']){
  riskProfileRuns[fixture]={};
  for(const level of ['fast','precise','max']){
   const samples=[];
   for(const seed of [198,299,401,502,603]){
    const r=await randomDiagnosticSandbox.runRandomDiagnostic(seed,300,'coverage',level,fixture);
    if(r.count!==300||new Set(r.keys).size!==300)throw new Error(fixture+'/'+level+' failed to return 300 unique forms');
    samples.push({expectedCleanForms:r.metrics.expectedCleanForms,p10:r.metrics.p10CleanForms,median:r.metrics.medianCleanForms,p90:r.metrics.p90CleanForms,zeroCleanRate:r.metrics.zeroCleanScenarioRate,coverage:r.metrics.coverage,elapsedMs:r.stats.elapsedMs});
   }
   const avg=k=>samples.reduce((n,x)=>n+x[k],0)/samples.length;
   riskProfileRuns[fixture][level]={expectedCleanForms:+avg('expectedCleanForms').toFixed(4),p10:+avg('p10').toFixed(2),median:+avg('median').toFixed(2),p90:+avg('p90').toFixed(2),zeroCleanRate:+avg('zeroCleanRate').toFixed(4),coverage:+avg('coverage').toFixed(8),elapsedMs:+avg('elapsedMs').toFixed(1)};
  }
 }
 const expanded=await buildRandomDiagnosticSandbox(true).runRandomDiagnostic(197,300);
 if(expanded.count!==300||new Set(expanded.keys).size!==300||expanded.stats.candidates<450||expanded.stats.reserve<150)throw new Error('450-candidate comparison mode failed to produce 300 unique forms and 150 reserve candidates');

 // Compare 300 vs 450 candidate pools on identical seeds and all risk profiles.
 const poolSizeEvaluation={};
 for(const fixture of ['balanced','favorites','mixed-risk']){
  const paired=[];
  for(const seed of [198,299,401,502,603,704,805,906,1007,1108]){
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
 console.log('CANDIDATE-POOL EVALUATION (paired seeds; 300 output forms; ten seeds per profile): '+JSON.stringify(poolSizeEvaluation));
 const programModeSandbox=buildRandomDiagnosticSandbox();
 programModeSandbox.setDiagnosticOddsData({0:{programPick:'1',odds:{'1':1.4,X:3.2,'2':5.1},prob:{'1':60,X:25,'2':15}}});
 const quotaGames=Array.from({length:13},(_,index)=>({index,home:'H'+index,away:'A'+index,allowed:['1','X','2'],locked:false,fixedPick:'1',personalPicks:[],smartBase:''}));
 const quotaBatch=await programModeSandbox.generateBestRandom(quotaGames,200,3840,3840,{'1':50,X:30,'2':20},0,[],{mode:'program',enabled:true,threshold:1.5});
 const lowOddsPresence=quotaBatch.made.filter(f=>(f.picks[0]||[]).includes('1')).length;
 if(quotaBatch.made.length!==200||lowOddsPresence!==200)throw new Error('End-to-end program-only batch must include the low-odds program pick in all 200 forms; got '+lowOddsPresence);
 const quotaBatch300=await programModeSandbox.generateBestRandom(quotaGames,300,3840,3840,{'1':50,X:30,'2':20},0,[],{mode:'program',enabled:true,threshold:1.5});
 const lowOddsPresence300=quotaBatch300.made.filter(f=>(f.picks[0]||[]).includes('1')).length;
 if(quotaBatch300.made.length!==300||lowOddsPresence300!==300)throw new Error('End-to-end program-only batch must include the low-odds program pick in all 300 forms; got '+lowOddsPresence300);
 const personalGames=quotaGames.map((g,i)=>({...g,personalPicks:i===0?['X']:[]}));
 const personalBatch=await programModeSandbox.generateBestRandom(personalGames,200,3840,3840,{'1':50,X:30,'2':20},0,[],{mode:'personal',enabled:true,threshold:1.5});
 if(personalBatch.made.length!==200||personalBatch.made.some(f=>!(f.picks[0]||[]).includes('X')))throw new Error('Personal-only generation must preserve the selected personal outcome in every form');
 const combinedBatch=await programModeSandbox.generateBestRandom(personalGames,200,3840,3840,{'1':50,X:30,'2':20},0,[],{mode:'combined',enabled:true,threshold:1.5});
 if(combinedBatch.made.length!==200||combinedBatch.made.some(f=>!(f.picks[0]||[]).includes('X')||!(f.picks[0]||[]).includes('1')))throw new Error('Combined generation must preserve the selected personal outcome and mandatory low-odds program pick in every form');
 console.log('PASS: personal-only and combined 200-form batches preserve the personal selection in every form.');
 console.log('PASS: end-to-end program-only generation preserves the mandatory low-odds program pick ('+lowOddsPresence+'/200 and '+lowOddsPresence300+'/300).');
 const metric=v=>Number.isFinite(v)?v.toFixed(6):'n/a';
 console.log('PASS: end-to-end Random restored to #195 pool; seeded replay; 300 unique forms; each has 5 singles, 7 doubles, 1 triple; candidate pool exactly 300.');
 console.log('POOL COMPARISON (same seed, synthetic 13-game fixture): 300 candidates => avg coverage '+metric(d.metrics.coverage)+', avg probability '+metric(d.metrics.probability)+'; 450 candidates => avg coverage '+metric(expanded.metrics.coverage)+', avg probability '+metric(expanded.metrics.probability)+'.');
 console.log('RISK-PROFILE EVALUATION (3 market profiles x 3 search levels x 5 seeds; 300 forms each; expected clean-form counts are simulation estimates): '+JSON.stringify(riskProfileRuns));
 console.log('OBJECTIVE COMPARISON (synthetic 13-game fixture, 200 forms each): '+JSON.stringify(objectiveRuns));
})().catch(e=>{console.error(e);process.exitCode=1;});

console.log(
  'PASS: inline JavaScript syntax; price-plan tests for 15 singles, 10 singles + 5 doubles, and locked games.'
);

// Trigger CI for the latest Random repair cost and diversification assertions.


// سه حالت مستقل؛ ضریب نباید سهمیه یا وزن گردش را تعیین کند
const modeSandbox = {
  OUT: ['1','X','2'],
  oddsData: {0:{programPick:'1',prob:{'1':60,X:25,'2':15},odds:{'1':1.4,X:3.2,'2':5.1}}},
  smartBaseFor: () => '',
  personalPicksForGame: g => Array.isArray(g.personalPicks) ? ['1','X','2'].filter(v=>g.personalPicks.includes(v)) : []
};
vm.createContext(modeSandbox);
const modeSource = [
  extractRandomFn('personalPicksForGame'),
  extractRandomFn('requiredPicksForRandom'),
  extractRandomFn('baseWeightsForGame')
].join('\n') +
';this.requiredPicksForRandom=requiredPicksForRandom;this.baseWeightsForGame=baseWeightsForGame;';
vm.runInContext(modeSource, modeSandbox);
const modeGame={index:0,allowed:['1','X','2'],personalPicks:['X'],locked:false};
const programRequired=modeSandbox.requiredPicksForRandom(modeGame,{mode:'program'});
const personalRequired=modeSandbox.requiredPicksForRandom(modeGame,{mode:'personal'});
const combinedRequired=modeSandbox.requiredPicksForRandom(modeGame,{mode:'combined'});
if(JSON.stringify(programRequired)!==JSON.stringify(['1','X']))throw new Error('Program mode must preserve both program and personal picks in every form');
if(JSON.stringify(personalRequired)!==JSON.stringify(['1','X']))throw new Error('Personal mode must preserve both program and personal picks in every form');
if(JSON.stringify(combinedRequired)!==JSON.stringify(['1','X']))throw new Error('Combined mode must preserve both program and personal picks');
for(const pick of ['1','X','2']){
 const odds={'1':4.2,X:4.2,'2':4.2};odds[pick]=1.45;
 modeSandbox.oddsData={0:{programPick:pick,odds,prob:{'1':60,X:25,'2':15}}};
 const required=modeSandbox.requiredPicksForRandom(modeGame,{mode:'program'});
 if(!required.includes(pick)||!required.includes('X'))throw new Error('Program pick '+pick+' and personal X must both be mandatory regardless of odds');
 const combined=modeSandbox.requiredPicksForRandom(modeGame,{mode:'combined'});
 if(!combined.includes(pick)||!combined.includes('X'))throw new Error('Combined mode must preserve personal X and mandatory program pick '+pick);
}
// حتی ضریب بالاتر از ۱٫۵۰ هم نباید انتخاب اصلی برنامه را حذف کند.
modeSandbox.oddsData={0:{programPick:'2',prob:{'1':50,X:30,'2':20},odds:{'1':5.5,X:4.1,'2':3.8}}};
for(const mode of ['program','personal','combined']){
 const required=modeSandbox.requiredPicksForRandom(modeGame,{mode});
 if(JSON.stringify(required)!==JSON.stringify(['X','2']))throw new Error('High-odds program pick 2 and personal X must remain mandatory in '+mode+' mode');
}
modeSandbox.oddsData={0:{programPick:'1',prob:{'1':60,X:25,'2':15},odds:{'1':1.4,X:3.2,'2':5.1}}};
const programWeights=modeSandbox.baseWeightsForGame(modeGame,{'1':45,X:30,'2':25},{mode:'program'});
const personalWeights=modeSandbox.baseWeightsForGame(modeGame,{'1':45,X:30,'2':25},{mode:'personal'});
const combinedWeights=modeSandbox.baseWeightsForGame(modeGame,{'1':45,X:30,'2':25},{mode:'combined'});
const OUTCOME_NEUTRAL=w=>Math.abs(w['1']-w.X)<1e-9&&Math.abs(w.X-w['2'])<1e-9;
if(OUTCOME_NEUTRAL(programWeights)!==true)throw new Error('Program-mode rotation weights must be equal across allowed outcomes and independent of odds');
if(OUTCOME_NEUTRAL(personalWeights)!==true)throw new Error('Personal-mode rotation weights must remain neutral and independent of odds');
if(OUTCOME_NEUTRAL(combinedWeights)!==true)throw new Error('Combined-mode rotation weights must remain neutral and independent of odds');
const quotaSandbox={OUT:['1','X','2'],oddsData:modeSandbox.oddsData};
vm.createContext(quotaSandbox);
vm.runInContext(extractRandomFn('createRandomBatchRotation')+';this.createRandomBatchRotation=createRandomBatchRotation;',quotaSandbox);
const quotaState=quotaSandbox.createRandomBatchRotation([modeGame],200,{mode:'program'});
if(quotaState[0].minimumCoverage!==0)throw new Error('Outcome-specific presence floors should replace the old equal 12% floor');
if(quotaState[0].minimumByOutcome['1']!==200||quotaState[0].minimumByOutcome.X!==200||quotaState[0].minimumByOutcome['2']!==24)throw new Error('Program and personal picks must be mandatory while optional outcome coverage uses a neutral floor independent of odds');
if(quotaState[0].maximumByOutcome['1']!==undefined||quotaState[0].maximumByOutcome.X!==undefined||quotaState[0].maximumByOutcome['2']!==undefined)throw new Error('Mandatory program pick must not receive a 35% cap');
for(const pick of ['1','X','2']){
 const odds={'1':4.2,X:4.2,'2':4.2};odds[pick]=1.45;
 quotaSandbox.oddsData={0:{programPick:pick,odds,prob:{'1':60,X:25,'2':15}}};
 for(const mode of ['program','personal','combined']){
  const state=quotaSandbox.createRandomBatchRotation([modeGame],200,{mode,threshold:1.5});
  if(state[0].minimumByOutcome[pick]!==200||state[0].minimumByOutcome.X!==200)throw new Error(mode+' rotation must set 100% presence floors for program pick '+pick+' and personal X');
  if(state[0].maximumByOutcome[pick]!==undefined)throw new Error(mode+' rotation must not cap mandatory program pick '+pick);
 }
}
quotaSandbox.oddsData=modeSandbox.oddsData;
console.log('PASS: all Random modes preserve program and personal picks in every form; 60/40 weighting applies only to added outcomes.');


// انتخاب برنامه و نظر شخصی در آزمون سرتاسری بالاتر بررسی می‌شوند؛ اینجا فقط نبود سهمیه‌بندی ضریب تأیید می‌شود.
console.log('PASS: no odds-based quota or cap is applied to additional outcomes.');

// وقتی میزبان محتمل‌تر است، سهم حضور ۱ باید از X بیشتر و X از ۲ بیشتر باشد.
const rankedSandbox={OUT:['1','X','2'],oddsData:{0:{prob:{'1':60,X:25,'2':15},odds:{'1':1.55,X:3.2,'2':5.4}}}};
vm.createContext(rankedSandbox);
vm.runInContext(extractRandomFn('createRandomBatchRotation')+';this.createRandomBatchRotation=createRandomBatchRotation;',rankedSandbox);
const rankedState=rankedSandbox.createRandomBatchRotation([{index:0,allowed:['1','X','2'],locked:false}],300,{mode:'program'});
const targets=rankedState[0].minimumByOutcome;
if(!(targets['1']===targets.X&&targets.X===targets['2']))throw new Error('Optional outcome coverage floors must be equal and independent of market probability: '+JSON.stringify(targets));
console.log('PASS: optional outcome presence floors are neutral and independent of odds.');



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
console.log('PASS: coverage report includes actual 1/X/2 counts, structure percentages and completeness without odds-based quotas.');

// دابل/تریپل باید روی مسابقات پرریسک‌تر متمرکز شود، نه صرفاً به ترتیب فهرست.
const riskSandbox={
  OUT:['1','X','2'],
  requiredPicksForRandom:()=>[],
  baseWeightsForGame:g=>g.index===0?{'1':34,X:33,'2':33}:({'1':90,X:5,'2':5}),
  weightsForGame:()=>({'1':90,X:5,'2':5}),
  balancedWeightedPick:pool=>pool[0],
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
if (!html.includes('class="form form-ticket ${formCardClass(f)} ') || !html.includes("snapGames(f).length===13?'ticket-13':''")) throw new Error('Rendered form cards must retain status classes and enlarge 13-match cards');
if (!source.includes("function pickVisualClass(f,g,v){const result=actualResults[g.index]")) throw new Error('Individual outcome color evaluation helper is missing');
const pickColorStart = source.indexOf('function pickVisualClass(f,g,v){');
const pickColorEnd = source.indexOf('\nfunction renderForms()', pickColorStart);
if (pickColorStart < 0 || pickColorEnd < 0) throw new Error('Individual outcome color helper boundaries are missing');
const pickColorSandbox = { actualResults: {0:'2',1:'X'}, valid: value => ['1','X','2'].includes(value) };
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
    0: { programPick: '1', odds: { '1': 1.20 } },
    1: { programPick: '2', odds: { '1': 4.80, '2': 5.20 } }
  },
  selectBalancedStructureGames: () => [],
  baseWeightsForGame: () => ({ '1': 80, X: 15, '2': 5 }),
  weightsForGame: () => ({ '1': 80, X: 15, '2': 5 }),
  balancedWeightedPick: pool => pool[0],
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
const personalPlan = [{ doubles: 0, triples: 2, cost: 4 }];
for (let i = 0; i < 300; i++) {
  const personalForm = personalSandbox.makeRandomCandidate(
    personalGames, personalPlan,
    { '1': 80, X: 15, '2': 5 }, i,
    { mode: 'personal', threshold: 1.5 }
  );
  if (!personalForm ||
      !['1', 'X', '2'].every(v => personalForm.picks[0].includes(v)) ||
      !['1', 'X', '2'].every(v => personalForm.picks[1].includes(v))) {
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
if (!html.includes('<b>نظر برنامه:</b> ${recommendation.pick}')) throw new Error('Compact program recommendation must remain');
// Dynamic help text must explain the active generation basis, especially personal-only mode.

if (!html.includes('id="randomOpinionHelpTitle"') || !html.includes('function updateRandomOpinionHelp()')) throw new Error('Mode-specific Random explanation is missing');
if (!html.includes('هر گزینه‌ای که در «نظر شخصی» برای یک مسابقه تیک بزنی، باید در تمام فرم‌های تولیدشده حضور داشته باشد')) throw new Error('Personal mode explanation must state mandatory picks in every form');
if (!html.includes('رندوم می‌تواند گزینه‌های دیگر را اضافه کند و آن مسابقه را دوبل یا تریپل بسازد')) throw new Error('Personal mode explanation must describe random double/triple expansion');
if (!html.includes("updateRandomOpinionHelp();updateSearchInfo();")) throw new Error('Mode-specific explanation must initialize and refresh on mode change');


// Structured export must retain all forms and analysis metadata for review.
const exportStart=source.indexOf('function buildFormsExportPayload(){');
const exportEnd=source.indexOf('\nfunction exportForms()',exportStart);
if(exportStart<0||exportEnd<0)throw new Error('Structured forms export helper not found');
const exportSandbox={
  games:[
    {home:'Home A',away:'Away A',league:'League A',locked:true,personalPicks:['1'],voided:false},
    {home:'Home B',away:'Away B',league:'League B',locked:false,personalPicks:['X'],voided:false},
    {home:'Home C',away:'Away C',league:'League C',locked:false,personalPicks:[],voided:true}
  ],
  forms:[
    {id:'f1',method:'Random',locked:true,activeIndices:[0,1,2],picks:{0:['1'],1:['X','2'],2:['1','X','2']},qualityScore:0.87},
    {id:'f2',method:'Random',locked:false,activeIndices:[0,1,2],picks:{0:['X','2'],1:['1'],2:['2']}}
  ],
  archivedForms:[],
  formSnapshots:{},
  radikalBatches:[],
  actualResults:{0:'1',1:'X'},
  indices:f=>f.activeIndices,
  snapGames:f=>f.activeIndices.map(index=>({index,home:'Snapshot '+index,away:'Opponent '+index})),
  valid:v=>['1','X','2'].includes(v),
  price:f=>f.id==='f1'?60:20
};
vm.createContext(exportSandbox);
vm.runInContext(source.slice(exportStart,exportEnd)+';this.buildFormsExportPayload=buildFormsExportPayload;',exportSandbox);
const exported=exportSandbox.buildFormsExportPayload();
if(exported.schema!=='neshaat90.forms-export'||exported.schemaVersion!==2)throw new Error('Forms export schema/version missing');
if(exported.forms.length!==2||exported.summary.formCount!==2)throw new Error('Structured export must include every generated form');
const exportedFirst=exported.forms[0];
if(exportedFirst.price!==60||exportedFirst.tickCounts.singles!==1||exportedFirst.tickCounts.doubles!==1||exportedFirst.tickCounts.triples!==1)throw new Error('Export must include calculated price and single/double/triple counts');
if(!exportedFirst.locked||!exportedFirst.matchDetails[0].personalSelectionPresent||exportedFirst.matchDetails[1].selectedOutcomes.join(',')!=='X,2')throw new Error('Export must preserve lock, personal selection and per-match outcomes');
if(exportedFirst.matchDetails[2].isVoided!==true||exportedFirst.matchDetails[0].actualResult!=='1')throw new Error('Export must include void status and actual results');

// Feature validation workflow trigger.

// Trigger shared-price regression validation.

// Re-run after wiring shared price helper into diagnostic VM.

// Trigger exact target-price regression tests.


// Regression: every program pick and personal pick must survive all 300 generated forms.
{
  const requiredStart=source.indexOf('function personalPicksForGame(');
  const requiredEnd=source.indexOf('\nfunction baseWeightsForGame(',requiredStart);
  const baseStart=requiredEnd;
  const baseEnd=source.indexOf('\nfunction rotationCountsForGame(',baseStart);
  const candidateStart=source.indexOf('function makeRandomCandidate(');
  const candidateEnd=source.indexOf('\nfunction randomMaxPrice(',candidateStart);
  if(requiredStart<0||requiredEnd<0||baseStart<0||baseEnd<0||candidateStart<0||candidateEnd<0){
    throw new Error('Mandatory program/personal pick regression helpers are missing');
  }
  const mandatorySandbox={
    OUT:['1','X','2'],
    oddsData:{},
    personalPicksForGame:null,
    selectBalancedStructureGames:()=>[],
    weightsForGame:g=>({'1':1,X:1,'2':1}),
    balancedWeightedPick:pool=>pool[0],
    makeForm:(method,picks)=>({method,picks}),
    price:form=>Object.values(form.picks).reduce((total,picks)=>total*picks.length,2)
  };
  vm.createContext(mandatorySandbox);
  vm.runInContext(
    source.slice(requiredStart,requiredEnd)+'\n'+
    source.slice(baseStart,baseEnd)+'\n'+
    source.slice(candidateStart,candidateEnd)+
    '\nthis.makeRandomCandidate=makeRandomCandidate;',
    mandatorySandbox
  );
  for(const programPick of ['1','X','2']){
    mandatorySandbox.oddsData={0:{programPick}};
    const games=Array.from({length:15},(_,index)=>({
      index,allowed:['1','X','2'],locked:false,
      personalPicks:index===0?['X']:[]
    }));
    const required=mandatorySandbox.requiredPicksForRandom(games[0]);
    const expected=['1','X','2'].filter(v=>v===programPick||v==='X');
    if(JSON.stringify(required)!==JSON.stringify(expected)){
      throw new Error('Required picks mismatch for program '+programPick+': '+JSON.stringify(required));
    }
    const plan=programPick==='X'
      ?{doubles:0,triples:0,cost:2}
      :{doubles:1,triples:0,cost:4};
    for(let n=0;n<300;n++){
      const form=mandatorySandbox.makeRandomCandidate(
        games,[plan],{'1':33.33,X:33.34,'2':33.33},n
      );
      const picks=form?.picks?.[0]||[];
      if(!form||!picks.includes(programPick)||!picks.includes('X')){
        throw new Error('Program pick '+programPick+' or personal X was lost in form '+(n+1));
      }
    }
  }
  console.log('PASS: program picks 1/X/2 and personal X are retained in every one of 300 forms for each program-pick case.');
}


// Regression: triple placement is distributed across the complete 300-form batch.
{
  const scheduleStart = source.indexOf('function randomTripleScheduledForRound(');
  const scheduleEnd = source.indexOf('\nasync function generateBestRandom(', scheduleStart);
  if (scheduleStart < 0 || scheduleEnd < 0) {
    throw new Error('Random triple distribution scheduler is missing');
  }
  const scheduleSandbox = {};
  vm.createContext(scheduleSandbox);
  vm.runInContext(
    source.slice(scheduleStart, scheduleEnd) +
    '\nthis.randomTripleScheduledForRound = randomTripleScheduledForRound;',
    scheduleSandbox
  );
  const triplePositions = [];
  for (let round = 0; round < 300; round++) {
    if (scheduleSandbox.randomTripleScheduledForRound(0.10, round)) {
      triplePositions.push(round);
    }
  }
  if (triplePositions.length !== 30) {
    throw new Error('A 10% triple share must schedule exactly 30 of 300 forms');
  }
  for (let block = 0; block < 30; block++) {
    if (triplePositions[block] !== block * 10 + 9) {
      throw new Error('Triple positions must be evenly distributed, not grouped at the end');
    }
  }
  console.log('PASS: 30 triple placements are evenly distributed across 300 forms.');
}


// Regression: triple scheduling is staggered between matches, not synchronized.
{
  const scheduleStart = source.indexOf('function randomTripleScheduledForRound(');
  const scheduleEnd = source.indexOf('\nasync function generateBestRandom(', scheduleStart);
  const scheduleSandbox = {};
  vm.createContext(scheduleSandbox);
  vm.runInContext(
    source.slice(scheduleStart, scheduleEnd) +
    '\nthis.randomTripleScheduledForRound = randomTripleScheduledForRound;',
    scheduleSandbox
  );
  const gameCount = 13, rounds = 300;
  const counts = Array(gameCount).fill(0);
  for (let round = 0; round < rounds; round++) {
    let scheduledThisRound = 0, phase = 0;
    for (let game = 0; game < gameCount; game++) {
      const rate = 1 / gameCount;
      const isScheduled = scheduleSandbox.randomTripleScheduledForRound(rate, round, phase);
      if (isScheduled) {
        counts[game]++;
        scheduledThisRound++;
      }
      phase += rate;
    }
    if (scheduledThisRound !== 1) {
      throw new Error('With one triple per form, exactly one match must be scheduled for a triple in each round');
    }
  }
  if (Math.max(...counts) - Math.min(...counts) > 1) {
    throw new Error('Triple placements must remain balanced across all 13 matches: ' + counts.join(','));
  }
  console.log('PASS: triple schedule is staggered across matches and evenly distributed over 300 forms.');
}


// Regression: selected triple forms are interleaved through the full batch, not appended at the end.
{
  const scheduleStart = source.indexOf('function randomTripleScheduledForRound(');
  const interleaveStart = source.indexOf('function interleaveRandomTripleForms(', scheduleStart);
  const interleaveEnd = source.indexOf('\nasync function generateBestRandom(', interleaveStart);
  if (scheduleStart < 0 || interleaveStart < 0 || interleaveEnd < 0) {
    throw new Error('Random triple interleaving helper is missing');
  }
  const scheduleSandbox = {};
  vm.createContext(scheduleSandbox);
  vm.runInContext(
    source.slice(scheduleStart, interleaveEnd) +
    '\nthis.interleaveRandomTripleForms = interleaveRandomTripleForms;',
    scheduleSandbox
  );
  const games = [{ index: 0, locked: false }];
  const grouped = Array.from({ length: 300 }, (_, i) => ({
    picks: { 0: i < 30 ? ['1','X','2'] : ['1','X'] },
    rankScore: 300 - i
  }));
  const spread = scheduleSandbox.interleaveRandomTripleForms(grouped, games);
  const positions = spread.map((form, i) => (form.picks[0].length === 3 ? i : -1)).filter(i => i >= 0);
  if (positions.length !== 30) throw new Error('Interleaving must preserve all 30 selected triple forms');
  for (let i = 0; i < 30; i++) {
    if (positions[i] !== i * 10 + 9) {
      throw new Error('The 30 triples must be spaced across all 300 forms, not grouped at the end');
    }
  }

  const multiGames = Array.from({ length: 13 }, (_, index) => ({ index, locked: false }));
  const counts = Array.from({ length: 13 }, (_, index) => index < 4 ? 24 : 23);
  const groupedMulti = [];
  for (let game = 0; game < 13; game++) {
    for (let n = 0; n < counts[game]; n++) {
      const picks = Object.fromEntries(multiGames.map(g => [g.index, g.index === game ? ['1','X','2'] : ['1','X']]));
      groupedMulti.push({ picks, rankScore: groupedMulti.length });
    }
  }
  const interleavedMulti = scheduleSandbox.interleaveRandomTripleForms(groupedMulti, multiGames);
  for (let round = 0; round < interleavedMulti.length; round++) {
    const tripleGames = multiGames.filter(g => (interleavedMulti[round].picks[g.index] || []).length === 3);
    if (tripleGames.length !== 1) {
      throw new Error('One-triple-per-form batch must be interleaved with exactly one triple in each form');
    }
  }
  console.log('PASS: selected triples are interleaved across 300 forms while preserving all forms and match balance.');
}
