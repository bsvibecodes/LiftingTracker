// Nutrition planner logic: cut / maintain / bulk. Units: lb, inches, years.
const Planner = (() => {
const ACTIVITY = {
  sedentary: { label: 'Sedentary (little exercise)', factor: 1.2,   fatPct: 0.30 },
  light:     { label: 'Light (1-3 days/week)',       factor: 1.375, fatPct: 0.28 },
  moderate:  { label: 'Moderate (3-5 days/week)',    factor: 1.55,  fatPct: 0.25 },
  high:      { label: 'Highly active (6-7 days/week)', factor: 1.725, fatPct: 0.20 },
  athlete:   { label: 'Very high (physical job + training)', factor: 1.9, fatPct: 0.20 },
};

const MAX_CUT = 0.015;   // fraction of bodyweight per week
const MAX_BULK = 0.005;  // assumption: not part of the original spec
const KCAL_PER_LB = 3500;
const MIN_KCAL = { male: 1500, female: 1200 };
const MIN_FAT_PER_LB = 0.25;
const PROTEIN_PER_LB = { cut: 0.95, maintain: 0.85, bulk: 0.85 };

function tdee({ weight, heightIn, age, sex, activity, maintenance }) {
  if (maintenance) return maintenance; // accepted number learned from the person's own logs
  const bmr = 10 * weight * 0.45359237 + 6.25 * heightIn * 2.54 - 5 * age + (sex === 'male' ? 5 : -161);
  return Math.round(bmr * ACTIVITY[activity].factor);
}

// Smallest and largest allowed week counts for a goal.
function weekLimits(mode, user, target) {
  if (mode === 'maintain') return null;
  const change = mode === 'cut' ? user.weight - target : target - user.weight;
  if (!(change > 0)) return { error: mode === 'cut' ? 'Target must be below current weight' : 'Target must be above current weight' };
  let perWeek = user.weight * (mode === 'cut' ? MAX_CUT : MAX_BULK);
  if (mode === 'cut') {
    const room = tdee(user) - MIN_KCAL[user.sex];
    if (room <= 0) return { error: 'Maintenance is too close to the calorie minimum to cut; raise activity instead' };
    perWeek = Math.min(perWeek, (room * 7) / KCAL_PER_LB);
  }
  return { min: Math.ceil(change / perWeek - 1e-9), max: 104 };
}

function calories(mode, user, target, weeks) {
  const base = tdee(user);
  if (mode === 'maintain') return { calories: base, weeks: null };
  const lim = weekLimits(mode, user, target);
  if (lim.error) return { error: lim.error };
  const w = Math.max(Math.round(weeks) || lim.min, lim.min);
  const daily = (Math.abs(user.weight - target) / w) * KCAL_PER_LB / 7;
  return { calories: Math.round(mode === 'cut' ? base + -daily : base + daily), weeks: w, minWeeks: lim.min };
}

// Recommended macros. Protein is set first and never reduced.
function starterMacros(mode, user, kcal) {
  const p = Math.round(user.weight * PROTEIN_PER_LB[mode]);
  const minFat = Math.round(user.weight * MIN_FAT_PER_LB);
  let f = Math.max(Math.round((kcal * ACTIVITY[user.activity].fatPct) / 9), minFat);
  f = Math.min(f, Math.floor((kcal - 4 * p) / 9));
  // nudge fat by up to 3 g so whole-number macros add up to the calories exactly
  const rem = (x) => (((kcal - 4 * p - 9 * x) % 4) + 4) % 4;
  for (const step of [0, 1, -1, 2, -2, 3, -3]) {
    if (rem(f + step) === 0 && 4 * p + 9 * (f + step) <= kcal) { f += step; break; }
  }
  return { protein: p, carbs: Math.floor((kcal - 4 * p - 9 * f) / 4), fat: f };
}

// User edits one macro; calories stay locked.
// Editing protein or fat rebalances carbs; editing carbs rebalances fat.
function editMacro(macros, key, value, kcal, weight) {
  const m = { ...macros };
  const v = Math.max(0, Math.round(Number(value) || 0));
  const floor = Math.max(0, Math.min(Math.round((weight || 0) * MIN_FAT_PER_LB), Math.floor((kcal - 4 * m.protein) / 9)));
  if (key === 'protein') {
    m.protein = Math.min(v, Math.floor(kcal / 4));
    m.fat = Math.min(m.fat, Math.floor((kcal - 4 * m.protein) / 9));
    m.carbs = Math.floor((kcal - 4 * m.protein - 9 * m.fat) / 4);
  } else if (key === 'fat') {
    m.fat = Math.max(floor, Math.min(v, Math.floor((kcal - 4 * m.protein) / 9)));
    m.carbs = Math.floor((kcal - 4 * m.protein - 9 * m.fat) / 4);
  } else if (key === 'carbs') {
    m.carbs = Math.min(v, Math.floor((kcal - 4 * m.protein - 9 * floor) / 4));
    m.fat = Math.floor((kcal - 4 * m.protein - 4 * m.carbs) / 9);
  }
  return m;
}

return {ACTIVITY, MIN_FAT_PER_LB, PROTEIN_PER_LB, tdee, weekLimits, calories, starterMacros, editMacro};
})();
