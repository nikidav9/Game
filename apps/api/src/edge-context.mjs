import {isIP} from 'node:net';

const forwarded = 'x-skilltools-client-ip';
const prefix = '/api/v1';
const buckets = [0.005,0.01,0.025,0.05,0.1,0.25,0.5,1,2.5,5,10,30];
const classes = ['2xx','3xx','4xx','5xx','abort','other'];
const scopes = ['auth','worlds','account','health','catalog','experience','admin','other'];

function literalIP(value) {
  if (typeof value !== 'string'||value.trim()!==value) return null;
  const family=isIP(value);
  if (family===4) return value;
  if (family!==6||value.includes('%')) return null;
  const canonical=new URL('http://['+value+']/').hostname.slice(1,-1);
  const mapped=canonical.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (!mapped) return canonical;
  const a=parseInt(mapped[1],16), b=parseInt(mapped[2],16);
  return [a>>8,a&255,b>>8,b&255].join('.');
}

function routeScope(raw='') {
  const clean=raw.split('?')[0];
  const base=clean.startsWith(prefix+'/')?clean.slice(prefix.length+1).split('/')[0]:'';
  switch(base) {
    case 'auth': return 'auth';
    case 'worlds': return 'worlds';
    case 'me': return 'account';
    case 'health': return 'health';
    case 'catalog': return 'catalog';
    case 'experience': return 'experience';
    case 'admin': return 'admin';
    default: return 'other';
  }
}

function boundedProbe(operation,timeoutMs) {
  let pending;
  return async () => {
    const started=performance.now();
    // Keep at most one underlying check per dependency, even after a timeout.
    if (!pending) {
      pending=Promise.resolve().then(operation).then(value=>value===true,()=>false);
      void pending.finally(()=>{pending=undefined;});
    }
    let timer;
    try {
      const ok=await Promise.race([pending,new Promise(resolve=>{timer=setTimeout(()=>resolve(false),timeoutMs);})]);
      return {ok,ms:Math.round(performance.now()-started)};
    } finally { clearTimeout(timer); }
  };
}

export function createEdgeContext({trustedPeer,checkDatabase,checkRunner,readyTimeoutMs=750,readyCacheMs=1000}={}) {
  const trust=trustedPeer===undefined||trustedPeer===''?null:literalIP(trustedPeer);
  if (trust===null&&trustedPeer!==undefined&&trustedPeer!=='') {
    throw new TypeError('TRUSTED_EDGE_IP must be one exact literal IP address');
  }
  if (!Number.isInteger(readyTimeoutMs)||readyTimeoutMs<1||readyTimeoutMs>3000||
      !Number.isInteger(readyCacheMs)||readyCacheMs<0||readyCacheMs>5000) {
    throw new TypeError('Invalid readiness probe timing');
  }
  const databaseProbe=typeof checkDatabase==='function'?boundedProbe(checkDatabase,readyTimeoutMs):null;
  const runnerProbe=typeof checkRunner==='function'?boundedProbe(checkRunner,readyTimeoutMs):null;
  let active=0, measured=0, readyInflight, cachedReady;
  const counts=Object.fromEntries(scopes.map(scope=>[scope,
    {status:Object.fromEntries(classes.map(x=>[x,0])),count:0,sum:0,bucket:buckets.map(()=>0)}]));

  function clientAddress(req) {
    const peer=literalIP(req.socket?.remoteAddress);
    if (!trust||peer!==trust) return peer??'unknown';
    const values=req.headersDistinct?.[forwarded];
    if (values!==undefined&&values.length!==1) return peer;
    const claim=values?.[0]??req.headers?.[forwarded];
    return literalIP(claim)??peer;
  }

  function canOperate(req) {
    const peer=literalIP(req.socket?.remoteAddress);
    return (peer==='127.0.0.1'||peer==='::1')&&req.headers?.[forwarded]===undefined;
  }

  function observe(req,res) {
    if ((req.url??'').startsWith(prefix+'/internal/')) return;
    const started=performance.now();
    const scope=counts[routeScope(req.url)];
    active++;
    let completed=false;
    const done=()=>{
      if(completed) return;
      completed=true;
      active--;
      measured++;
      const duration=(performance.now()-started)/1000;
      const status = res.writableFinished ? Math.floor(res.statusCode/100)+'xx' : 'abort';
      scope.status[Object.hasOwn(scope.status,status)?status:'other']++;
      scope.count++;
      scope.sum+=duration;
      for(let i=0;i<buckets.length;i++) if(duration<=buckets[i]) scope.bucket[i]++;
    };
    res.once('finish',done);
    res.once('close',done);
  }

  async function readiness() {
    if(cachedReady&&performance.now()-cachedReady.at<readyCacheMs) return cachedReady.value;
    if(!readyInflight) readyInflight=Promise.all([
      databaseProbe?.()??{ok:false,ms:0},runnerProbe?.()??{ok:null,ms:0},
    ]).then(([database,runner])=>{
      const value={ok:database.ok&&runner.ok!==false,dependencies:{database,runner}};
      cachedReady={value,at:performance.now()};
      return value;
    }).finally(()=>{readyInflight=undefined;});
    return readyInflight;
  }

  function metrics() {
    const lines=[
      '# TYPE skilltools_http_in_flight gauge',
      'skilltools_http_in_flight '+active,
      '# TYPE skilltools_http_measured_total counter',
      'skilltools_http_measured_total '+measured,
      '# TYPE skilltools_node_uptime_seconds gauge',
      'skilltools_node_uptime_seconds '+process.uptime().toFixed(3),
      '# TYPE skilltools_node_resident_bytes gauge',
      'skilltools_node_resident_bytes '+process.memoryUsage.rss(),
      '# TYPE skilltools_http_requests_total counter',
    ];
    for (const [scope,value] of Object.entries(counts)) for(const [status,n] of Object.entries(value.status)) {
      lines.push(`skilltools_http_requests_total{scope="${scope}",status_class="${status}"} ${n}`);
    }
    lines.push('# TYPE skilltools_http_request_duration_seconds histogram');
    for (const [scope,value] of Object.entries(counts)) {
      for (let i=0;i<buckets.length;i++) {
        lines.push(`skilltools_http_request_duration_seconds_bucket{scope="${scope}",le="${buckets[i]}"} ${value.bucket[i]}`);
      }
      lines.push(
        `skilltools_http_request_duration_seconds_bucket{scope="${scope}",le="+Inf"} ${value.count}`,
        `skilltools_http_request_duration_seconds_sum{scope="${scope}"} ${value.sum.toFixed(7)}`,
        `skilltools_http_request_duration_seconds_count{scope="${scope}"} ${value.count}`,
      );
    }
    return lines.join('\n')+'\n';
  }

  return {observe,clientAddress,canOperate,readiness,metrics};
}
