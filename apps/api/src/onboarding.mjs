import {randomUUID} from 'node:crypto';
import {cafeDemoChoices} from '../../../content/cafe-demo.mjs';
import {Problem} from './problems.mjs';
import {assertGameAllowed} from './moderation.mjs';

const choices=new Map(cafeDemoChoices.map(choice=>[choice.id,choice.decision]));
const used=()=>new Problem(409,'DEMO_ALREADY_TRANSFERRED','Демо уже переносили в этот аккаунт.');

export function createOnboarding(pool,engine) {
  return {
    async transferCafe(userId,profile,choiceId) {
      const decision=choices.get(choiceId);
      if(!decision)throw new Problem(400,'INVALID_DEMO_CHOICE','Выбери одну из двух стратегий демо.');
      const client=await pool.connect();
      try {
        await client.query('BEGIN');
        const owner=await client.query('SELECT id FROM skilltools_users WHERE id=$1 FOR UPDATE',[userId]);
        if(!owner.rowCount)throw new Problem(401,'AUTH_REQUIRED','Войди, чтобы продолжить.');
        await assertGameAllowed(client,userId);
        const {rows:[receipt]}=await client.query('SELECT world_id,choice_id FROM skilltools_onboarding_transfers WHERE user_id=$1',[userId]);
        if(receipt) {
          if(receipt.choice_id!==choiceId||!receipt.world_id)throw used();
          const {rows:[world]}=await client.query('SELECT id,state,version,profile FROM skilltools_worlds WHERE id=$1 AND user_id=$2',[receipt.world_id,userId]);
          if(!world)throw used();
          await client.query('COMMIT');
          return world;
        }
        const found=await client.query(`SELECT 1 FROM skilltools_worlds WHERE user_id=$1
          AND profile->>'profession'='marketing' AND profile->>'campaign'='cafe' LIMIT 1`,[userId]);
        if(found.rowCount)throw new Problem(409,'CAFE_ALREADY_EXISTS','Кофейня уже есть. Перенос демо её не изменит.');
        // Neither the result nor any simulation input comes from the browser.
        // The imported world is the first confirmed turn, with the same
        // checkpoint ledger shape as a regular turn.
        const state=engine.advanceWorld(engine.initialWorld(),decision);
        const {rows:[world]}=await client.query(`INSERT INTO skilltools_worlds(id,user_id,profile,state,version)
          VALUES($1,$2,$3,$4,1) RETURNING id,state,version,profile`,[randomUUID(),userId,profile,state]);
        await client.query(`INSERT INTO skilltools_decisions(world_id,idempotency_key,expected_version,input,result)
          VALUES($1,$2,0,$3,$4)`,[world.id,'onboarding:'+userId,decision,world]);
        await client.query(`INSERT INTO skilltools_onboarding_transfers(user_id,world_id,choice_id)
          VALUES($1,$2,$3)`,[userId,world.id,choiceId]);
        await client.query('COMMIT');
        return world;
      } catch(error) {
        await client.query('ROLLBACK').catch(()=>{});
        throw error;
      } finally {client.release();}
    }
  };
}
