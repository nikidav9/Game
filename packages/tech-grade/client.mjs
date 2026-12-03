import {GraderUnavailable,gradeTech} from './index.mjs';

export function configuredGrader(base = process.env.GRADER_URL) {
  if(!base)return gradeTech;
  const url=new URL(base);
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||url.pathname!=='/')throw new Error('GRADER_URL must be a fixed service origin');
  return async (trackId,chapterId,source)=>{
    try{
      const response=await fetch(new URL('/grade',url),{
        method:'POST',headers:{'content-type':'application/json'},redirect:'error',
        signal:AbortSignal.timeout(4200),body:JSON.stringify({trackId,chapterId,source}),
      });
      if(!response.ok)throw new GraderUnavailable();
      const parts=[];
      let size=0;
      for await(const part of response.body){
        size+=part.length;
        if(size>24000)throw new GraderUnavailable();
        parts.push(part);
      }
      const result=JSON.parse(Buffer.concat(parts).toString('utf8'));
      if(typeof result?.passed!=='boolean'||typeof result?.message!=='string')throw new GraderUnavailable();
      return result;
    }catch{
      throw new GraderUnavailable();
    }
  };
}
