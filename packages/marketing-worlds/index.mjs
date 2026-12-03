import { marketingWorlds } from '../../content/marketing-worlds.mjs';

export const MARKETING_WORLDS_VERSION = 1;
const clamp = (n, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));
const after = (balance, amount) => Math.min(balance, amount);
const round = Math.round;
const ratio = (a, b) => b > 0 ? Math.round(a / b * 10000) / 10000 : null;
const total = (list, key) => list.reduce((sum, item) => sum + item[key], 0);
const own = (value, key) => Object.hasOwn(value, key);
const rub = n => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(n) + ' ₽';

const models = {
  agency: {
    initial: {
      metrics: { impressions:0, leads:0, verifiedSales:0, reportedSales:0, verifiedRevenue:0,
        cpa:null, coverage:.48, roas:null, trust:62, spend:0, budget:120000 },
      params: { intent:.58, integrity:.48, channelFit:.64, spendTotal:0, verifiedTotal:0 },
    },
    step({ metrics:m, params:p }, period, option) {
      let { intent, integrity, channelFit } = p;
      let requested = 27000;
      let contrast = 0;
      if (option === 'sales-goal') { intent += .23; channelFit += .16; requested = 21000; }
      if (option === 'reach-goal') { intent -= .20; channelFit -= .12; requested = 34500; }
      if (option === 'reconcile') { integrity += .37; requested = 19000; }
      if (option === 'dashboard') { integrity -= .12; requested = 28000; }
      if (option === 'optimize') { intent += .18; channelFit += .22; requested = 24000; }
      if (option === 'cheapest') { intent -= .15; channelFit -= .18; requested = 33000; }
      if (option === 'client-report') { integrity += .15; channelFit += .11; contrast = 8; requested = 16500; }
      if (option === 'vanity-report') { integrity -= .18; contrast = -12; requested = 29000; }
      intent = clamp(intent, .12, .95);
      channelFit = clamp(channelFit, .15, .95);
      integrity = clamp(integrity, .18, .99);
      const spend = after(m.budget, requested);
      const impressions = round(spend / (0.32 + .38 * channelFit));
      const leads = round(impressions * (.002 + .0021 * channelFit));
      const paid = round(leads * (.045 + .23 * intent));
      const verifiedSales = round(paid * integrity);
      const reportedSales = option === 'vanity-report' || integrity < .5 ? paid + round(leads * .08) : verifiedSales;
      const verifiedRevenue = verifiedSales * 4300;
      const spendTotal = p.spendTotal + spend;
      const verifiedTotal = p.verifiedTotal + verifiedSales;
      const cpa = ratio(spend, verifiedSales);
      const trust = clamp(m.trust + contrast + (integrity >= .75 ? 6 : -6) + (cpa !== null && cpa <= 1750 ? 5 : -5), 0, 100);
      return {
        metrics: { impressions, leads, verifiedSales, reportedSales, verifiedRevenue, cpa, coverage:integrity,
          roas:ratio(verifiedRevenue, spend), trust, spend, budget:m.budget-spend },
        params: { intent, integrity, channelFit, spendTotal, verifiedTotal },
        risk: trust < 56 || (!verifiedSales && spend > 0),
        goal: trust >= 66 && integrity >= .72 && verifiedTotal > 0 && spendTotal / verifiedTotal <= 2100,
        feedback: verifiedSales
          ? `Подтверждённые продажи: ${verifiedSales} из ${reportedSales} в отчёте. Расход на одну подтверждённую продажу: ${rub(cpa)}.`
          : 'Подтверждённых продаж на этой неделе нет. У агентства нет основания показать CPA как ноль.',
      };
    },
  },
  'online-school': {
    initial: {
      metrics: { visits:0, leads:0, qualified:0, payments:0, cpl:null, costPerStudent:null, leadToPayment:null,
        revenue:0, profit:0, capacity:42, budget:110000 },
      params: { intent:.39, conversion:.20, warmLeads:0, adTotal:0, leadTotal:0, totalContribution:0 },
    },
    step({metrics:m, params:p}, period, option) {
      let {intent, conversion, warmLeads} = p;
      let requested = 22000;
      let offerResponse = .102;
      let tuition = 9900;
      let priority = 0;
      if (option === 'relevant') { intent += .25; offerResponse = .095; requested = 17000; }
      if (option === 'giveaway') { intent -= .21; offerResponse = .181; requested = 30000; }
      if (option === 'transparent') { intent += .13; conversion += .16; offerResponse = .08; requested = 20000; }
      if (option === 'short-form') { intent -= .16; conversion -= .06; offerResponse = .15; requested = 28000; }
      if (option === 'prioritize') { conversion += .11; priority = 24; requested = 14000; }
      if (option === 'more-traffic') { offerResponse = .137; conversion -= .04; requested = 36000; }
      if (option === 'last-seats') { intent += .08; conversion += .07; priority = 35; requested = 13000; }
      if (option === 'discount-all') { intent -= .10; conversion += .06; offerResponse = .14; tuition = 6100; requested = 39000; }
      intent = clamp(intent, .09, .93);
      conversion = clamp(conversion, .05, .72);
      const spend = after(m.budget, requested);
      const season = [1, .77, .92, .85][period - 1];
      const visits = round((120 + spend / 28) * season);
      const leads = round(visits * offerResponse);
      const qualified = round(leads * intent);
      const appliedWarm = Math.min(warmLeads, priority);
      const processed = Math.min(48, qualified + appliedWarm);
      const paymentsNow = Math.min(m.capacity - m.payments, round(processed * conversion));
      warmLeads = clamp(warmLeads - appliedWarm + Math.max(0, qualified - Math.max(0, processed - appliedWarm)), 0, 150);
      const revenue = m.revenue + paymentsNow * tuition;
      const profitNow = paymentsNow * (tuition - 5050) - spend - 1300;
      const totalContribution = p.totalContribution + profitNow;
      const payments = m.payments + paymentsNow;
      const adTotal = p.adTotal + spend;
      const leadTotal = p.leadTotal + leads;
      return {
        metrics: { visits, leads, qualified, payments, cpl:ratio(spend, leads), costPerStudent:ratio(adTotal, payments),
          leadToPayment:ratio(payments, leadTotal), revenue, profit:totalContribution, capacity:m.capacity, budget:m.budget-spend },
        params: {intent, conversion, warmLeads, adTotal, leadTotal, totalContribution},
        risk: (period >= 2 && totalContribution < -12000) || leads >= 38 && qualified / leads < .20,
        goal: payments >= 30 && totalContribution >= 0,
        feedback: `Из ${leads} новых заявок подходят ${qualified}. Оплат на этой неделе: ${paymentsNow}; мест в потоке осталось ${m.capacity-payments}.`,
      };
    },
  },
  store: {
    initial: {
      metrics: { sessions:0, carts:0, orders:0, returns:0, repeats:0, checkoutRate:null, basket:null,
        revenue:0, contribution:0, categoryRoas:null, stock:110, budget:110000 },
      params: { fit:.49, rate:.31, margin:.27, repeat:.10, baseBasket:3000, loyal:40, accumulator:0 },
    },
    step({metrics:m, params:p}, period, option) {
      let { fit,rate,margin,repeat,baseBasket,loyal,accumulator } = p;
      let requested = 22000;
      let restock = period === 1 ? 0 : 48;
      if (option === 'margin') { margin = .39; fit += .10; requested = 19000; baseBasket = 2750; }
      if (option === 'bestseller') { margin = .17; fit += .16; requested = 33000; baseBasket = 3600; }
      if (option === 'transparent-delivery') { rate += .21; requested = 16000; }
      if (option === 'more-acquisition') { fit += .06; requested = 33000; }
      if (option === 'replenishment') { repeat += .28; baseBasket += 200; requested = 18000; }
      if (option === 'blanket-discount') { repeat += .37; baseBasket -= 420; margin -= .09; requested = 30000; }
      if (option === 'reserve') { margin += .08; restock = 92; requested = 17000; }
      if (option === 'flash-sale') { rate += .05; fit += .22; restock = 23; requested = 34000; }
      fit = clamp(fit, .22, .97);
      rate = clamp(rate, .16, .84);
      margin = clamp(margin, .05, .59);
      repeat = clamp(repeat, .06, .63);
      const spend = after(m.budget, requested);
      const sessions = round(310 + spend / 19);
      const carts = round(sessions * (.06 + .073 * fit));
      const orderDemand = round(carts * rate);
      const stock = m.stock + restock;
      const repeats = Math.min(stock, round(loyal * repeat));
      const newOrders = Math.min(stock - repeats, orderDemand);
      const orders = repeats + newOrders;
      const returns = Math.min(orders, round(orders * clamp(.29 - margin * .36 + (option === 'flash-sale' ? .06 : 0), .045, .28)));
      const revenue = (orders - returns) * baseBasket;
      const contribution = round(revenue * margin - orders * 105 - returns * 150 - spend);
      const attributedOrders = round(newOrders * .76);
      const categoryRevenue = Math.max(0, attributedOrders - round(attributedOrders * ratio(returns, orders))) * baseBasket;
      return {
        metrics: { sessions, carts, orders, returns, repeats, checkoutRate:ratio(newOrders, carts), basket:orders ? baseBasket : null,
          revenue, contribution, categoryRoas:ratio(categoryRevenue, spend), stock:stock-orders, budget:m.budget-spend },
        params: {fit,rate,margin,repeat,baseBasket,loyal:clamp(round(loyal*.76 + (orders-returns)*.42), 0, 180),
          accumulator:accumulator+contribution},
        risk: contribution < -7000 || orderDemand > newOrders + 30,
        goal: contribution > 0 && accumulator + contribution >= 15000,
        feedback: `Оплачено ${orders} заказов, в том числе ${repeats} повторных. Вклад после стоимости товара, возвратов, доставки и рекламы: ${rub(contribution)}.`,
      };
    },
  },
  'mobile-app': {
    initial: {
      metrics: { installs:0, activated:0, cpi:null, activationRate:null, d1:null, d7:null, d30:null,
        subscriptions:43, churn:null, cac:null, ltv:null, contribution:0, budget:140000 },
      params: { intent:.50, activation:.42, retention:.19, payRate:.065, monthlyChurn:.20, cohorts: [
        {bornDay:-21,installs:94,activated:29,d1:31,d7:18,d30:8},
        {bornDay:-7,installs:118,activated:40,d1:36,d7:23,d30:11},
        {bornDay:0,installs:130,activated:46,d1:44,d7:23,d30:12},
      ], cohortGain:0, spendTotal:0, newTotal:0, accumulator:0 },
    },
    step({metrics:m, params:p}, period, option) {
      let {intent, activation, retention, payRate, monthlyChurn, cohortGain} = p;
      let requested = 25000;
      let acquisitionPrice = 49;
      if (option === 'intent') { intent += .20; acquisitionPrice = 62; requested = 22000; }
      if (option === 'cheap-installs') { intent -= .25; acquisitionPrice = 32; requested = 42000; }
      if (option === 'template') { activation += .20; requested = 24500; }
      if (option === 'tutorial') { activation -= .13; requested = 26500; }
      if (option === 'intent-reminders') { retention += .22; monthlyChurn -= .045; cohortGain += .08; requested = 20500; }
      if (option === 'blast') { retention -= .085; monthlyChurn += .13; cohortGain -= .045; requested = 36000; }
      if (option === 'after-value') { payRate += .08; activation += .035; monthlyChurn -= .055; requested = 14000; }
      if (option === 'first-paywall') { payRate += .055; activation -= .23; monthlyChurn += .22; requested = 35500; }
      intent = clamp(intent, .10, .95);
      activation = clamp(activation, .08, .90);
      retention = clamp(retention, .06, .70);
      monthlyChurn = clamp(monthlyChurn, .05, .78);
      const spend = after(m.budget, requested);
      const now = period * 7;
      const installs = round(spend / acquisitionPrice) + 35;
      const activated = round(installs * activation * (.4 + .65 * intent));
      const d1 = Math.min(installs, round(activated*.87 + .09*installs));
      const d7 = Math.min(d1, round(activated*(.34+retention)));
      const d30 = Math.min(d7, round(d7 * (.30 + retention*.81)));
      const cohorts = [...p.cohorts, {bornDay:now,installs,activated,d1,d7,d30}];
      const cohortRate = (day, key) => {
        const eligible = cohorts.filter(c => now - c.bornDay >= day && now - c.bornDay < day + 7);
        // Existing cohorts benefit from the later onboarding/engagement work, but only measured when mature.
        const corrected = eligible.map(c => ({...c,[key]:clamp(c[key]+round(c.activated*cohortGain*(key === 'd1' ? .35 : 1)),0,c.installs)}));
        return ratio(total(corrected,key), total(corrected,'installs'));
      };
      const recentRetained = cohorts.at(-2)?.d7 ?? 0;
      const newSubs = round((activated + recentRetained * .38) * payRate);
      const weeklyChurn = 1 - (1 - monthlyChurn) ** .25;
      const cancellations = Math.min(m.subscriptions, round(m.subscriptions * weeklyChurn));
      const subscriptions = m.subscriptions - cancellations + newSubs;
      const unitMonthly = 510;
      const spendTotal = p.spendTotal + spend;
      const newTotal = p.newTotal + newSubs;
      const acquisitionCost = ratio(spendTotal, newTotal);
      const ltv = round(unitMonthly / monthlyChurn);
      const contribution = round(subscriptions * unitMonthly / 4) - spend;
      return {
        metrics: { installs, activated, cpi:ratio(spend, Math.max(0, installs-35)), activationRate:ratio(activated, installs),
          d1:cohortRate(1,'d1'), d7:cohortRate(7,'d7'), d30:cohortRate(30,'d30'), subscriptions,
          churn:ratio(cancellations,m.subscriptions), cac:acquisitionCost, ltv, contribution, budget:m.budget-spend },
        params:{intent,activation,retention,payRate,monthlyChurn,cohorts,cohortGain,spendTotal,newTotal,
          accumulator:p.accumulator+contribution},
        risk: activated / installs < .24 || monthlyChurn > .40,
        goal: acquisitionCost !== null && acquisitionCost < ltv && subscriptions > 90 && monthlyChurn < .24,
        feedback: `Полезное действие выполнили ${activated} из ${installs} установивших. Новых подписок: ${newSubs}; отмен: ${cancellations}. D30 показывается только для наблюдавшихся 30 дней когорт.`,
      };
    },
  },
  b2b: {
    initial: {
      metrics: { inquiries:0, qualified:0, demos:0, proposals:0, closed:0, totalClosed:0,
        openPipeline:9, winRate:null, revenue:0, cac:null, contribution:0, budget:320000 },
      params: { fit:.36, process:.46, win:.40, spendTotal:0, matureSpend:0, matureCount:0, signed:0,
        cohorts:[{due:2,count:9,win:.40,attributedSpend:48000}] },
    },
    step({metrics:m, params:p}, period, option) {
      let {fit,process,win} = p;
      let requested = 68000;
      let contactPrice = 1400;
      if (option === 'fit') { fit += .27; process += .05; requested = 58000; }
      if (option === 'count') { fit -= .22; contactPrice = 850; requested = 79500; }
      if (option === 'tracking') { process += .24; fit += .18; win += .07; requested = 60000; }
      if (option === 'spreadsheet') { process -= .16; win -= .075; requested = 79000; }
      if (option === 'nurture') { process += .12; win += .18; requested = 64000; }
      if (option === 'replace') { process -= .12; win -= .12; contactPrice = 960; requested = 89500; }
      if (option === 'maturity') { win += .10; fit += .05; requested = 60500; }
      if (option === 'pipeline-revenue') { win -= .09; contactPrice = 980; requested = 110000; }
      fit = clamp(fit,.09,.91);
      process = clamp(process,.18,.91);
      win = clamp(win,.08,.84);
      const spend = after(m.budget, requested);
      const inquiries = round(spend/contactPrice) + 8;
      const qualified = round(inquiries * fit);
      const demos = Math.min(31, round(qualified * process));
      const proposals = round(demos * (.38 + process*.37));
      const due = p.cohorts.filter(c => c.due === period);
      const closed = due.reduce((sum,c) => sum+round(c.count*clamp((c.win+win)*.5,.04,.9)),0);
      const cohorts = [...p.cohorts.filter(c=>c.due>period), {due:period+2,count:proposals,win,attributedSpend:spend}];
      const signed = p.signed+closed;
      const spendTotal = p.spendTotal+spend;
      const matureSpend = p.matureSpend+total(due,'attributedSpend');
      const matureCount = p.matureCount+total(due,'count');
      const revenue = signed*175000;
      const contribution = round(revenue*.45 - spendTotal - 48000 - period*8000);
      const cac = ratio(matureSpend,signed);
      return {
        metrics:{inquiries,qualified,demos,proposals,closed,totalClosed:signed,openPipeline:total(cohorts,'count'),
          winRate:ratio(signed,matureCount),revenue,cac,contribution,budget:m.budget-spend},
        params:{fit,process,win,spendTotal,matureSpend,matureCount,signed,cohorts},
        risk: (fit < .28) || (period >= 3 && signed <= 3) || period >= 3 && contribution < -110000,
        goal:signed >= 6 && contribution > 0 && cac !== null && cac < 60000,
        feedback:`Подписано ${closed} контрактов из созревших предложений (${total(due,'count')}). В работе ещё ${total(cohorts,'count')}: они не входят в подписанную выручку.`,
      };
    },
  },
};

export function createMarketingWorld(id) {
  if (typeof id !== 'string' || !own(marketingWorlds,id)) throw new RangeError('Учебная вакансия не найдена.');
  const {metrics,params} = structuredClone(models[id].initial);
  return {engineVersion:MARKETING_WORLDS_VERSION,trackId:id,period:0,chapter:1,status:'active',metrics,params,
    history:[],report:null,crisis:false,ending:null};
}

export function advanceMarketingWorld(state, decision) {
  if (!state || state.engineVersion !== MARKETING_WORLDS_VERSION || !own(marketingWorlds,state.trackId) ||
      !Number.isSafeInteger(state.chapter) || state.period !== state.chapter - 1 || state.status !== 'active') throw new RangeError('Невозможно совершить ход.');
  const {trackId,chapter} = state;
  const track = marketingWorlds[trackId];
  const unit = track.chapters[chapter - 1];
  if (!unit || typeof decision?.optionId !== 'string') throw new RangeError('Выберите решение для текущей главы.');
  const choice = unit.choices.find(({id}) => id === decision.optionId);
  if (!choice) throw new RangeError('Решение недоступно в этой главе.');
  const period = state.period + 1;
  const {metrics,params,risk,goal,feedback:observation} = models[trackId].step(state,period,choice.id);
  const last = chapter === track.chapters.length;
  const crisis = Boolean(risk);
  let outcome = 'developing';
  if (last) outcome = goal ? 'success' : 'struggling';
  else if (crisis) outcome = 'crisis';
  else if (state.crisis) outcome = 'recovery';
  const suffix = last
    ? goal ? ' Цель кампании достигнута: можно закреплять выбранную стратегию.' :
      ' Цель не достигнута. При повторном прохождении исправьте самое слабое звено, а не только финальный ход.'
    : crisis ? ' Показатели в зоне риска. Следующая глава остаётся открытой: можно пересмотреть подход.' :
      state.crisis ? ' Ситуация стабилизировалась: корректировка дала эффект.' : '';
  const report = {period,chapter:unit.id,choice:choice.id,metrics,feedback:`${choice.explanation} ${observation}${suffix}`,outcome};
  return {...state,period,chapter:last ? chapter : chapter+1,status:last ? 'complete' : 'active',
    metrics,params,history:[report,...state.history],report,crisis,ending:last ? outcome : null};
}
