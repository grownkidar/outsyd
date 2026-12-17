export const preferenceDefaults = {
  eventNews:true, eventEnded:true, payments:true, tickets:true, collectibles:true, notificationSound:true, localEventsOnly:false, interestsOnly:false,
};

export type Preferences = typeof preferenceDefaults;
export type MemberSettings = {preferences:Preferences;deactivated:boolean};
export type CollectibleStatus = 'pending' | 'accepted' | 'rejected';
export type CollectibleOffer = {
  id:string; order_id:string; item_name:string; event_title:string; status:CollectibleStatus;
  offered_at:string; responded_at:string | null; image_url:string | null;
};
export type Shipment = Pick<CollectibleOffer,'id'|'item_name'|'event_title'> & {
  shipping_name:string; shipping_address:string; shipping_city:string | null; responded_at:string;
};
export type CollectibleCampaign = {id:string;title:string;quantity:number;image_url:string|null};
export type Notice = {
  id:string; kind:'event' | 'ended' | 'payment' | 'ticket' | 'collectible';
  title:string; detail:string; date:string; href:string; unread:boolean; takeSnap?:boolean;
};
export type Activity = MemberSettings & {
  notifications:Notice[];
  offers:CollectibleOffer[]; pending:number; unseenTickets:number; unread:number; canFulfill:boolean;
};
export const emptyActivity:Activity = {
  preferences:preferenceDefaults,deactivated:false,notifications:[],offers:[],pending:0,unseenTickets:0,unread:0,canFulfill:false,
};
