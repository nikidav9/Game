import {techDatasets} from '../../../content/tech-tracks.mjs';

export const publicDataset = techDatasets.sql;
export const schema = {
  products:{id:'TEXT',name:'TEXT',price:'INTEGER',cost:'INTEGER'},
  orders:{id:'TEXT',customer_id:'TEXT',product_id:'TEXT',quantity:'INTEGER',status:'TEXT',date:'TEXT'},
  returns:{id:'TEXT',order_id:'TEXT',quantity:'INTEGER'},
  ads:{product_id:'TEXT',spend:'INTEGER'},
  customers:{id:'TEXT',joined:'TEXT',channel:'TEXT'},
  subscriptions:{customer_id:'TEXT',start_date:'TEXT',status:'TEXT'},
  employees:{id:'TEXT',department:'TEXT'},
};

export const privateDatasets = [1,2].map(n => ({
  products:[
    {id:'x',name:'Набор',price:90+n,cost:22},
    {id:'a',name:'Сумка',price:60,cost:42+n},
    {id:'u',name:'Без заказов',price:100,cost:40},
  ],
  orders:[
    {id:'q9',customer_id:'w',product_id:'a',quantity:7,status:'paid',date:'2026-03-01'},
    {id:'q2',customer_id:'w',product_id:'x',quantity:3+n,status:'paid',date:'2026-03-02'},
    {id:'q3',customer_id:'w',product_id:'u',quantity:99,status:'cancelled',date:'2026-03-03'},
    {id:'q1',customer_id:'w',product_id:n===1?'a':'x',quantity:2,status:'paid',date:'2026-03-04'},
  ],
  returns:[
    {id:'r10',order_id:'q9',quantity:2},
    {id:'r11',order_id:'q9',quantity:1},
    {id:'r12',order_id:'q3',quantity:8},
    ...(n===2?[{id:'r13',order_id:'q2',quantity:1}]:[]),
  ],
  ads:[{product_id:'a',spend:135},{product_id:'a',spend:83},...(n===2?[{product_id:'x',spend:9}]:[])],
  customers:[{id:'w',joined:'2026-03-01',channel:'organic'}],
  subscriptions:[], employees:[],
}));

export const specs = {
  filter:{columns:['id','product_id','quantity'],ordered:true},
  category:{columns:['product_id','units','revenue']},
  margins:{columns:['product_id','revenue','refunds','cost','ad_spend','contribution']},
};

export function expected(chapter, dataset) {
  const paid = dataset.orders.filter(row=>row.status==='paid');
  if (chapter==='filter') return [...paid].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)
    .map(row=>[row.id,row.product_id,row.quantity]);
  const products = new Map(dataset.products.map(row=>[row.id,row]));
  const totals = new Map();
  for (const order of paid) {
    const product = products.get(order.product_id);
    const v = totals.get(product.id) ?? {units:0,revenue:0,refunds:0,cost:0};
    const returned = dataset.returns.filter(row=>row.order_id===order.id).reduce((sum,row)=>sum+row.quantity,0);
    v.units += order.quantity;
    v.revenue += order.quantity*product.price;
    v.refunds += returned*product.price;
    v.cost += (order.quantity-returned)*product.cost;
    totals.set(product.id,v);
  }
  return [...totals].map(([id,v])=>{
    if (chapter==='category') return [id,v.units,v.revenue];
    const ads = dataset.ads.filter(row=>row.product_id===id).reduce((sum,row)=>sum+row.spend,0);
    return [id,v.revenue,v.refunds,v.cost,ads,v.revenue-v.refunds-v.cost-ads];
  });
}
