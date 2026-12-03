import {DEFAULT_MARKETING_CONFIG,createMarketingConfig} from '../../../packages/world-engine/marketing.mjs';
import {Problem} from './problems.mjs';

export const MARKETING_CONFIG_PATH='/admin/marketing-config';
const bounds=Object.freeze({
  initialBudget:[0,100000],dailyBaseVisitors:[0,500],initialTrust:[0,100],
  averageCheck:[1,10000],grossMargin:[0,1],weeklyOperatingCosts:[0,500000],
  dailyCapacity:[1,500],maximumWeeklyAdBudget:[0,50000],crisisAdBudget:[0,50000],seoDelay:[1,48],
});
const keys=Object.keys(bounds);
const bad=() => new Problem(400,'INVALID_MARKETING_CONFIG','Проверь числовые настройки кафе, его вместимость и лимиты.');
const forbidden=()=>new Problem(403,'ADMIN_FORBIDDEN','Настройка экономики доступна только администратору.');
const conflict=()=>new Problem(409,'MARKETING_CONFIG_CONFLICT','Экономика уже изменена. Обнови данные.');
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  (Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);
const exact=(value,expected)=>plain(value)&&Object.keys(value).length===expected.length&&
  expected.every(key=>Object.hasOwn(value,key));
const currentSql='SELECT version,config FROM skilltools_marketing_config_revisions ORDER BY version DESC LIMIT 1';
async function current(queryable){
  const {rows:[row]}=await queryable.query(currentSql);
  return row??{version:0,config:{...DEFAULT_MARKETING_CONFIG}};
}
async function assertAdmin(queryable,id,{lock=false}={}){
  const {rows:[entry]}=await queryable.query('SELECT role FROM skilltools_users WHERE id=$1'+(lock?' FOR SHARE':''),[id]);
  if(entry?.role!=='administrator')throw forbidden();
}
export function normalizeMarketingConfig(input){
  if(!exact(input,keys))throw bad();
  for(const key of keys){
    const value=input[key],[min,max]=bounds[key];
    if(!Number.isFinite(value)||value<min||value>max||
      (key==='grossMargin'?value<=0:!Number.isSafeInteger(value)))throw bad();
  }
  if(input.crisisAdBudget>input.maximumWeeklyAdBudget)throw bad();
  try{return createMarketingConfig(input)}catch{throw bad()}
}
export function createCafeTuning(pool){
  return {
    current:()=>current(pool),
    async handle({user,method,body}){
      if(method==='GET'){
        // One database statement observes privileges and latest config together.
        const {rows:[row]}=await pool.query(`
          SELECT u.role,m.version,m.config FROM skilltools_users AS u
          LEFT JOIN LATERAL (${currentSql}) AS m ON true WHERE u.id=$1`,[user.id]);
        if(row?.role!=='administrator')throw forbidden();
        return {version:row.version??0,config:row.config??{...DEFAULT_MARKETING_CONFIG}};
      }
      if(method!=='PATCH')throw new Problem(405,'METHOD_NOT_ALLOWED','Метод не поддерживается.');
      const client=await pool.connect();
      try{
        await client.query('BEGIN');
        await assertAdmin(client,user.id,{lock:true});
        if(!exact(body,['expectedVersion','config'])||!Number.isSafeInteger(body.expectedVersion)||
          body.expectedVersion<0||body.expectedVersion>=2147483647)throw bad();
        const config=normalizeMarketingConfig(body.config);
        await client.query('SELECT pg_advisory_xact_lock(626361811)');
        const before=await current(client);
        if(before.version!==body.expectedVersion)throw conflict();
        if(keys.every(key=>before.config[key]===config[key])){
          await client.query('COMMIT');
          return before;
        }
        const {rows:[saved]}=await client.query(
          'INSERT INTO skilltools_marketing_config_revisions(version,config,actor_user_id) VALUES($1,$2,$3) RETURNING version,config',
          [before.version+1,config,user.id]);
        await client.query('COMMIT');
        return saved;
      }catch(error){await client.query('ROLLBACK').catch(()=>undefined);throw error}
      finally{client.release()}
    },
  };
}
