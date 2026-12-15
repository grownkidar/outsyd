import { answer,RequestError } from '@/lib/server/db';
import { authorizedPushWorker,deliverWebPush,pushConfig } from '@/lib/server/web-push';

export function POST(request:Request) {
  return answer(async()=>{
    const config = pushConfig();
    if (!config || !authorizedPushWorker(request.headers.get('authorization'),config.cronSecret)) {
      throw new RequestError('Not found.',404);
    }
    return deliverWebPush(config);
  });
}
