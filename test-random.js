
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

console.log(
  'PASS: inline JavaScript syntax; price-plan tests for 15 singles, 10 singles + 5 doubles, and locked games.'
);
