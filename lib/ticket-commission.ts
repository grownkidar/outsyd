const commissionPolicy = {
  version: 'ngn-ticket-commission-v1',
  rateBasisPoints: 200n,
  capKobo: 100_000,
} as const;
const basisPointsPerUnit = 10_000n;

type TicketCommissionOrder = {
  status: string;
  method: string;
  price_kobo: number;
  quantity: number;
};

export function calculateTicketCommission(order: TicketCommissionOrder) {
  if (order.status !== 'paid' || (order.method !== 'card' && order.method !== 'bank_transfer')) return null;

  const { price_kobo: paidAmountKobo, quantity } = order;
  if (!Number.isSafeInteger(paidAmountKobo) || paidAmountKobo <= 0) {
    throw new RangeError('The paid order total must be a positive integer in kobo.');
  }
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
    throw new RangeError('Ticket quantity must be between 1 and 10.');
  }

  const total = BigInt(paidAmountKobo);
  const count = BigInt(quantity);
  const base = total / count;
  const extraKobo = Number(total % count);
  const tickets = Array.from({ length: quantity }, (_, index) => {
    // Earlier tickets in the order receive the remainder, one kobo at a time.
    const paid = base + (index < extraKobo ? 1n : 0n);
    const roundedCommission = (paid * commissionPolicy.rateBasisPoints + basisPointsPerUnit / 2n) / basisPointsPerUnit;
    return {
      paidAmountKobo: Number(paid),
      commissionKobo: Math.min(Number(roundedCommission), commissionPolicy.capKobo),
    };
  });

  return {
    policyVersion: commissionPolicy.version,
    paidAmountKobo,
    commissionKobo: tickets.reduce((total, ticket) => total + ticket.commissionKobo, 0),
    tickets,
  };
}
