import {useEffect,useRef,useState} from 'react';
type Api=<T>(path:string,method?:string,body?:unknown)=>Promise<T>;
type Plan={id:string;name:string;available:boolean;features:string[]};
type Plans={billingEnabled:false;plans:Plan[]};
type Entitlements={plan:'free'|'pro-preview';entitlements:{resource:string;expiresAt?:string|null}[];billingEnabled:false};
type Props={api:Api;signedIn:boolean;onSignIn:()=>void;onPractice:()=>void};
const errorText=(error:unknown)=>error instanceof Error&&error.message!=='Failed to fetch'?error.message:'Не удалось связаться с сервером.';
export default function PlanPanel({api,signedIn,onSignIn,onPractice}:Props){
  const [catalog,setCatalog]=useState<Plans|null>(null);
  const [entitlements,setEntitlements]=useState<Entitlements|null>(null);
  const [loading,setLoading]=useState(true);
  const [pending,setPending]=useState(false);
  const [error,setError]=useState('');
  const [feedback,setFeedback]=useState('');
  const alive=useRef(false);
  const busy=useRef(false);
  const version=useRef(0);
  useEffect(()=>{
    alive.current=true;
    const generation=++version.current;
    setLoading(true);setError('');setEntitlements(null);
    const plans=api<Plans>('/plans');
    const grant=signedIn?api<Entitlements>('/me/entitlements'):Promise.resolve(null);
    void Promise.allSettled([plans,grant]).then(([a,b])=>{
      if(!alive.current||generation!==version.current)return;
      if(a.status==='fulfilled')setCatalog(a.value);
      if(b.status==='fulfilled')setEntitlements(b.value);
      else setError(errorText(b.reason));
      setLoading(false);
    });
    return()=>{alive.current=false;version.current++;};
  },[api,signedIn]);
  const active=signedIn&&entitlements?.plan==='pro-preview';
  async function activate(){
    if(!signedIn||active||busy.current||loading)return;
    const generation=version.current;
    busy.current=true;setPending(true);setError('');setFeedback('');
    try{
      const answer=await api<Entitlements>('/me/entitlements/pro-preview','POST');
      if(!alive.current||generation!==version.current)return;
      setEntitlements(answer);
      if(answer.plan==='pro-preview')setFeedback('Бесплатный доступ активирован и сохранён в аккаунте.');
      else setError('Сервер пока не подтвердил доступ. Попробуй ещё раз.');
    }catch(error){if(alive.current&&generation===version.current)setError(errorText(error));}
    finally{busy.current=false;if(alive.current&&generation===version.current)setPending(false);}
  }
  return <section className="panel" aria-label="Бесплатный доступ к мастерским Pro">
    <h2>Бесплатный доступ к Pro</h2>
    <p>Открой продвинутые профессиональные мастерские для этого аккаунта. Оплаты, подписки и банковской карты не требуется.</p>
    <p>Все девять стандартных кампаний остаются бесплатными. Продвинутые стандартные вакансии по-прежнему открываются за учебные навыки.</p>
    {catalog?.plans?.length ? <div className="catalog-grid">{catalog.plans.map(plan=><article className="job-card" key={plan.id}><h3>{plan.id==='pro'?'Мастерские Pro':plan.name}</h3><ul>{plan.features.map(feature=><li key={feature}>{feature}</li>)}</ul></article>)}</div>:null}
    {error&&<p role="alert" className="notice">{error}</p>}
    {feedback&&<p role="status" className="feedback">{feedback}</p>}
    {active?<><p>Бесплатный доступ активен.</p><button className="gold-button" onClick={onPractice}>Открыть мастерские Pro</button></>
      :signedIn?<button className="gold-button" disabled={loading||pending} onClick={()=>void activate()}>{pending?'Активируем…':loading?'Проверяем доступ…':'Активировать бесплатный доступ'}</button>
      :<button className="gold-button" onClick={onSignIn}>Войти для бесплатной активации</button>}
  </section>;
}
