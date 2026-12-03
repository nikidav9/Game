import http from 'k6/http';
import { check, sleep } from 'k6';
import execution from 'k6/execution';

const origin=__ENV.SKILLTOOLS_URL;
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) throw new Error('Use the isolated IPv4 loopback instance only.');
const accounts=JSON.parse(__ENV.SKILLTOOLS_OPS_SESSIONS||'[]');
if (accounts.length!==4) throw new Error('Expected four synthetic local accounts.');
export const options={
  vus:4,
  duration:'12s',
  maxRedirects:0,
  thresholds:{
    http_req_failed:['rate<0.01'],
    http_req_duration:['p(95)<600'],
    checks:['rate>0.99'],
  },
};

export default function(){
  const {cookie,id}=accounts[execution.vu.idInTest-1];
  const shell=http.get(origin+'/');
  const health=http.get(origin+'/api/v1/health');
  const worlds=http.get(origin+'/api/v1/worlds',{headers:{Cookie:cookie}});
  check(shell,{'public shell 200':r=>r.status===200&&r.body.includes('SkillTools')});
  check(health,{'health 200':r=>r.status===200&&r.json('ok')===true});
  check(worlds,{'private DB read 200, owner world only':r=>r.status===200&&r.json().length===1&&r.json()[0].id===id});
  sleep(.5);
}
