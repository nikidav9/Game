import {useEffect,useState} from 'react';
type Api=<T>(path:string,method?:string,body?:unknown)=>Promise<T>;
type Plans={billingEnabled:boolean;plans:{id:string;name:string;available:boolean;features:string[]}[]};
type Entitlements={plan:string;entitlements:{resource:string;expiresAt?:string}[]};
export default function PlanPanel({api,signedIn}:{api:Api;signedIn:boolean}){
  const [data,setData]=useState<Plans|null>(null),[grants,setGrants]=useState<Entitlements|null>(null),[error,setError]=useState(false);
  useEffect(()=>{let live=true;void api<Plans>('/plans').then(x=>{if(live)setData(x)}).catch(()=>{if(live)setError(true)});
    if(signedIn)void api<Entitlements>('/me/entitlements').then(x=>{if(live)setGrants(x)}).catch(()=>undefined);
    return()=>{live=false};
  },[api,signedIn]);
  return <section className="panel"><h2>Бесплатный доступ и Pro</h2>{error?<p role="alert">Тарифы временно недоступны.</p>:data?<><p>Оплата не подключена. Текущие девять кампаний доступны бесплатно; продвинутые позиции открываются за учебный прогресс.</p><div className="catalog-grid">{data.plans.map(p=><article className="job-card" key={p.id}><h3>{p.name}</h3><p>{p.available?'Доступно':'Планируется'}</p><ul>{p.features.map(x=><li key={x}>{x}</li>)}</ul></article>)}</div>{grants?.entitlements.some(e=>e.resource==='pro-preview')&&<p>Для аккаунта включён предварительный доступ к разделу Pro. Денежных списаний нет.</p>}</>:<p aria-busy="true">Загрузка тарифов…</p>}</section>;
}
