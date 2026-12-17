const sections = {
  'getting-started':{
    'find an event':'435b4c55017e812ab01cc648697f3103',
    'get started as a promoter':'435b4c55017e814ea7a1ede7cde0644b',
  },
  'payments-and-ticketing':{
    'payment and ticket status':'435b4c55017e811bb4e8e40d3c9e5cd2',
    'transfer a ticket':'435b4c55017e8100af54c44af4016063',
  },
  'event-entry':{'use your ticket at the door':'435b4c55017e81a4b5b5d4b158426a74'},
  collectibles:{'claim a collectible':'435b4c55017e817aa41aed42f81455ca'},
  'account-settings':{'update your account':'437b4c55017e81dd9937fd8d8af010e5'},
};

export function faqAnchor(slug,title) {
  return sections[slug]?.[title.trim().toLowerCase()];
}
