import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';
import {gradeTech} from '../../packages/tech-grade/index.mjs';

export function createRunner(grade = gradeTech){
  return createServer({ headersTimeout:4000, requestTimeout:5000, maxHeaderSize:4096 }, async (req,res)=>{
    res.setHeader('content-type','application/json; charset=utf-8');
    res.setHeader('cache-control','no-store');
    res.setHeader('x-content-type-options','nosniff');
    const send=(status,body)=>{res.statusCode=status;res.end(JSON.stringify(body))};
    if(req.url==='/health'&&req.method==='GET')return send(200,{ok:true});
    if(req.url!=='/grade'||req.method!=='POST')return send(404,{error:'not-found'});
    if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']??''))return send(415,{error:'invalid-mime'});
    if(Number(req.headers['content-length']??0)>16000)return send(413,{error:'too-large'});
    try {
      let size=0;
      const parts=[];
      for await(const part of req){
        size+=part.length;
        if(size>16000){send(413,{error:'too-large'});req.destroy();return}
        parts.push(part);
      }
      let input;
      try{input=JSON.parse(Buffer.concat(parts).toString('utf8'))}catch{return send(400,{error:'invalid-json'})}
      if(!input||typeof input.trackId!=='string'||typeof input.chapterId!=='string'||typeof input.source!=='string')return send(400,{error:'invalid-input'});
      const result=await grade(input.trackId,input.chapterId,input.source);
      return send(200,result);
    }catch{
      return send(503,{error:'unavailable'});
    }
  });
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const server=createRunner();
  server.listen(Number(process.env.RUNNER_PORT??3100),process.env.RUNNER_HOST??'127.0.0.1');
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>server.close());
}
