export const supportEmailHref = 'mailto:go.outsyd@gmail.com';
const docsOrigin = (()=>{
  try {
    const url = new URL(process.env.NEXT_PUBLIC_OUTSYD_DOCS_URL ?? '');
    if (url.username || url.password || url.pathname!=='/' || url.search || url.hash) return;
    if (url.protocol==='https:' || (url.protocol==='http:' && ['localhost','127.0.0.1'].includes(url.hostname))) return url.origin;
  } catch { /* Use the default Outsyd Docs origin. */ }
})();

export function docsUrl(path='/',hostname='') {
  if (docsOrigin) return docsOrigin+path;
  if (['localhost','127.0.0.1','[::1]'].includes(hostname)) return 'http://localhost:3002'+path;
  return 'https://docs.outsyd.fun'+path;
}

function helpSection(slug:string,block:string) {
  return '/'+slug+'#section-'+block;
}

export const helpTopics = [
  {
    id:'buy-tickets',
    question:'How do I find events and buy tickets?',
    path:helpSection('getting-started','435b4c55017e812ab01cc648697f3103'),
  },
  {
    id:'ticket-status',
    question:'Where is my ticket after I pay?',
    path:helpSection('payments-and-ticketing','435b4c55017e811bb4e8e40d3c9e5cd2'),
  },
  {
    id:'event-entry',
    question:'How do I use my ticket at the event?',
    path:helpSection('event-entry','435b4c55017e81a4b5b5d4b158426a74'),
  },
  {
    id:'transfer-tickets',
    question:'How do I transfer a ticket?',
    path:helpSection('payments-and-ticketing','435b4c55017e8100af54c44af4016063'),
  },
  {
    id:'collectibles',
    question:'How do I claim a collectible?',
    path:helpSection('collectibles','435b4c55017e817aa41aed42f81455ca'),
  },
  {
    id:'promoting-events',
    question:'How do I become a promoter?',
    path:helpSection('getting-started','435b4c55017e814ea7a1ede7cde0644b'),
  },
  {
    id:'account-settings',
    question:'How do I update my account?',
    path:helpSection('account-settings','437b4c55017e81dd9937fd8d8af010e5'),
  },
] as const;
