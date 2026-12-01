import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chargeRecap, recapUsage } from '../services/usageLimits.js';

test('recaps count toward the burst and daily limits, and failed ones are given back', async () => {
  process.env.RECAP_RATE_LIMIT = '2';
  process.env.RECAP_DAILY_LIMIT = '3';
  const id = `test:usage:${Date.now()}`;
  const refundFirst = await chargeRecap(id);
  await chargeRecap(id);
  let usage = await recapUsage(id);
  assert.equal(usage.burst.used, 2);
  assert.equal(usage.daily.remaining, 1);
  await assert.rejects(chargeRecap(id), (error) => error.status === 429 && /in a row/.test(error.message));
  // A rejected attempt takes nothing, and a refund gives a slot back.
  usage = await recapUsage(id);
  assert.equal(usage.daily.used, 2);
  await refundFirst();
  await refundFirst(); // refunding twice is harmless
  usage = await recapUsage(id);
  assert.equal(usage.burst.used, 1);
  await chargeRecap(id);
  usage = await recapUsage(id);
  assert.equal(usage.daily.used, 2);
  delete process.env.RECAP_RATE_LIMIT;
  delete process.env.RECAP_DAILY_LIMIT;
});

test('the daily limit has its own message', async () => {
  process.env.RECAP_RATE_LIMIT = '10';
  process.env.RECAP_DAILY_LIMIT = '1';
  const id = `test:daily:${Date.now()}`;
  await chargeRecap(id);
  await assert.rejects(chargeRecap(id), (error) => error.status === 429 && /today’s recaps/.test(error.message));
  delete process.env.RECAP_RATE_LIMIT;
  delete process.env.RECAP_DAILY_LIMIT;
});
