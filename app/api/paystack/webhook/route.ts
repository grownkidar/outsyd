import { z } from 'zod';
import { answer, getOrder, RequestError } from '@/lib/server/db';
import { validPaystackWebhook, verifyPayment } from '@/lib/server/payments';
import { handleProPaystack } from '@/lib/server/pro-billing';
import { handleTestTransferNotice } from '@/lib/server/payout-requests';
import { handleLiveTransferNotice } from '@/lib/server/live-payout-requests';
import { handleTicketFinanceNotice } from '@/lib/server/ticket-finance';
import { readBody } from '@/lib/server/request-body';

export function POST(request: Request) {
  return answer(async () => {
    const raw = await readBody(request,256*1024);
    if (!validPaystackWebhook(request.headers,raw)) throw new RequestError('Invalid webhook signature.',401);
    let event;
    try { event = JSON.parse(raw.toString('utf8')); }
    catch { throw new RequestError('Invalid webhook event.',400); }
    if (typeof event?.event !== 'string') throw new RequestError('Invalid webhook event.',400);
    const reference = typeof event.data?.reference === 'string' ? event.data.reference : '';
    const id = z.uuid().safeParse(reference.startsWith('outsyd-') ? reference.slice(7) : '');
    if (event.event === 'charge.success' && id.success) {
      const order = await getOrder(id.data);
      if (order && order.method !== 'eth') await verifyPayment(order);
    } else if (!await handleLiveTransferNotice(event.event,reference) && !await handleTestTransferNotice(event.event,reference) && !await handleTicketFinanceNotice(event)) {
      await handleProPaystack(event);
    }
    return { received: true };
  });
}
