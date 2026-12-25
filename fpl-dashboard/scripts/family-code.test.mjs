import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHmac, randomBytes } from 'node:crypto';
import { wrappingKey, parameters, hex, openEnvelope } from '../public/family-files/access.js';

test('Short codes require both the matching code and the service', async () => {
  const master = randomBytes(32), salt = randomBytes(16), iv = randomBytes(12);
  const sample = randomBytes(8).toString('hex');
  const server = randomBytes(32);
  const answer = challenge => {
    assert.match(challenge, /^[0-9a-f]{64}$/);
    return createHmac('sha256', server).update(Buffer.from(challenge, 'hex')).digest('hex');
  };
  const key = await wrappingKey(sample, salt, answer);
  const box = {
    version:1, salt:hex(salt), iv:hex(iv),
    sealed:hex(await crypto.subtle.encrypt(parameters(iv), key, master))
  };
  const result = await openEnvelope(' '+sample+' ', box, answer);
  assert(Buffer.from(result).equals(master));
  await assert.rejects(openEnvelope(sample+'x', box, answer), { name:'OperationError' });
  await assert.rejects(openEnvelope(sample, box, () => hex(randomBytes(32))), { name:'OperationError' });
  await assert.rejects(openEnvelope(sample, { ...box, iv:hex(randomBytes(12)) }, answer), { name:'OperationError' });
  await assert.rejects(openEnvelope(sample, { ...box, sealed:'bad' }, answer));
});
