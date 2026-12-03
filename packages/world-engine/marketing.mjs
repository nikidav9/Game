/** Deterministic weekly simulation for the fictional coffee shop «Зерно». */
export const MARKETING_VERSION = 1;

export const AUDIENCES = Object.freeze(['students', 'office', 'neighbors']);
export const CHANNELS = Object.freeze(['social', 'search', 'local', 'seo']);
export const OFFERS = Object.freeze(['discount', 'combo', 'quality']);
export const RETENTION = Object.freeze(['none', 'loyalty', 'personal']);
export const STRATEGIES = Object.freeze(['balanced', 'growth', 'profit', 'experiment', 'recover']);

export const CHAPTERS = Object.freeze([
  { id: 1, title: 'Первые посетители', skills: ['Аудитория', 'Сегментация', 'Позиционирование'] },
  { id: 2, title: 'Рекламный кабинет', skills: ['CTR', 'CPC', 'CPM', 'CR', 'CPA'] },
  { id: 3, title: 'Выручка есть, прибыли нет', skills: ['ROAS', 'ROMI', 'Маржа', 'Точка безубыточности'] },
  { id: 4, title: 'Постоянные гости', skills: ['LTV', 'CAC', 'Retention'] },
  { id: 5, title: 'Конкуренция', skills: ['A/B-тестирование', 'Конкуренты', 'Насыщение'] },
  { id: 6, title: 'Масштабирование', skills: ['Прогнозирование', 'Риски', 'Квартальное планирование'] },
].map(({ skills, ...item }) => Object.freeze({ ...item, skills: Object.freeze(skills) })));

export const DEFAULT_MARKETING_CONFIG = Object.freeze({
  initialBudget: 50000,
  dailyBaseVisitors: 12,
  initialTrust: 70,
  averageCheck: 450,
  grossMargin: .60,
  weeklyOperatingCosts: 22000,
  dailyCapacity: 52,
  maximumWeeklyAdBudget: 50000,
  crisisAdBudget: 5000,
  seoDelay: 3,
});

const channelSettings = Object.freeze({
  social: { cpm: 210, saturation: 8500, ctr: .024, cr: .10 },
  search: { cpm: 540, saturation: 10000, ctr: .044, cr: .14 },
  local: { cpm: 360, saturation: 6500, ctr: .035, cr: .16 },
  seo: { cpm: 240, saturation: 10000, ctr: .05, cr: .10 },
});
const audienceFit = {
  students: { social: 1.18, search: .78, local: .8, seo: .92, discount: 1.32, combo: 1.19, quality: .69 },
  office: { social: .74, search: 1.21, local: 1.20, seo: 1.04, discount: .80, combo: 1.28, quality: 1.06 },
  neighbors: { social: .95, search: .98, local: 1.34, seo: 1.10, discount: .87, combo: 1.00, quality: 1.28 },
};
const offerSettings = {
  discount: { check: .81, margin: .51 },
  combo: { check: 1.09, margin: .57 },
  quality: { check: 1.07, margin: .63 },
};
const retentionSettings = {
  none: { repeat: .22, cost: 0, capacityBonus: 0 },
  loyalty: { repeat: .42, cost: 430, capacityBonus: 1 },
  personal: { repeat: .53, cost: 780, capacityBonus: 1 },
};

const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const money = n => Math.round(n);
const rounded = n => Math.round(n * 10000) / 10000;
const ratio = (a, b) => b > 0 ? rounded(a / b) : null;
const makeZeros = () => Object.fromEntries(CHANNELS.map(key => [key, 0]));
const knownConfigKeys = new Set(Object.keys(DEFAULT_MARKETING_CONFIG));

export function createMarketingConfig(overrides = {}) {
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) {
    throw new TypeError('Настройки симуляции должны быть объектом.');
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (!knownConfigKeys.has(key) || !Number.isSafeInteger(value) && key !== 'grossMargin' ||
        !Number.isFinite(value) || value < 0 || value > 1000000000) {
      throw new RangeError('Недопустимый параметр симуляции: ' + key);
    }
  }
  const config = { ...DEFAULT_MARKETING_CONFIG, ...overrides };
  if (config.grossMargin <= 0 || config.grossMargin > 1 || config.averageCheck < 1 ||
      config.dailyCapacity < 1 || config.initialTrust > 100 || config.seoDelay < 1 ||
      config.seoDelay > 48 || config.dailyBaseVisitors > config.dailyCapacity) {
    throw new RangeError('Несовместимые настройки экономики кофейни.');
  }
  return config;
}

export function initialWorld(overrides = {}) {
  const config = createMarketingConfig(overrides);
  return {
    engineVersion: MARKETING_VERSION, config, week: 0, budget: config.initialBudget,
    trust: config.initialTrust, visitors: config.dailyBaseVisitors, profit: 0,
    xp: 0, chapter: 1, stage: 1, status: 'active', history: [], progression: [],
    cash: 0, reputation: 26, returning: 0, awareness: 12, loyalGuests: 8,
    crisis: false, losingStreak: 0, profitableStreak: 0, channels: makeZeros(),
    creativeRuns: {}, seoQueue: [], ending: null, forecast: null,
    adLimit: Math.min(config.initialBudget, config.maximumWeeklyAdBudget),
  };
}

export function calculateMetrics({
  impressions = 0, clicks = 0, conversions = 0, spend = 0,
  adRevenue = 0, revenue = 0, acquisitionCosts = spend, newCustomers = conversions,
  adGrossProfit = 0, grossProfit = 0, operatingCosts = 0, retentionCosts = 0,
  grossMargin = DEFAULT_MARKETING_CONFIG.grossMargin, unitContribution = 0,
  retentionRate = 0, forecastVisits = 1,
} = {}) {
  return {
    ctr: ratio(clicks, impressions),
    cpc: ratio(spend, clicks),
    cpm: ratio(spend * 1000, impressions),
    cr: ratio(conversions, clicks),
    cpa: ratio(spend, conversions),
    roas: ratio(adRevenue, spend),
    romi: ratio(adGrossProfit - spend, spend),
    cac: ratio(acquisitionCosts, newCustomers),
    ltv: money(unitContribution * forecastVisits),
    retention: rounded(retentionRate),
    breakEvenRoas: ratio(1, grossMargin),
    breakEvenVisits: unitContribution > 0 ?
      Math.ceil((operatingCosts + spend + retentionCosts) / unitContribution) : null,
    adRevenue, revenue, adGrossProfit, grossProfit, operatingCosts, retentionCosts,
    profit: money(grossProfit - operatingCosts - spend - retentionCosts),
  };
}

export function saturatedImpressions(budget, saturation, cpm) {
  if (!(budget > 0) || !(saturation > 0) || !(cpm > 0)) return 0;
  // expm1 retains accuracy even when a test budget is tiny relative to saturation.
  return Math.round((saturation / cpm * 1000) * -Math.expm1(-budget / saturation));
}

function assertChoice(value, choices, label) {
  if (!choices.includes(value)) throw new RangeError('Недопустимый выбор: ' + label + '.');
}

function validateDecision(world, decision, config) {
  if (!decision || typeof decision !== 'object' || Array.isArray(decision)) {
    throw new TypeError('Для запуска недели укажите параметры решения.');
  }
  const { audience, channel, offer, budget, retention = 'none', strategy = 'balanced' } = decision;
  assertChoice(audience, AUDIENCES, 'аудитория');
  assertChoice(channel, CHANNELS, 'канал');
  assertChoice(offer, OFFERS, 'предложение');
  assertChoice(retention, RETENTION, 'удержание');
  assertChoice(strategy, STRATEGIES, 'стратегия');
  const limit = Math.min(world.budget, config.maximumWeeklyAdBudget,
    world.crisis ? config.crisisAdBudget : Number.MAX_SAFE_INTEGER);
  if (!Number.isSafeInteger(budget) || budget < 0 || budget > limit) {
    throw new RangeError('Расходы должны быть целым числом от 0 до ' + limit + ' ₽.');
  }
  return { audience, channel, offer, budget, retention, strategy };
}

function getBranch({ wasCrisis, crisis, test, retention, returning, conversions, spend, profit,
  saturationUsed, capacityLost }) {
  if (wasCrisis && !crisis) return 'recovery';
  if (crisis) return 'crisis';
  if (capacityLost > 5) return 'capacity';
  if (test) return 'experiment';
  if (saturationUsed > 1.1) return 'saturation';
  if (retention !== 'none' && returning >= Math.max(12, conversions * .45)) return 'retention';
  if (profit < 0 && spend > 0) return 'loss';
  if (profit >= 0) return 'sustainable';
  return 'learning';
}

const branchTitles = {
  recovery: 'Кофейня возвращается в строй',
  crisis: 'Антикризисный режим',
  capacity: 'Мы упёрлись во вместимость',
  experiment: 'Проверили две версии предложения',
  saturation: 'Аудитория насыщается',
  retention: 'Постоянные гости возвращаются',
  loss: 'Рост не привёл к прибыли',
  sustainable: 'Прибыльная неделя',
  learning: 'Обновлён отчёт кофейни',
};

function lessonFeedback(branch, data) {
  const rub = n => n.toLocaleString('ru-RU') + ' ₽';
  switch (branch) {
    case 'recovery': return 'Владелец вернул обычный лимит: осторожный бюджет и восстановление прибыли сработали. Следующий шаг — сравнить затраты на новых и постоянных гостей.';
    case 'crisis': return 'Владелец временно ограничил рекламные расходы. Сократи бюджет, подбери более подходящее предложение или развивай удержание. Одна прибыльная неделя снимает ограничение.';
    case 'capacity': return 'Часть спроса не превратилась в визиты: места закончились. Увеличение бюджета без дополнительной вместимости поднимет CPA, а не выручку.';
    case 'experiment': return 'Для двух версий использованы сопоставимые аудитории. Не объявляй победителя по нескольким визитам: сравни конверсию и маржу и повтори тест, если наблюдений мало.';
    case 'saturation': return 'На выбранном канале каждый дополнительный рубль приносит меньше показов. Сравни меньший бюджет, смену креатива и другой канал.';
    case 'retention': return 'Повторные визиты добавили выручку без нового рекламного клика. Сравни затраты удержания с валовой прибылью от вернувшихся гостей.';
    case 'loss': return 'Реклама и операционные расходы оказались больше валовой прибыли. Проверь ROMI вместе с прибылью кофейни: высокий ROAS сам по себе не означает окупаемость.';
    case 'sustainable': return 'Кофейня заработала ' + rub(data.profit) + ' за неделю после рекламы и операционных расходов. Проверь, сохраняется ли прибыль при меньшем спросе.';
    default: return 'Ты получил базовый ориентир. Меняй один параметр за раз, чтобы понять, что влияет на результат. При нулевых расходах ROAS и ROMI не рассчитываются.';
  }
}

function makeForecast(world, metrics, decision, config) {
  const conservative = decision.strategy === 'profit' || decision.strategy === 'recover';
  const baseGrowth = decision.strategy === 'growth' ? .016 : .008;
  const planned = Array.from({ length: 12 }, (_, i) => {
    const season = [.90, .95, 1, 1.05, 1.08, 1.12, 1.06, 1, .95, .88, .93, 1][(world.week + i) % 12];
    const visits = Math.min(config.dailyCapacity * 7 * (world.stage >= 4 ? 1.65 : 1),
      Math.round(metrics.visitors * season * (1 + baseGrowth * i)));
    const marketing = money(metrics.spend * (conservative ? .9 : 1 + .014 * i));
    const revenue = visits * metrics.averageCheck;
    const gross = money(revenue * metrics.grossMargin);
    const profit = gross - metrics.operatingCosts - metrics.retentionCosts - marketing;
    return { week: i + 1, visits, marketing, revenue, profit };
  });
  const totalProfit = planned.reduce((sum, item) => sum + item.profit, 0);
  const badWeeks = planned.filter(item => item.profit < 0).length;
  return { weeks: planned, totalProfit, badWeeks, risk: badWeeks >= 5 ? 'high' : badWeeks > 1 ? 'medium' : 'low' };
}

export function advanceWorld(world, input) {
  if (!world || world.engineVersion !== MARKETING_VERSION || !Number.isInteger(world.week)) {
    throw new TypeError('Не удалось загрузить совместимое состояние кофейни.');
  }
  if (world.status !== 'active') throw new RangeError('Кампания завершена. Начните новый мир для другой стратегии.');
  const config = createMarketingConfig(world.config);
  if (input && Object.hasOwn(input,'campaigns')) return advancePortfolio(world,input,config);
  const decision = validateDecision(world, input, config);
  const { audience, channel, offer, budget: spend, retention, strategy } = decision;
  const chapter = CHAPTERS[world.chapter - 1];
  if (!chapter) throw new RangeError('Неизвестная глава кампании.');
  const week = world.week + 1;
  const c = channelSettings[channel];
  const fit = audienceFit[audience];
  const restaurantOffer = offerSettings[offer];
  const customerProgram = retentionSettings[retention];
  const isTest = strategy === 'experiment';
  const variantOffer = offer === 'combo' ? 'quality' : 'combo';
  const creativeKey = [channel, audience, offer].join(':');
  const creativeUses = world.creativeRuns[creativeKey] || 0;
  const strongCompetition = week >= 5;
  const season = ([1, 1.03, .96, .91, 1.04, 1.12, 1.08, .96, 1, .86, 1.06, 1.11])[(week - 1) % 12];
  const effectiveCpm = c.cpm * (strongCompetition ? 1.13 : 1) / season;
  const saturation = c.saturation / (1 + (world.channels[channel] || 0) * .17);
  const fatigue = clamp(1 - creativeUses * .11, .43, 1);
  const averageCheck = money(config.averageCheck * restaurantOffer.check);
  const grossMargin = clamp(config.grossMargin + restaurantOffer.margin - .60, .01, 1);
  const weeklyCapacity = Math.floor(config.dailyCapacity * 7 * [0, 1, 1.12, 1.30, 1.65, 2.45][world.stage]);
  const organicVisitors = Math.round(config.dailyBaseVisitors * 7 * season *
    (1 + (world.reputation - 26) / 235 + (world.awareness - 12) / 500));
  const potentialReturning = Math.round(world.loyalGuests * customerProgram.repeat);
  const actualReturning = clamp(potentialReturning, 0, weeklyCapacity);
  const organicCount = clamp(organicVisitors, 0, weeklyCapacity - actualReturning);
  const potentialAdCapacity = weeklyCapacity - actualReturning - organicCount;

  let seoQueue = world.seoQueue.filter(order => order.arrives > week);
  const dueSeo = world.seoQueue.filter(order => order.arrives === week);
  const rawImpressions = Math.round(saturatedImpressions(spend, saturation, effectiveCpm) * fit[channel]);
  if (channel === 'seo' && spend > 0) {
    seoQueue = [...seoQueue, {
      arrives: week + config.seoDelay, impressions: rawImpressions, ctr: rounded(c.ctr * fatigue),
      cr: rounded(c.cr * fit[offer]), spend,
    }];
  }
  const immediateImpressions = channel === 'seo' ? 0 : rawImpressions;
  const aShare = isTest ? .5 : 1;
  const aImpressions = Math.round(immediateImpressions * aShare);
  const bImpressions = immediateImpressions - aImpressions;
  const aClicks = clamp(Math.round(aImpressions * c.ctr * fatigue * fit[offer]), 0, aImpressions);
  const bClicks = clamp(Math.round(bImpressions * c.ctr * fatigue * fit[variantOffer]), 0, bImpressions);
  const dueImpressions = dueSeo.reduce((sum, o) => sum + o.impressions, 0);
  const sourceAware=dueSeo.some(order=>typeof order.campaignId==='string');
  const seoResponse=sourceAware?seoResponses(dueSeo):null;
  const dueClicks = seoResponse?seoResponse.reduce((sum,row)=>sum+row.clicks,0):
    dueSeo.reduce((sum, o) => sum + Math.round(o.impressions * o.ctr), 0);
  const aPotential = clamp(Math.round(aClicks * c.cr * fit[offer]), 0, aClicks);
  const bPotential = clamp(Math.round(bClicks * c.cr * fit[variantOffer]), 0, bClicks);
  const seoPotential = seoResponse?seoResponse.reduce((sum,row)=>sum+row.potential,0):
    dueSeo.reduce((sum, o) => sum + Math.round(Math.round(o.impressions * o.ctr) * o.cr), 0);
  const currentDemand = aPotential + bPotential;
  const acceptedCurrent = Math.min(currentDemand, potentialAdCapacity);
  const aConversions = currentDemand > 0 ? Math.min(aPotential, Math.round(acceptedCurrent * aPotential / currentDemand)) : 0;
  const bConversions = acceptedCurrent - aConversions;
  const seoConversions = Math.min(seoPotential, potentialAdCapacity - aConversions - bConversions);
  const impressions = immediateImpressions + dueImpressions;
  const clicks = aClicks + bClicks + dueClicks;
  const conversions = aConversions + bConversions + seoConversions;
  const capacityLost = aPotential + bPotential + seoPotential - conversions;
  const currentConversions = aConversions + bConversions;
  const variantCheck = money(config.averageCheck * offerSettings[variantOffer].check);
  const variantMargin = clamp(config.grossMargin + offerSettings[variantOffer].margin - .60, .01, 1);
  // New portfolio orders retain their historical offer economics even when
  // a player switches back to the original single-campaign interface.
  const seoBreakdown=seoResponse?seoWeekBreakdown(seoResponse,seoConversions,config,{check:averageCheck,margin:grossMargin}):null;
  const seoRevenue=seoBreakdown?seoBreakdown.reduce((sum,row)=>sum+row.attributedRevenue,0):seoConversions*averageCheck;
  const adRevenue = sourceAware?aConversions*averageCheck+bConversions*variantCheck+seoRevenue:
    (aConversions + seoConversions) * averageCheck + bConversions * variantCheck;
  const currentCampaignRevenue = aConversions * averageCheck + bConversions * variantCheck;
  const adGrossProfit = money(sourceAware ? aConversions*averageCheck*grossMargin+bConversions*variantCheck*variantMargin+
    seoBreakdown.reduce((sum,row)=>sum+row.gross,0) :
    (aConversions + seoConversions) * averageCheck * grossMargin + bConversions * variantCheck * variantMargin);
  const concurrentGross = money(aConversions * averageCheck * grossMargin + bConversions * variantCheck * variantMargin);
  const weeklyVisitors = actualReturning + organicCount + conversions;
  const unitContribution = averageCheck * grossMargin;
  const operatingCosts = money(config.weeklyOperatingCosts * [0, 1, 1, 1.06, 1.18, 1.62][world.stage]);
  const grossProfit = money((actualReturning + organicCount) * unitContribution + adGrossProfit);
  const financial = calculateMetrics({
    impressions, clicks, conversions, spend,
    adRevenue: currentCampaignRevenue, revenue: (actualReturning + organicCount) * averageCheck + adRevenue,
    adGrossProfit: concurrentGross, grossProfit, operatingCosts, retentionCosts: customerProgram.cost,
    acquisitionCosts: spend, newCustomers: currentConversions, grossMargin, unitContribution,
    retentionRate: world.loyalGuests > 0 ? actualReturning / world.loyalGuests : 0,
    forecastVisits: 1 + customerProgram.repeat + customerProgram.repeat ** 2 + customerProgram.repeat ** 3,
  });
  const metrics = {
    ...financial, impressions, clicks, conversions, spend, visitors: weeklyVisitors,
    visitorsPerDay: Math.round(weeklyVisitors / 7), returning: actualReturning, organic: organicCount,
    capacity: weeklyCapacity, capacityLost, averageCheck, grossMargin, attributedRevenue: adRevenue,
    seoImpressions: dueImpressions, seoConversions, seoCost: dueSeo.reduce((sum, o) => sum + o.spend, 0),
    ...(seoBreakdown?{delayedSeoCampaigns:seoBreakdown.map(({gross:_gross,...row})=>row)}:{}),
    metricsNote: dueImpressions ? 'CTR/CR включают SEO. ROAS, ROMI и CAC относятся к расходам текущей кампании; SEO возвращается с задержкой.' :
      'ROAS, ROMI и CAC относятся к расходам текущей кампании. Органика и повторные гости входят в общие финансы.',
    comparison: isTest && immediateImpressions ? [
      { offer, impressions: aImpressions, clicks: aClicks, conversions: aConversions, cr: ratio(aConversions, aClicks), cost: money(spend / 2) },
      { offer: variantOffer, impressions: bImpressions, clicks: bClicks, conversions: bConversions, cr: ratio(bConversions, bClicks), cost: Math.floor(spend / 2) },
    ] : null,
  };
  const channels = Object.fromEntries(CHANNELS.map(key => [key, clamp((world.channels[key] || 0) *
    (key === channel ? 1 : .55) + (key === channel && spend > 0 ? spend / c.saturation : 0), 0, 8)]));
  const creativeRuns = {
    ...Object.fromEntries(Object.entries(world.creativeRuns).map(([key, uses]) => [key, key === creativeKey ? uses : Math.max(0, uses - .25)])),
    [creativeKey]: Math.min(7, creativeUses + (spend > 0 ? 1 : 0)),
  };
  return finishWeek(world, {config, decision, chapter, week, customerProgram, metrics, seoQueue, channels, creativeRuns,
    test:isTest && immediateImpressions > 0, saturationUsed:spend / saturation});
}

function finishWeek(world, {config, decision, chapter, week, customerProgram, metrics,
  seoQueue, channels, creativeRuns, test, saturationUsed}) {
  const {retention,strategy}=decision;
  const {spend,impressions,conversions,capacityLost,visitors:weeklyVisitors,returning:actualReturning,organic:organicCount}=metrics;
  const lost = metrics.profit < 0;
  const losingStreak = lost ? world.losingStreak + 1 : 0;
  const profitableStreak = lost ? 0 : world.profitableStreak + 1;
  const crisis = losingStreak >= 2 || (world.crisis && metrics.profit <= 0) ||
    (metrics.profit <= -10000 && spend >= 6500);
  const trust = clamp(world.trust + (lost ? -Math.min(16, 2 + Math.floor(-metrics.profit / 1200)) :
    Math.min(12, 4 + Math.floor(metrics.profit / 2200))) + (strategy === 'recover' && !lost ? 3 : 0), 0, 100);
  const reputation = clamp(world.reputation + (lost ? -2 : 3) + (capacityLost > 15 ? -3 : 0) +
    customerProgram.capacityBonus, 0, 100);
  const awareness = clamp(world.awareness + Math.round(impressions / 6500) + (conversions > 10 ? 2 : 0) - 1, 0, 100);
  const stage = crisis ? 1 : profitableStreak >= 4 && trust >= 83 && weeklyVisitors >= 260 ? 5 :
    profitableStreak >= 3 && trust >= 78 && weeklyVisitors >= 220 ? 4 :
    trust >= 70 && weeklyVisitors >= 180 && !lost ? 3 :
    weeklyVisitors >= 118 || (trust >= 72 && profitableStreak >= 2) ? 2 : 1;
  const branch = getBranch({
    wasCrisis: world.crisis, crisis, test,
    retention, returning: actualReturning, conversions, spend, profit: metrics.profit,
    saturationUsed, capacityLost,
  });
  const report = {
    week, chapter: chapter.id, skills: chapter.skills, branch,
    title: branchTitles[branch], feedback: lessonFeedback(branch, metrics), metrics, decision,
    competitiveEvent: week === 5 ? 'Рядом открылся конкурент: рекламные показы стали дороже.' : null,
    visualChanges: stage === world.stage ? null : stage > world.stage ? 'Кофейня стала оживлённее и получила новые возможности.' :
      'Посетителей стало меньше, развитие временно замедлилось.',
  };
  const successful = !lost && (conversions >= 8 || actualReturning >= 8 || spend === 0);
  const forecast = chapter.id === 6 ? makeForecast({ ...world, stage }, metrics, decision, config) : null;
  const status = chapter.id < 6 ? 'active' : crisis || (forecast?.totalProfit ?? 0) <= 0 ? 'active' :
    (forecast?.badWeeks ?? 12) < 4 && profitableStreak >= 2 ? 'won' : 'completed';
  const cash = world.cash + metrics.profit;
  const budget = Math.min(100000, Math.max(0, world.budget - spend + Math.floor(Math.max(metrics.profit, 0) * .35) +
    (strategy === 'recover' && metrics.profit > 0 ? 1500 : 0)));
  const history = [report, ...world.history].slice(0, 52);
  return {
    ...world, week, budget, cash, trust, visitors: metrics.visitorsPerDay, profit: metrics.profit,
    xp: world.xp + (!world.progression.includes(chapter.id) ? (successful ? 100 : 55) : (status === 'won' ? 45 : 0)),
    chapter: Math.min(chapter.id + 1, 6), stage, history, crisis, losingStreak, profitableStreak,
    status, reputation, awareness, returning: actualReturning, forecast,
    ending: status === 'won' ? (stage >= 4 ? 'second-location' : 'sustainable-cafe') :
      status === 'completed' ? 'cautious-growth' : null,
    progression: world.progression.includes(chapter.id) ? world.progression : [...world.progression, chapter.id],
    loyalGuests: clamp(Math.round(world.loyalGuests * (retention === 'none' ? .81 : .94)) +
      Math.round(conversions * customerProgram.repeat * .55) + Math.round(organicCount * .12), 0, 310),
    channels, creativeRuns,
    seoQueue, adLimit: Math.min(budget, config.maximumWeeklyAdBudget, crisis ? config.crisisAdBudget : Number.MAX_SAFE_INTEGER),
  };
}

export const MAX_AD_CAMPAIGNS = 4;
const campaignIdPattern=/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/;
const campaignKeys=['id','name','audience','channel','offer','budget','active'];
const plainObject=value=>!!value&&typeof value==='object'&&!Array.isArray(value)&&
  (Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);
function portfolioDecision(world,input,config){
  if(!plainObject(input)||Object.keys(input).some(k=>!['campaigns','retention','strategy'].includes(k))||
    !Array.isArray(input.campaigns)||input.campaigns.length>MAX_AD_CAMPAIGNS)
    throw new TypeError('Укажи до четырёх рекламных кампаний и общие параметры недели.');
  const {retention='none',strategy='balanced'}=input;
  assertChoice(retention,RETENTION,'удержание');
  assertChoice(strategy,STRATEGIES,'стратегия');
  const ids=new Set(),campaigns=[];
  let spend=0;
  for(const row of input.campaigns){
    if(!plainObject(row)||Object.keys(row).length!==campaignKeys.length||!campaignKeys.every(k=>Object.hasOwn(row,k))||
      typeof row.id!=='string'||!campaignIdPattern.test(row.id)||ids.has(row.id)||typeof row.name!=='string'||
      row.name.length>60||!row.name.trim()||!row.name.isWellFormed()||/\p{Cc}/u.test(row.name)||
      typeof row.active!=='boolean'||!Number.isSafeInteger(row.budget)||row.budget<0||row.budget>1_000_000_000)
      throw new RangeError('Проверь данные рекламных кампаний: имена, бюджеты, статус и уникальность идентификаторов.');
    const {id,name,audience,channel,offer,budget,active}=row;
    assertChoice(audience,AUDIENCES,'аудитория');
    assertChoice(channel,CHANNELS,'канал');
    assertChoice(offer,OFFERS,'предложение');
    campaigns.push({id,name:name.trim(),audience,channel,offer,budget,active});
    ids.add(id);
    if(active)spend+=budget;
  }
  const limit=Math.min(world.budget,config.maximumWeeklyAdBudget,world.crisis?config.crisisAdBudget:Number.MAX_SAFE_INTEGER);
  if(spend>limit)throw new RangeError('Общие расходы активных кампаний не могут превышать '+limit+' ₽ за неделю.');
  return {campaigns,retention,strategy};
}

// Largest remainder grants each row at most one extra rounding unit. Stable tie
// breaking by ID (not the submitted row order) makes a shortage reproducible.
function apportion(total, entries){
  const denominator=entries.reduce((sum,row)=>sum+row.weight,0);
  if(!denominator||!total)return entries.map(()=>0);
  const provisional=entries.map(({key,weight},index)=>{
    const exact=total*weight/denominator, base=Math.floor(exact);
    return {key,index,base,fraction:exact-base};
  });
  const result=provisional.map(row=>row.base);
  const missing=total-result.reduce((sum,n)=>sum+n,0);
  provisional.sort((a,b)=>b.fraction-a.fraction||(a.key<b.key?-1:a.key>b.key?1:a.index-b.index));
  for(let i=0;i<missing;i++)result[provisional[i].index]++;
  return result;
}

const creativeOf=({channel,audience,offer})=>[channel,audience,offer].join(':');
function unitEconomics(config,offer){
  if(!offer)return {check:config.averageCheck,margin:config.grossMargin};
  const item=offerSettings[offer];
  return {check:money(config.averageCheck*item.check),margin:clamp(config.grossMargin+item.margin-.60,.01,1)};
}
function roundResponse(entries,ctr,cr){
  const impressions=entries.reduce((sum,row)=>sum+row.impressions,0);
  const clicks=clamp(Math.round(impressions*ctr),0,impressions);
  const clickShares=apportion(clicks,entries.map(row=>({key:row.key,weight:row.impressions})));
  const potential=clamp(Math.round(clicks*cr),0,clicks);
  const potentialShares=apportion(potential,entries.map((row,i)=>({key:row.key,weight:clickShares[i]})));
  entries.forEach((row,i)=>{row.clicks=clickShares[i];row.potential=potentialShares[i];});
}
function seoResponses(orders){
  const groups=new Map();
  const result=orders.map((order,index)=>{
    const response={...order,key:'1:'+(order.campaignId??'legacy')+':'+index,clicks:0,potential:0};
    // Keep old queue entries independent; new entries with equivalent historical
    // rates and check round once so creating duplicates cannot increase results.
    const group=order.campaignId?String([order.ctr,order.cr,order.offer]):'legacy:'+index;
    if(!groups.has(group))groups.set(group,{entries:[],ctr:order.ctr,cr:order.cr});
    groups.get(group).entries.push(response);
    return response;
  });
  for(const {entries,ctr,cr} of groups.values())roundResponse(entries,ctr,cr);
  return result;
}
function seoWeekBreakdown(responses,conversions,config,legacyEconomics){
  const shares=apportion(conversions,responses.map(row=>({key:row.key,weight:row.potential})));
  return responses.map((order,i)=>{
    const {check,margin}=order.offer?unitEconomics(config,order.offer):legacyEconomics;
    return {id:order.campaignId??null,name:order.campaignName??'SEO из прежней недели',spend:order.spend,
      impressions:order.impressions,clicks:order.clicks,conversions:shares[i],
      attributedRevenue:shares[i]*check,gross:shares[i]*check*margin};
  });
}
function advancePortfolio(world,input,config){
  const decision=portfolioDecision(world,input,config);
  const {campaigns,retention,strategy}=decision;
  const chapter=CHAPTERS[world.chapter-1];
  if(!chapter)throw new RangeError('Неизвестная глава кампании.');
  const week=world.week+1;
  const season=([1,1.03,.96,.91,1.04,1.12,1.08,.96,1,.86,1.06,1.11])[(week-1)%12];
  const customerProgram=retentionSettings[retention];
  const capacity=Math.floor(config.dailyCapacity*7*[0,1,1.12,1.30,1.65,2.45][world.stage]);
  const organicVisitors=Math.round(config.dailyBaseVisitors*7*season*
    (1+(world.reputation-26)/235+(world.awareness-12)/500));
  const returning=clamp(Math.round(world.loyalGuests*customerProgram.repeat),0,capacity);
  const organic=clamp(organicVisitors,0,capacity-returning);
  const adCapacity=capacity-returning-organic;
  const rows=campaigns.map(line=>({line,spend:line.active?line.budget:0,rawImpressions:0,variants:[]}));
  const channelSpend=makeZeros();
  const saturationByChannel={};
  for(const channel of CHANNELS){
    const c=channelSettings[channel];
    const sharing=rows.filter(row=>row.line.channel===channel&&row.spend>0);
    const total=sharing.reduce((sum,row)=>sum+row.spend,0);
    channelSpend[channel]=total;
    const cpm=c.cpm*(week>=5?1.13:1)/season;
    const saturation=saturationByChannel[channel]=c.saturation/(1+(world.channels[channel]||0)*.17);
    // One saturated supply per channel. Fit can discount/boost the supply as a
    // weighted portfolio average, but splitting identical ads adds no reach.
    const weighted=sharing.map(row=>({key:row.line.id,weight:row.spend*audienceFit[row.line.audience][channel]}));
    const fit=total>0?weighted.reduce((sum,row)=>sum+row.weight,0)/total:0;
    const impressions=Math.round(saturatedImpressions(total,saturation,cpm)*fit);
    const shares=apportion(impressions,weighted);
    sharing.forEach((row,i)=>{row.rawImpressions=shares[i];});
  }

  const dueSeo=world.seoQueue.filter(order=>order.arrives===week);
  const seoQueue=world.seoQueue.filter(order=>order.arrives>week);
  const demand=[];
  const activeCreatives=new Set();
  const responseGroups=new Map();
  for(const row of rows){
    const {line,spend,rawImpressions}=row;
    if(!spend)continue;
    const c=channelSettings[line.channel], fit=audienceFit[line.audience];
    const key=creativeOf(line), uses=world.creativeRuns[key]||0;
    const fatigue=clamp(1-uses*.11,.43,1);
    activeCreatives.add(key);
    if(line.channel==='seo'){
      seoQueue.push({arrives:week+config.seoDelay,impressions:rawImpressions,ctr:rounded(c.ctr*fatigue),
        cr:rounded(c.cr*fit[line.offer]),spend,campaignId:line.id,campaignName:line.name,offer:line.offer});
      continue;
    }
    const a= strategy==='experiment'? Math.round(rawImpressions/2):rawImpressions;
    const variants=strategy==='experiment'?[
      {offer:line.offer,impressions:a,cost:Math.ceil(spend/2)},
      {offer:line.offer==='combo'?'quality':'combo',impressions:rawImpressions-a,cost:Math.floor(spend/2)},
    ]:[{offer:line.offer,impressions:a,cost:spend}];
    row.variants=variants.map((variant,i)=>{
      const entry={...variant,...unitEconomics(config,variant.offer),key:'0:'+line.id+':'+i,clicks:0,potential:0,conversions:0};
      const responseKey=key+':'+variant.offer;
      if(!responseGroups.has(responseKey))responseGroups.set(responseKey,{entries:[],ctr:c.ctr*fatigue*fit[variant.offer],cr:c.cr*fit[variant.offer]});
      responseGroups.get(responseKey).entries.push(entry);
      demand.push(entry);
      return entry;
    });
  }
  // Identical ads share click and demand rounding, not just reach.
  for(const {entries,ctr,cr} of responseGroups.values())roundResponse(entries,ctr,cr);
  const delayed=seoResponses(dueSeo).map(order=>{
    const row={...unitEconomics(config,order.offer),
      key:order.key,id:order.campaignId??null,name:order.campaignName??'SEO из прежней недели',
      impressions:order.impressions,clicks:order.clicks,spend:order.spend,potential:order.potential,conversions:0};
    demand.push(row);
    return row;
  });
  const potential=demand.reduce((sum,row)=>sum+row.potential,0);
  const conversions=Math.min(potential,adCapacity);
  const filled=apportion(conversions,demand.map(row=>({key:row.key,weight:row.potential})));
  demand.forEach((row,i)=>{row.conversions=filled[i];});
  const sumField=(list,field)=>list.reduce((sum,row)=>sum+row[field],0);
  const revenueOf=list=>list.reduce((sum,row)=>sum+row.conversions*row.check,0);
  const grossOf=list=>list.reduce((sum,row)=>sum+row.conversions*row.check*row.margin,0);
  const seoImpressions=sumField(delayed,'impressions'),seoConversions=sumField(delayed,'conversions'),seoCost=sumField(delayed,'spend');
  const lineMetrics=rows.map(({line,spend,variants})=>{
    const impressions=sumField(variants,'impressions'),clicks=sumField(variants,'clicks'),conversions=sumField(variants,'conversions');
    const attributedRevenue=revenueOf(variants);
    return {id:line.id,name:line.name,channel:line.channel,active:line.active,spend,impressions,clicks,conversions,
      ctr:ratio(clicks,impressions),cpc:ratio(spend,clicks),cpa:ratio(spend,conversions),roas:ratio(attributedRevenue,spend),
      attributedRevenue,comparison:strategy==='experiment'&&impressions>0?variants.map(({offer,impressions,clicks,conversions,cost})=>
        ({offer,impressions,clicks,conversions,cost,cr:ratio(conversions,clicks)})):null};
  });
  const delayedSeoCampaigns=delayed.map(({id,name,spend,impressions,clicks,conversions,check})=>
    ({id,name,spend,impressions,clicks,conversions,attributedRevenue:conversions*check}));
  const spend=sumField(lineMetrics,'spend'),impressions=sumField(demand,'impressions'),clicks=sumField(demand,'clicks');
  const directImpressions=sumField(lineMetrics,'impressions'),directClicks=sumField(lineMetrics,'clicks');
  const base=(returning+organic)*config.averageCheck;
  const direct=demand.filter(row=>row.key.startsWith('0:'));
  const attributedRevenue=revenueOf(demand);
  const revenue=base+attributedRevenue;
  const visitors=returning+organic+conversions;
  const totalGross=base*config.grossMargin+grossOf(demand);
  const averageCheck=visitors>0?money(revenue/visitors):config.averageCheck;
  const grossMargin=revenue>0?totalGross/revenue:config.grossMargin;
  const financial=calculateMetrics({
    // Keep spend/visits denominators matched, and attribute past SEO separately.
    impressions:directImpressions,clicks:directClicks,conversions:conversions-seoConversions,spend,
    adRevenue:revenueOf(direct),adGrossProfit:money(grossOf(direct)),revenue,grossProfit:money(totalGross),
    operatingCosts:money(config.weeklyOperatingCosts*[0,1,1,1.06,1.18,1.62][world.stage]),
    retentionCosts:customerProgram.cost,grossMargin,unitContribution:averageCheck*grossMargin,
    retentionRate:world.loyalGuests>0?returning/world.loyalGuests:0,
    forecastVisits:1+customerProgram.repeat+customerProgram.repeat**2+customerProgram.repeat**3,
  });
  const metrics={...financial,impressions,clicks,conversions,spend,visitors,visitorsPerDay:Math.round(visitors/7),
    organic,returning,capacity,capacityLost:potential-conversions,averageCheck,grossMargin,attributedRevenue,
    seoImpressions,seoConversions,seoCost,comparison:null,campaigns:lineMetrics,delayedSeoCampaigns,
    currentImpressions:directImpressions,currentClicks:directClicks,currentConversions:conversions-seoConversions,
    metricsNote:'Общий трафик включает прежнее SEO. CTR, CPA, ROAS и другие показатели оплаты относятся к текущей рекламе; отдача прежнего SEO показана отдельно.'};
  const channels=Object.fromEntries(CHANNELS.map(key=>[key,clamp((world.channels[key]||0)*
    (channelSpend[key]>0?1:.55)+channelSpend[key]/channelSettings[key].saturation,0,8)]));
  const creativeRuns=Object.fromEntries(Object.entries(world.creativeRuns).map(([key,uses])=>
    [key,activeCreatives.has(key)?uses:Math.max(0,uses-.25)]));
  for(const key of activeCreatives)creativeRuns[key]=Math.min(7,(world.creativeRuns[key]||0)+1);
  return finishWeek(world,{config,decision,chapter,week,customerProgram,metrics,seoQueue,channels,creativeRuns,
    test:lineMetrics.some(row=>row.comparison!==null),
    saturationUsed:Math.max(...CHANNELS.map(channel=>channelSpend[channel]/saturationByChannel[channel]))});
}
