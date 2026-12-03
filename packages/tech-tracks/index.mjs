import {techTracks, techDatasets} from '../../content/tech-tracks.mjs';

export const TECH_ENGINE_VERSION = 1;
const clamp = (n, low = 0, high = 100) => Math.max(low, Math.min(high, n));
const sum = (rows, key) => rows.reduce((acc,row) => acc + row[key],0);
const ratio = (a,b) => b === 0 ? null : a / b;
const has = (obj, key) => Object.hasOwn(obj, key);

export function summarizeSqlDataset(dataset = techDatasets.sql) {
  const productIds = new Set(dataset.products.map(p => p.id));
  const orderIds = new Set();
  for (const order of dataset.orders) {
    if (orderIds.has(order.id) || !productIds.has(order.product_id) || !Number.isSafeInteger(order.quantity) || order.quantity < 0) throw new RangeError('Некорректная запись заказа');
    orderIds.add(order.id);
  }
  const paid = dataset.orders.filter(o => o.status === 'paid');
  const orderById = new Map(paid.map(o => [o.id,o]));
  const returnedByOrder = new Map();
  for (const {order_id, quantity} of dataset.returns) {
    const order = orderById.get(order_id);
    const total = (returnedByOrder.get(order_id) ?? 0) + quantity;
    if (!order || !Number.isSafeInteger(quantity) || quantity < 0 || total > order.quantity) throw new RangeError('Некорректная запись возврата');
    returnedByOrder.set(order_id,total);
  }
  return dataset.products.map(product => {
    const orders = paid.filter(o => o.product_id === product.id);
    const sold = sum(orders,'quantity');
    const returned = orders.reduce((acc,o) => acc+(returnedByOrder.get(o.id) ?? 0),0);
    const adSpend = sum(dataset.ads.filter(a => a.product_id === product.id),'spend');
    const grossSales = sold * product.price;
    const refunds = returned * product.price;
    const netSales = grossSales-refunds;
    // In this fixture, returned units pass inspection and go back into inventory.
    const productCost = (sold-returned)*product.cost;
    return {productId:product.id,name:product.name,orders:orders.length,sold,returned,
      grossSales,refunds,netSales,productCost,adSpend,contribution:netSales-productCost-adSpend};
  });
}

const effects = {
  python: {
    totals: {guard:{defects:-9,trust:4,hours:8},manual:{defects:-5,queue:7,hours:5}},
    orders: {deduplicate:{queue:-18,defects:-5,latencyMs:-18,hours:8},batch:{queue:-18,latencyMs:-56,hours:5}},
    modules: {boundary:{defects:-6,trust:7,queue:-3,hours:10},feature:{users:25,defects:2,queue:8,hours:6}},
    tests: {regression:{defects:-10,trust:6,hours:12},hotfix:{defects:-4,trust:3,hours:3}},
    performance: {index:{latencyMs:-165,queue:-12,hours:8},paginate:{latencyMs:-70,queue:-6,hours:5}},
    release: {canary:{hours:7},all:{hours:3}},
  },
  javascript: {
    landing: {responsive:{mobileCheckout:4,defects:-5,timeMs:-50,hours:10},visual:{desktopCheckout:2,satisfaction:6,hours:5}},
    cart: {render:{mobileCheckout:6,desktopCheckout:6,defects:-5,hours:8},navigate:{mobileCheckout:2,desktopCheckout:4,timeMs:420,hours:5}},
    checkout: {inline:{mobileCheckout:5,desktopCheckout:4,defects:-6,manualTickets:-12,hours:10},manual:{desktopCheckout:2,manualTickets:7,hours:3}},
    inventory: {async:{mobileCheckout:3,desktopCheckout:6,defects:-4,manualTickets:-9,hours:9},cache:{timeMs:-500,defects:5,manualTickets:5,hours:4}},
    review: {test:{defects:-6,satisfaction:17,timeMs:-620,hours:9},polish:{satisfaction:10,timeMs:250,hours:3}},
  },
  sql: {
    filter:{paid:{confidence:12},all:{confidence:-9}},
    category:{group:{confidence:12},counts:{confidence:-8}},
    margins:{margin:{confidence:15},revenue:{confidence:-15}},
    cohort:{cohorts:{confidence:13},combine:{confidence:-8}},
    assortment:{p1:{},p2:{},p3:{}},
  },
};

export function createTechWorld(trackId) {
  if (!has(techTracks,trackId)) throw new RangeError('Профессия не найдена');
  const {javascript: webData, python: pyData} = techDatasets;
  const python = {users:46,defects:29,queue:34,latencyMs:Math.round(sum(pyData.baselineMs.map(ms=>({ms})),'ms') / pyData.baselineMs.length),trust:67,hours:0,rolledBack:false};
  const javascript = {mobileCheckout:webData.sessions[0].checkout,desktopCheckout:webData.sessions[1].checkout,defects:23,timeMs:3020,manualTickets:25,satisfaction:57,hours:0};
  const sqlReport = summarizeSqlDataset();
  const sql = {confidence:40,revenue:sum(sqlReport,'netSales'),contribution:sum(sqlReport,'contribution'),returnedUnits:sum(sqlReport,'returned'),assortment:'unchanged'};
  return {engineVersion:TECH_ENGINE_VERSION,trackId,period:0,chapter:1,status:'active',metrics:{python,javascript,sql}[trackId],history:[]};
}

export function advanceTechWorld(state, decision) {
  if (!state || state.engineVersion !== TECH_ENGINE_VERSION || !has(techTracks,state.trackId) || !Number.isInteger(state.chapter) || state.status !== 'active') throw new RangeError('Невозможно совершить ход');
  const {trackId, chapter} = state;
  const track = techTracks[trackId];
  const unit = track.chapters[chapter - 1];
  if (!unit || !decision || typeof decision.optionId !== 'string') throw new RangeError('Решение не выбрано');
  const option = unit.choices.find(c => c.id === decision.optionId);
  if (!option) throw new RangeError('Решение недоступно в этой главе');
  const next = {...state.metrics};
  for (const [metric, delta] of Object.entries(effects[trackId][unit.id][option.id])) {
    next[metric] = clamp(next[metric] + delta, 0, ['trust','confidence','satisfaction'].includes(metric)?100:Infinity);
  }
  let feedback = option.explanation;
  let outcome = 'developing';
  const last = chapter === track.chapters.length;
  if (trackId === 'python' && unit.id === 'release') {
    const canary = option.id === 'canary';
    next.rolledBack = next.defects > (canary ? 6 : 3) || next.latencyMs > (canary ? 260 : 175);
    if (!next.rolledBack) next.users += canary ? 12 : 44;
    else next.trust = clamp(next.trust - (canary ? 2 : 11));
    outcome = next.rolledBack ? 'rollback' : canary ? 'staged' : 'released';
    feedback += next.rolledBack ? ' Порог ошибок или задержки превышен. Версия отозвана, прежняя версия доступна.' : ' Пороги качества выдержаны, версия работает на выбранной аудитории.';
  }
  if (trackId === 'javascript') {
    const {sessions} = techDatasets.javascript;
    next.mobileConversion = ratio(next.mobileCheckout,sessions[0].visits);
    next.desktopConversion = ratio(next.desktopCheckout,sessions[1].visits);
    if (last) {
      outcome = next.defects <= 7 && next.mobileConversion >= 0.12 && next.timeMs <= 3500 ? 'accepted' : 'revision';
      feedback += outcome === 'accepted' ? ' Клиент принял магазин: покупатели могут оформить заказ на телефоне.' : ' Клиент отправил релиз на доработку: проверь ошибки, конверсию с телефона и время загрузки.';
    }
  }
  if (trackId === 'sql' && unit.id === 'assortment') {
    const report = summarizeSqlDataset();
    const item = report.find(row => row.productId === option.id);
    const scale = 0.5;
    // The scenario assumes pausing promotion removes half of organic+paid
    // volume and return exposure for the item; other demand is unchanged.
    const difference = item.adSpend - (item.netSales - item.productCost) * scale;
    next.revenue -= item.netSales * scale;
    next.contribution += difference;
    next.returnedUnits -= item.returned * scale;
    next.assortment = 'limited:' + item.productId;
    outcome = difference > 0 && next.confidence >= 60 ? 'improved' : 'review';
    feedback += ` Вклад товара до изменения: ${item.contribution} ₽. Прогноз изменения общего вклада: ${difference} ₽ при сокращении продаж товара на 50%.`;
    if (next.confidence < 60) feedback += ' Руководитель запросил перепроверку исходных данных.';
  }
  const period = state.period + 1;
  return {...state, period, chapter:last ? chapter : chapter+1, status:last ? 'complete' : 'active',
    metrics:next, history:[{period,chapter,choice:option.id,feedback,outcome,metrics:next},...state.history]};
}
