import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateTicketCommission } from '../lib/ticket-commission.ts';

const paidOrder = { status: 'paid', method: 'card', price_kobo: 500_000, quantity: 1 };

test('ticket commission applies 2% and caps each ticket at ₦1,000', () => {
  for (const [priceKobo, quantity, expectedCommissionKobo] of [
    [200_000, 1, 4_000],
    [500_000, 1, 10_000],
    [1_000_000, 1, 20_000],
    [5_000_000, 1, 100_000],
    [10_000_000, 1, 100_000],
    [500_000, 4, 40_000],
    [6_000_000, 4, 400_000],
  ]) {
    const result = calculateTicketCommission({ ...paidOrder, price_kobo: priceKobo * quantity, quantity });
    assert.equal(result.policyVersion, 'ngn-ticket-commission-v1');
    assert.equal(result.commissionKobo, expectedCommissionKobo);
    assert.equal(result.tickets.length, quantity);
    assert.ok(result.tickets.every(ticket => ticket.commissionKobo === expectedCommissionKobo / quantity));
  }
});

test('commission uses the confirmed discounted NGN total and allocates every kobo', () => {
  assert.equal(calculateTicketCommission({ ...paidOrder, price_kobo: 450_000 }).commissionKobo, 9_000);

  const result = calculateTicketCommission({ ...paidOrder, method: 'bank_transfer', price_kobo: 899_999, quantity: 2 });
  assert.deepEqual(result.tickets, [
    { paidAmountKobo: 450_000, commissionKobo: 9_000 },
    { paidAmountKobo: 449_999, commissionKobo: 9_000 },
  ]);
  assert.equal(result.tickets.reduce((total, ticket) => total + ticket.paidAmountKobo, 0), result.paidAmountKobo);
  assert.equal(result.commissionKobo, 18_000);
});

test('commission rounds a half kobo up separately for each ticket', () => {
  const result = calculateTicketCommission({ ...paidOrder, price_kobo: 10_050, quantity: 2 });
  assert.deepEqual(result.tickets, [
    { paidAmountKobo: 5_025, commissionKobo: 101 },
    { paidAmountKobo: 5_025, commissionKobo: 101 },
  ]);
  assert.equal(result.commissionKobo, 202);

  const uneven = calculateTicketCommission({ ...paidOrder, price_kobo: 10_049, quantity: 2 });
  assert.deepEqual(uneven.tickets.map(ticket => ticket.commissionKobo), [101, 100]);
  assert.equal(uneven.commissionKobo, 201);
});

test('only confirmed NGN ticket payments qualify for commission', () => {
  for (const status of ['pending', 'failed', 'expired', 'payment_review']) {
    assert.equal(calculateTicketCommission({ ...paidOrder, status }), null);
  }
  assert.equal(calculateTicketCommission({ ...paidOrder, method: 'grant', price_kobo: 0 }), null);
  assert.equal(calculateTicketCommission({ ...paidOrder, method: 'eth' }), null);
  assert.equal(calculateTicketCommission({ ...paidOrder, method: 'test' }), null);
});

test('invalid totals and ticket quantities are rejected', () => {
  for (const price_kobo of [0, -1, 100.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => calculateTicketCommission({ ...paidOrder, price_kobo }), RangeError);
  }
  for (const quantity of [0, -1, 1.5, 11]) {
    assert.throws(() => calculateTicketCommission({ ...paidOrder, quantity }), RangeError);
  }
});
