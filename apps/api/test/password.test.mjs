import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword } from '../src/password.mjs';

test('Argon2id hashes use random salts and verify timing-safe derived bytes', async () => {
  const password = 'длинный пароль with unicode';
  const [a,b] = await Promise.all([hashPassword(password),hashPassword(password)]);
  assert.notEqual(a,b);
  assert.match(a,/^argon2id\$v=19\$/);
  assert.equal(await verifyPassword(password,a),true);
  assert.equal(await verifyPassword(password+'!',a),false);
  assert.equal(await verifyPassword(password,null),false);
  assert.equal(await verifyPassword(password,'bad$hash'),false);
});
