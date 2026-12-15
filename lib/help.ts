export const supportEmailHref = 'mailto:go.outsyd@gmail.com';
const notionPages = 'https://soapy-nurse-aef.notion.site/';
export const outsydHandbookUrl = notionPages+'435b4c55017e81d9b88dcf4cba0d892c';

const gettingStarted = '435b4c55017e8161af08d20a9a0f68ac';
const paymentsAndTickets = '435b4c55017e815dac96d1951bcec6c8';

function notionSection(page:string,block:string) {
  return notionPages+page+'#'+block;
}

export const helpTopics = [
  {
    id:'buy-tickets',
    question:'How do I find events and buy tickets?',
    href:notionSection(gettingStarted,'435b4c55017e812ab01cc648697f3103'),
  },
  {
    id:'ticket-status',
    question:'Where is my ticket after I pay?',
    href:notionSection(paymentsAndTickets,'435b4c55017e811bb4e8e40d3c9e5cd2'),
  },
  {
    id:'event-entry',
    question:'How do I use my ticket at the event?',
    href:notionSection('435b4c55017e81889532e0d2f97ee8fd','435b4c55017e81a4b5b5d4b158426a74'),
  },
  {
    id:'transfer-tickets',
    question:'How do I transfer a ticket?',
    href:notionSection(paymentsAndTickets,'435b4c55017e8100af54c44af4016063'),
  },
  {
    id:'collectibles',
    question:'How do I claim a collectible?',
    href:notionSection('435b4c55017e81af8b33d813ec7c6717','435b4c55017e817aa41aed42f81455ca'),
  },
  {
    id:'promoting-events',
    question:'How do I become a promoter?',
    href:notionSection(gettingStarted,'435b4c55017e814ea7a1ede7cde0644b'),
  },
  {
    id:'account-settings',
    question:'How do I update my account?',
    href:notionSection('437b4c55017e8126ab67e4b3f7c52d44','437b4c55017e81dd9937fd8d8af010e5'),
  },
] as const;
