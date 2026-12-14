import 'server-only';

const escapeXml = (value: string) => value.replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]!));
const dataUri = (mime: string,value: string) => 'data:'+mime+';base64,'+Buffer.from(value).toString('base64');

export function ticketMetadata(title: string, tier: string, city: string, startsAt: string) {
  const shortTitle = escapeXml([...title].slice(0,35).join('') + ([...title].length > 35 ? '…' : ''));
  const art = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420" viewBox="0 0 640 420">'
    + '<rect width="640" height="420" rx="28" fill="#000"/><rect x="18" y="18" width="604" height="384" rx="24" fill="none" stroke="#95ff00" stroke-width="3"/>'
    + '<text x="48" y="105" fill="#95ff00" font-family="sans-serif" font-weight="bold" font-size="64">Outsyd</text>'
    + '<text x="48" y="220" fill="#fff" font-family="sans-serif" font-weight="bold" font-size="28">'+shortTitle+'</text>'
    + '<text x="48" y="345" fill="#95ff00" font-family="sans-serif" font-size="22">EVENT TICKET</text></svg>';
  return dataUri('application/json', JSON.stringify({
    name: title + ' · ' + tier, description: 'Outsyd admission ticket for ' + title + '.', image: dataUri('image/svg+xml',art),
    attributes: [{trait_type:'Event',value:title},{trait_type:'Ticket type',value:tier},{trait_type:'City',value:city},{trait_type:'Starts at',value:startsAt}],
  }));
}
