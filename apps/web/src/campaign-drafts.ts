import {useCallback,useEffect,useRef,useState} from 'react';

const DB = 'skilltools-drafts';
const STORE = 'campaign';
type Draft = { source:string; updatedAt:number };
function runRequest<T>(mode: IDBTransactionMode, action:(store:IDBObjectStore)=>IDBRequest<T>):Promise<T> {
  return new Promise((resolve,reject)=>{
    if(!('indexedDB' in window)){reject(new Error('IndexedDB unavailable'));return}
    const request=window.indexedDB.open(DB,1);
    request.onerror=()=>reject(request.error);
    request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains(STORE))request.result.createObjectStore(STORE)};
    request.onsuccess=()=>{
      const db=request.result;
      try{
        const transaction=db.transaction(STORE,mode);
        const result=action(transaction.objectStore(STORE));
        transaction.oncomplete=()=>{resolve(result.result);db.close()};
        transaction.onerror=transaction.onabort=()=>{reject(transaction.error);db.close()};
      }catch(error){db.close();reject(error)}
    };
  });
}
const loadDraft=(key:string)=>runRequest<Draft|undefined>('readonly',s=>s.get(key));
const saveDraft=(key:string,source:string)=>runRequest('readwrite',s=>s.put({source,updatedAt:Date.now()},key));
const removeDraft=(key:string)=>runRequest('readwrite',s=>s.delete(key));

/** Stores only a learner's draft, never credentials, grades or confirmed progress. */
export function useCampaignDraft(key:string,starter:string) {
  const [record,setRecord]=useState({key,source:starter});
  const active=useRef(key);
  active.current=key;
  const revision=useRef(0);
  // Maintain ordering even when a confirmed turn races a pending draft write.
  const queue=useRef(Promise.resolve<unknown>(undefined));
  const schedule=useCallback((effect:()=>Promise<unknown>)=>{
    queue.current=queue.current.catch(()=>undefined).then(effect).catch(()=>undefined);
  },[]);
  useEffect(()=>{
    const seq=++revision.current;
    let cancelled=false;
    setRecord({key,source:starter});
    if(key)void loadDraft(key).then(d=>{
      if(!cancelled&&seq===revision.current&&d&&typeof d.source==='string')setRecord({key,source:d.source});
    }).catch(()=>undefined);
    return()=>{cancelled=true};
  },[key,starter]);
  const setSource=useCallback((value:string)=>{
    const source=value.slice(0,4000);
    if(active.current===key){revision.current++;setRecord({key,source})}
    if(key)schedule(()=>saveDraft(key,source));
  },[key,schedule]);
  const clear=useCallback(()=>{
    if(active.current===key){revision.current++;setRecord({key,source:starter})}
    if(key)schedule(()=>removeDraft(key));
  },[key,starter,schedule]);
  return [record.key===key ? record.source : starter,setSource,clear] as const;
}
