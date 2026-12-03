export type CafeDemoChoice='nearby'|'wide';
export type CafeTrial={choice:CafeDemoChoice;localId:string};
export const CAFE_TRIAL_KEY='skilltools-cafe-trial-v1';
export const isCafeChoice=(value:unknown):value is CafeDemoChoice=>value==='nearby'||value==='wide';

export function readCafeTrial():CafeTrial|null{
  try {
    const raw=localStorage.getItem(CAFE_TRIAL_KEY);
    if(!raw)return null;
    const value=JSON.parse(raw);
    if(!value||Object.keys(value).length!==2||!isCafeChoice(value.choice)||
      typeof value.localId!=='string'||!/^[a-zA-Z0-9._:-]{8,128}$/.test(value.localId))return null;
    return {choice:value.choice,localId:value.localId};
  }catch{return null;}
}
export function keepCafeTrial(choice:CafeDemoChoice){
  const before=readCafeTrial();
  const draft:CafeTrial=before?.choice===choice?before:{
    choice,localId:globalThis.crypto?.randomUUID?.()??'demo-'+Date.now()+'-'+Math.random().toString(36).slice(2),
  };
  try{localStorage.setItem(CAFE_TRIAL_KEY,JSON.stringify(draft));return {draft,persisted:true};}
  catch{return {draft,persisted:false};}
}
export function forgetCafeTrial(id:string){
  try{if(readCafeTrial()?.localId===id)localStorage.removeItem(CAFE_TRIAL_KEY);}catch{/* Nothing to clear in storage. */}
}
