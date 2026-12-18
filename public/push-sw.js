self.addEventListener('push',event=>{
  let notice;
  try { notice = event.data?.json(); } catch { return; }
  if (typeof notice?.title!=='string' || typeof notice.id!=='string') return;
  const target = safeTarget(notice.href);
  event.waitUntil(self.registration.showNotification(notice.title,{
    body:typeof notice.body==='string' ? notice.body : '',
    icon:'/pwa/icon-192.png',badge:'/pwa/notification-badge.png',tag:notice.id,data:{href:target.href},
    ...(notice.silent===true && {silent:true}),
  }));
});

self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const target = safeTarget(event.notification.data?.href);
  event.waitUntil((async()=>{
    const windows = await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const exact = windows.find(client=>client.url===target.href);
    if (exact) { await exact.focus(); return; }
    const app = windows.find(client=>new URL(client.url).origin===self.location.origin);
    if (app) {
      const page = await app.navigate(target.href).catch(()=>null);
      if (page) { await page.focus(); return; }
    }
    await self.clients.openWindow(target.href);
  })());
});

function safeTarget(href) {
  let url;
  try { if (typeof href==='string') url = new URL(href,self.location.origin); } catch {}
  if (url?.origin===self.location.origin && (url.pathname.startsWith('/events/') || ['/tickets','/notifications'].includes(url.pathname))) {
    return url;
  }
  return new URL('/notifications',self.location.origin);
}
