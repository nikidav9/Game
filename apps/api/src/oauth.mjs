import { createHash } from 'node:crypto';
import { createToken, hashPassword } from './password.mjs';

export const oauthStateAge = 600;
const sessionAge = 604800;
const digest = value => createHash('sha256').update(value).digest('base64url');
const rand = /^[A-Za-z0-9_-]{43}$/;
const okSubject = /^[A-Za-z0-9._:-]{1,255}$/;
const canonicalEmail = value => {
  const email=typeof value==='string'?value.trim().toLowerCase():'';
  return email.length <= 254 && /^[^\s@\x00-\x1f<>,";:]+@[^\s@\x00-\x1f<>,";:]+\.[^\s@\x00-\x1f<>,";:]+$/u.test(email) ? email : null;
};
const trusted = Object.freeze({
  google:Object.freeze({
    authorize:'https://accounts.google.com/o/oauth2/v2/auth',
    token:'https://oauth2.googleapis.com/token',
    user:'https://openidconnect.googleapis.com/v1/userinfo',
    scope:'openid email'
  }),
  github:Object.freeze({
    authorize:'https://github.com/login/oauth/authorize',
    token:'https://github.com/login/oauth/access_token',
    user:'https://api.github.com/user',
    emails:'https://api.github.com/user/emails',
    scope:'user:email'
  })
});

export function loadOAuthProviders(env = process.env) {
  const providers = {};
  for (const [provider,endpoints] of Object.entries(trusted)) {
    const prefix=provider.toUpperCase()+'_OAUTH_';
    const clientId=env[prefix+'CLIENT_ID'], secret=env[prefix+'CLIENT_SECRET'];
    if (!clientId && !secret) continue;
    if (!/^[\x21-\x7e]{1,512}$/.test(clientId??'') || !/^[\x21-\x7e]{1,512}$/.test(secret??''))
      throw new Error('OAuth provider requires both client settings: '+provider);
    providers[provider]={...endpoints,clientId,secret};
  }
  return providers;
}

export function oauthCallback(origin,provider) {
  const base=new URL(origin);
  if (!['http:','https:'].includes(base.protocol) || base.origin!==origin || !Object.hasOwn(trusted,provider))
    throw new Error('OAuth requires an exact APP_ORIGIN and a known provider');
  return new URL('/api/v1/auth/oauth/'+provider+'/callback',base).href;
}

async function safeJson(fetcher,url,init) {
  const res=await fetcher(url,{...init,redirect:'error',signal:AbortSignal.timeout(4500)});
  if (!res.ok || !res.body) throw new Error('provider response unavailable');
  if (Number(res.headers.get('content-length'))>65536) {
    await res.body.cancel().catch(()=>{});
    throw new Error('provider response exceeds bounds');
  }
  let size=0;
  const bytes=[];
  for await (const chunk of res.body) {
    size+=chunk.length;
    if (size>65536) throw new Error('provider response exceeds bounds');
    bytes.push(chunk);
  }
  return JSON.parse(Buffer.concat(bytes).toString('utf8'));
}

function verifier(state,browser) {
  // Both independent random values are needed. Neither the verifier nor clear
  // state/browser token is stored in the database.
  return digest('SkillTools OAuth PKCE v1\n'+state+'\n'+browser);
}

async function profileFor(fetcher,provider,config,code,redirectUri,pkce) {
  const apiHeaders={accept:'application/json','user-agent':'SkillTools'};
  const form=new URLSearchParams({client_id:config.clientId,client_secret:config.secret,
    code,grant_type:'authorization_code',redirect_uri:redirectUri,code_verifier:pkce});
  const result=await safeJson(fetcher,config.token,{method:'POST',
    headers:{...apiHeaders,'content-type':'application/x-www-form-urlencoded'},body:form});
  const accessToken=result?.access_token;
  if (typeof accessToken!=='string' || !/^[A-Za-z0-9._~+\/=-]{6,4096}$/.test(accessToken)
    || (result.token_type && String(result.token_type).toLowerCase()!=='bearer'))
    throw new Error('provider token unavailable');
  const headers={...apiHeaders,authorization:'Bearer '+accessToken};
  const profile=await safeJson(fetcher,config.user,{headers});
  if (provider==='google') {
    const subject=typeof profile?.sub==='string' && okSubject.test(profile.sub) ? profile.sub : null;
    const email=profile?.email_verified===true ? canonicalEmail(profile.email) : null;
    return subject && email ? {subject,email} : null;
  }
  const subject=Number.isSafeInteger(profile?.id) && profile.id>0 ? String(profile.id) : null;
  if (!subject) return null;
  const emails=await safeJson(fetcher,config.emails,{headers});
  const primary=Array.isArray(emails) && emails.find(item=>item?.verified===true && item.primary===true);
  const email=primary && canonicalEmail(primary.email);
  return subject && email ? {subject,email} : null;
}

export function createOAuth({store,providers,origin,fetcher=fetch,log=console.error}) {
  const allowed=Object.keys(providers);
  for (const provider of allowed) oauthCallback(origin,provider);
  return {
    providers:allowed,
    async start(provider) {
      if (!Object.hasOwn(providers,provider)) return null;
      const config=providers[provider];
      const browser=createToken(), state=createToken();
      const challenge=digest(verifier(state,browser));
      const callback=oauthCallback(origin,provider);
      const url=new URL(config.authorize);
      url.search=new URLSearchParams({client_id:config.clientId,redirect_uri:callback,response_type:'code',
        scope:config.scope,state,code_challenge:challenge,code_challenge_method:'S256'}).toString();
      await store.createOAuthState(provider,state,browser,new Date(Date.now()+oauthStateAge*1000));
      return {browser,authorizationUrl:url.href};
    },
    async complete(provider,params,browser) {
      const bad={outcome:'failed',consumed:false};
      if (!Object.hasOwn(providers,provider) || !browser || !rand.test(browser)
        || params.getAll('state').length!==1 || !rand.test(params.get('state'))) return bad;
      const state=params.get('state');
      if (!await store.consumeOAuthState(provider,state,browser)) return bad;
      if (params.getAll('error').length===1 && params.get('error')==='access_denied' && !params.has('code'))
        return {outcome:'cancelled',consumed:true};
      const code=params.get('code');
      if (params.getAll('code').length!==1 || params.has('error') || typeof code!=='string' || !/^[\x21-\x7e]{1,2048}$/.test(code))
        return {outcome:'failed',consumed:true};
      try {
        const profile=await profileFor(fetcher,provider,providers[provider],code,
          oauthCallback(origin,provider),verifier(state,browser));
        if (!profile) return {outcome:'not-verified',consumed:true};
        const token=createToken();
        const passwordHash=await hashPassword(createToken());
        const account=await store.createOAuthSession(provider,profile,token,new Date(Date.now()+sessionAge*1000),passwordHash);
        if (!account) return {outcome:'account-exists',consumed:true};
        return {outcome:'success',consumed:true,token};
      } catch {
        log('SkillTools OAuth exchange could not be completed');
        return {outcome:'failed',consumed:true};
      }
    },
    landing(outcome) {
      const url=new URL(origin);
      const value=['success','account-exists','not-verified','failed','cancelled'].includes(outcome) ? outcome : 'failed';
      url.hash=new URLSearchParams({oauth:value}).toString();
      return url.href;
    }
  };
}
