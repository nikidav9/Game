import http from 'k6/http';
import {check,sleep} from 'k6';
const origin=__ENV.SKILLTOOLS_URL||'http://127.0.0.1:5173';
if(!/^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/.test(origin))throw new Error('Use an isolated local test instance.');
export const options={vus:4,duration:'12s',thresholds:{http_req_failed:['rate<0.01'],http_req_duration:['p(95)<600'],checks:['rate>0.99']}};
export default function(){
  const shell=http.get(origin+'/');
  const health=http.get(origin+'/api/v1/health');
  check(shell,{'public shell 200':r=>r.status===200});
  check(health,{'health 200':r=>r.status===200&&r.json('ok')===true});
  sleep(.5);
}
