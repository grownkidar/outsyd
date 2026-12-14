import { z } from 'zod';
import { answer, getOrder, RequestError } from '@/lib/server/db';
import { validPaystackWebhook, verifyPayment } from '@/lib/server/payments';
import { handleProPaystack } from '@/lib/server/pro-billing';

export function POST(request: Request) {
  return answer(async () => {
    const raw = await request.text();
    if (!validPaystackWebhook(request.headers,raw)) throw new RequestError('Invalid webhook signature.',401);
    const event = JSON.parse(raw);
    if (typeof event?.event !== 'string') throw new RequestError('Invalid webhook event.',400);
    const reference = typeof event.data?.reference === 'string' ? event.data.reference : '';
    const id = z.uuid().safeParse(reference.startsWith('outsyd-') ? reference.slice(7) : '');
    if (event.event === 'charge.success' && id.success) {
      const order = await getOrder(id.data);
      if (order && order.method !== 'eth') await verifyPayment(order);
    } else await handleProPaystack(event);
    return { received: true };
  });
}
