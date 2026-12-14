const lime = '#95FF00';
const yellow = '#FFF200';
const black = '#050505';
const white = '#FFFFFF';
const WIDTH = 390;
const HEIGHT = 844;
let regular = {family:'Inter',style:'Regular'};
let bold = {family:'Inter',style:'Bold'};
let displayBold = bold;

function rgb(hex) {
  const value = Number.parseInt(hex.slice(1),16);
  return {r:(value >> 16)/255,g:((value >> 8)&255)/255,b:(value&255)/255};
}

function solid(hex) { return {type:'SOLID',color:rgb(hex)}; }

function position(node,parent,name,x,y,width,height) {
  parent.appendChild(node);
  node.name = name;
  node.resize(width,height);
  node.x = x;
  node.y = y;
  return node;
}

function box(parent,name,x,y,width,height,color,radius = 0) {
  const node = position(figma.createRectangle(),parent,name,x,y,width,height);
  node.cornerRadius = radius;
  node.fills = color ? [solid(color)] : [];
  return node;
}

function photo(parent,name,x,y,width,height,encoded,radius) {
  const node = box(parent,name,x,y,width,height,null,radius);
  const image = figma.createImage(figma.base64Decode(encoded));
  node.fills = [{type:'IMAGE',imageHash:image.hash,scaleMode:'FILL'}];
  return node;
}

function text(parent,value,x,y,size,color,weight = regular,width) {
  const node = figma.createText();
  parent.appendChild(node);
  node.name = value;
  node.fontName = weight;
  node.characters = value;
  node.fontSize = size;
  node.fills = [solid(color)];
  if (width) {
    node.textAutoResize = 'HEIGHT';
    node.resize(width,node.height);
  } else node.textAutoResize = 'WIDTH_AND_HEIGHT';
  node.x = x;
  node.y = y;
  return node;
}

function icon(parent,name,x,y,color,size) {
  const source = assets.icons[name];
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="'+size+'" height="'+size+'" viewBox="'+source.viewBox+
    '" fill="'+color+'" fill-rule="evenodd">'+source.paths+'</svg>';
  return position(figma.createNodeFromSvg(svg),parent,name,x,y,size,size);
}

function home(theme,index) {
  const dark = theme === 'Dark';
  const background = dark ? '#090909' : '#FAF9F5';
  const foreground = dark ? white : '#161814';
  const muted = dark ? '#B6B6B6' : '#535750';
  const line = dark ? '#3A3A3A' : '#D8DAD3';
  const screen = position(figma.createFrame(),figma.currentPage,'Outsyd / Home / '+theme,index*422,0,WIDTH,HEIGHT);
  screen.fills = [solid(background)];
  screen.clipsContent = true;

  const header = box(screen,'Home greeting',0,0,WIDTH,138,lime);
  header.bottomLeftRadius = 27;
  header.bottomRightRadius = 27;
  photo(screen,'Default profile avatar',24,72,48,48,assets.avatar,24);
  text(screen,'Hello, Kelzman!',82,85,20,black,bold);
  box(screen,'Notifications background',252,27,32,32,black,16);
  const bell = figma.createNodeFromSvg('<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>');
  position(bell,screen,'Notifications bell',259,34,18,18);
  box(screen,'Unread indicator',275,30,7,7,yellow,4);
  box(screen,'City',290,27,76,32,black,16);
  text(screen,'Lagos',310,35,13,white,bold);

  let chipX = 20;
  for (const [label,width] of [['All',48],['Concerts',85],['Corporate',90],['Tech',58],['Raves',68]]) {
    const selected = label === 'All';
    const chip = box(screen,label+' category',chipX,156,width,44,selected ? lime : null,22);
    if (!selected) chip.strokes = [solid(line)];
    const caption = text(screen,label,chipX,170,13,selected ? black : foreground,selected ? bold : regular);
    caption.x += (width-caption.width)/2;
    chipX += width+8;
  }
  text(screen,'Featured Events',20,221,21,foreground,bold);
  text(screen,'See all',322,225,14,muted);
  photo(screen,'Featured event artwork',20,255,350,350,assets.hero,20);
  const scrim = box(screen,'Featured event text contrast',20,255,350,350,null,20);
  scrim.fills = [{
    type:'GRADIENT_LINEAR',gradientTransform:[[0,1,0],[-1,0,1]],gradientStops:[
      {position:0,color:{...rgb(black),a:0}},{position:.54,color:{...rgb(black),a:0}},
      {position:1,color:{...rgb(black),a:.93}},
    ],
  }];
  text(screen,'Outsyd Test Night',35,539,25,white,bold,298);
  text(screen,'27 Feb 2027 · Outsyd test venue, Lagos',35,574,13,white,regular);
  box(screen,'Saved event button',312,268,44,44,black,22);
  icon(screen,'saved',321,277,yellow,26);
  text(screen,'Events for you',20,625,22,foreground,bold);
  for (const [index,name] of ['Live music','Nightlife','Culture'].entries()) {
    photo(screen,name+' event artwork',20+index*240,660,225,105,assets.photos[index],14);
  }

  const navY = 768;
  box(screen,'Bottom navigation',0,navY,WIDTH,HEIGHT-navY,black);
  box(screen,'Navigation divider',0,navY,WIDTH,1,'#383838');
  const tabs = [['home','Home'],['discover','Discover'],['tickets','Tickets'],['saved','Saved'],['profile','Profile']];
  for (const [index,[id,label]] of tabs.entries()) {
    const mid = (index+.5)*WIDTH/tabs.length;
    const ink = index === 0 ? lime : white;
    icon(screen,id,mid-13,navY+7,ink,26);
    const caption = text(screen,label,0,navY+37,11,ink,bold);
    caption.x = mid-caption.width/2;
    if (id === 'tickets') box(screen,'Pending collectible indicator',mid+10,navY+6,9,9,yellow,5);
  }
  box(screen,'Home indicator',128,HEIGHT-8,134,4,white,2);
  return screen;
}

function transferScreen(theme,index) {
  const dark = theme === 'Dark';
  const surface = dark ? '#000000' : white;
  const ink = dark ? white : '#080808';
  const muted = dark ? '#C9C9C9' : '#333333';
  const line = dark ? '#444444' : '#CDCDCD';
  const screen = position(figma.createFrame(),figma.currentPage,'Outsyd / Transfer Ticket / '+theme,index*422,900,WIDTH,HEIGHT);
  screen.fills = [solid(surface)];
  screen.clipsContent = true;

  function label(value,x,y,size,color,weight=regular) { return text(screen,value,x,y,size,color,weight); }
  function centered(value,center,y,size,color,weight=regular) {
    const node = label(value,0,y,size,color,weight);
    node.x = center-node.width/2;
    return node;
  }
  function outline(name,x,y,w,h,radius) {
    const node = box(screen,name,x,y,w,h,surface,radius);
    node.strokes = [solid(line)];
    return node;
  }
  function glyph(name,path,x,y,size,color) {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="'+color+'" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'+path+'</svg>';
    return position(figma.createNodeFromSvg(svg),screen,name,x,y,size,size);
  }

  if (dark) {
    label('9:41',27,22,15,ink,bold);
    box(screen,'Camera island',136,13,118,34,white,18);
    glyph('Signal','<path d="M3 20v-3m5 3v-6m5 6v-9m5 9V7"/>',286,22,16,white);
    glyph('Wi-Fi','<path d="M2 8a17 17 0 0 1 20 0M5 12a11 11 0 0 1 14 0m-11 4a6 6 0 0 1 8 0m-4 4h.01"/>',307,22,16,white);
    glyph('Battery','<rect x="2" y="7" width="18" height="10" rx="3"/><path d="M22 10v4M5 10h12v4H5z"/>',329,22,21,white);
  }
  box(screen,'Back control',27,66,24,24,dark ? '#222222' : '#E8E8E8',12);
  glyph('Back','<path d="m14 6-6 6 6 6M8 12h12"/>',28,68,19,dark ? lime : ink);
  centered('Transfer Ticket',195,70,17,ink,bold);

  outline('Ticket preview',27,106,336,124,15);
  const artwork = box(screen,'Event image placeholder',38,117,95,95,null,6);
  artwork.strokes = [solid(line)];
  artwork.fills = [{
    type:'GRADIENT_LINEAR',gradientTransform:[[0,1,0],[-1,0,1]],
    gradientStops:[{position:0,color:{...rgb(white),a:1}},{position:.5,color:{...rgb(white),a:1}},{position:1,color:{...rgb('#090909'),a:1}}],
  }];
  box(screen,'VVIP pill',101,196,27,12,yellow,6);
  centered('VVIP',114.5,198,7,black,bold);
  text(screen,'BLOCKFEST AFRICA 2026',149,122,20,ink,displayBold,204);
  label('20 DEC 2026',149,177,10,muted);
  label('EKO CONVENTION CENTRE, LAGOS',149,191,9,muted);

  if (dark) label('Send to',27,253,13,ink,bold);
  outline('Recipient selector',27,282,336,46,23);
  box(screen,'Wallet Address selected',30,285,164,40,lime,20);
  centered('Wallet Address',112,298,13,black,regular);
  centered('Username',278,298,13,ink,regular);

  label('Wallet Address',27,355,12,ink);
  outline('Wallet address input',27,376,336,47,7);
  label('0x3A5f…9c2B',40,392,13,ink);
  glyph('Wallet address control','<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h4v4m-7 0h3m4-7h.01"/>',326,389,22,dark ? yellow : '#949494');
  label('Message (optional)',27,445,12,ink);
  outline('Optional message input',27,466,336,102,7);

  outline('Secure Transfer notice',27,579,336,59,8);
  glyph('Secure transfer shield','<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/>',39,591,21,dark ? yellow : '#949494');
  label('Secure Transfer',70,588,10,ink,bold);
  text(screen,'This ticket will be transferred on-chain\nand can’t be reversed.',70,603,9,muted,regular,251);

  box(screen,'Transfer Ticket action',104,666,182,44,lime,22);
  centered('Transfer Ticket',195,677,17,black,regular);

  const navY = 726;
  box(screen,'Bottom navigation',0,navY,WIDTH,HEIGHT-navY,surface);
  box(screen,'Navigation divider',0,navY,WIDTH,1,line);
  for (const [i,[id,caption]] of [['home','Home'],['discover','Discover'],['tickets','Ticket'],['saved','Saved'],['profile','Profile']].entries()) {
    const mid = (i+.5)*WIDTH/5;
    const iconColor = id === 'tickets' ? lime : ink;
    if (id === 'profile') photo(screen,'Profile photo',mid-12,navY+18,24,24,assets.avatar,12);
    else icon(screen,id,mid-12,navY+18,iconColor,24);
    centered(caption,mid,navY+51,11,id === 'tickets' ? (dark ? lime : '#487B00') : ink);
  }
  box(screen,'Home indicator',123,820,144,5,ink,3);
  return screen;
}

function desktopFrame(name,index,height = 1000) {
  const screen = position(figma.createFrame(),figma.currentPage,name,index*1472,1812,1440,height);
  screen.clipsContent = true;
  screen.fills = [solid('#000000')];
  return screen;
}

function desktopMark(parent,x,y,width,dark) {
  const height = Math.round(width*140/600);
  const svg = assets.wordmarks[dark ? 'dark' : 'light'].replace('<svg ', '<svg width="'+width+'" height="'+height+'" ');
  return position(figma.createNodeFromSvg(svg),parent,'Outsyd combination mark',x,y,width,height);
}

function desktopIcon(parent,name,path,x,y,size,color) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="'+color+'" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'+path+'</svg>';
  return position(figma.createNodeFromSvg(svg),parent,name,x,y,size,size);
}

function pill(parent,label,x,y,width,height,color,ink,stroke) {
  const base = box(parent,label+' background',x,y,width,height,color,height/2);
  if (stroke) base.strokes = [solid(stroke)];
  const caption = text(parent,label,0,0,15,ink,bold);
  caption.x = x+(width-caption.width)/2;
  caption.y = y+(height-caption.height)/2;
}

function desktopRail(screen,current) {
  box(screen,'Navigation panel',48,145,165,293,'#141414',18).strokes = [solid('#292929')];
  const items = [['home','Home'],['discover','Discover'],['tickets','My tickets'],['saved','Saved'],['promoters','Promoters'],['profile','Kelzman']];
  for (const [i,[id,label]] of items.entries()) {
    const y = 154+i*46;
    const active = id===current;
    if (active) box(screen,label+' selected',54,y,153,42,'#212619',10);
    const color = active ? lime : white;
    if (id === 'promoters') desktopIcon(screen,'Promoters icon','<path d="M3 11l15-5v12L3 14v-3zm4 4 2 5h3l-2-4m8-6h3m-3 4h3"/>',65,y+11,20,color);
    else if (id === 'profile') photo(screen,'Profile photo',62,y+8,24,24,assets.avatar,12);
    else icon(screen,id,65,y+11,color,20);
    text(screen,label,95,y+12,14,color,bold);
  }
}

function desktopHero(screen,x,y,width,height) {
  photo(screen,'Featured event photograph',x,y,width,height,assets.desktopHero,x ? 18 : 0);
  const scrim = box(screen,'Featured event contrast',x,y,width,height,null,x ? 18 : 0);
  scrim.fills = [{
    type:'GRADIENT_LINEAR',gradientTransform:[[0,1,0],[-1,0,1]],
    gradientStops:[{position:0,color:{...rgb(black),a:.25}},{position:.43,color:{...rgb(black),a:0}},{position:1,color:{...rgb(black),a:.83}}],
  }];
  const pad = 73;
  text(screen,'SAT, 6 FEB',x+pad,y+height-163,15,lime,bold);
  text(screen,'The Good Vibes Fest',x+pad,y+height-136,52,white,displayBold);
  text(screen,'Muri Okunola Park, Lagos',x+pad,y+height-68,18,white);
  for (const [side,offset] of [['Previous',48],['Next',width-92]]) {
    box(screen,side+' featured event button',x+offset,y+height/2-22,44,44,'#565656',22);
    desktopIcon(screen,side+' featured event',side === 'Previous' ? '<path d="m15 4-8 8 8 8"/>' : '<path d="m9 4 8 8-8 8"/>',
      x+offset+10,y+height/2-12,24,yellow);
  }
  for (let i=0;i<3;i++) box(screen,'Featured event '+(i+1),x+width*.73+i*20,y+height-28,i===0 ? 10 : 7,i===0 ? 10 : 7,i===0 ? yellow : '#BBBBBB',5);
}

function desktopPopular(screen,x,y,width) {
  text(screen,'Popular Events',x,y,28,white,displayBold);
  text(screen,'See all ›',x+width-92,y+5,17,'#AAAAAA');
  const cards = [
    ['20','NOV','2026','Lagos Fashion Week','Lagos'],
    ['29','DEC','2026','DeFi Summit 2026','South Africa'],
    ['8','OCT','2026','Tech Talk','South Africa'],
    ['5','DEC','2026','Bea Robe Block Party','Abuja'],
    ['2','NOV','2026','Rave Party','Abuja'],
  ];
  const w = (width-4*17)/5;
  const height = Math.round(w*1.12);
  for (const [i,[day,month,year,title,city]] of cards.entries()) {
    const left = x+i*(w+17);
    const top = y+44;
    photo(screen,title+' artwork',left,top,w,height,assets.desktopPhotos[i],20);
    const overlay = box(screen,title+' contrast',left,top,w,height,null,20);
    overlay.fills = [{
      type:'GRADIENT_LINEAR',gradientTransform:[[0,1,0],[-1,0,1]],gradientStops:[
        {position:0,color:{...rgb(black),a:0}},{position:.42,color:{...rgb(black),a:.22}},{position:1,color:{...rgb(black),a:.94}},
      ],
    }];
    overlay.strokes = [solid('#444444')];
    box(screen,title+' date',left+12,top+12,42,50,white,7);
    for (const [row,value] of [day,month,year].entries()) {
      const label = text(screen,value,0,top+16+row*14,11,black,bold);
      label.x = left+33-label.width/2;
    }
    text(screen,title.toUpperCase(),left+12,top+height-60,16,white,bold,w-24);
    text(screen,city.toUpperCase(),left+12,top+height-20,12,'#CCCCCC');
  }
}

function desktopHome(signedIn,index) {
  const screen = desktopFrame('Outsyd / Desktop Home / '+(signedIn ? 'Signed in' : 'Signed out'),index);
  box(screen,'Sticky Home header',0,0,1440,119,lime);
  desktopMark(screen,48,55,142,true);
  box(screen,'Search field',218,47,448,52,null,26).strokes = [solid(white)];
  box(screen,'Search icon background',224,53,40,40,white,20);
  desktopIcon(screen,'Search','<circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/>',233,62,21,black);
  text(screen,'Search events',274,62,16,'#345900');
  if (signedIn) {
    for (const [name,path,x] of [['Location','<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',1292],
      ['Notifications','<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',1347]]) {
      box(screen,name+' background',x,50,44,44,'#11160D',22);
      desktopIcon(screen,name,path,x+11,61,22,white);
    }
    desktopRail(screen,'home');
    desktopHero(screen,240,145,1152,414);
    desktopPopular(screen,240,604,1152);
    text(screen,'Docs',1220,942,16,'#BBBBBB',bold);
    text(screen,'Contact Support',1270,942,16,'#BBBBBB',bold);
  } else {
    for (const [x,name] of [[701,'Discover Events'],[840,'For Promoters'],[970,'Contact Support'],[1096,'Docs']]) text(screen,name,x,64,15,black,bold);
    pill(screen,'Log in',1158,54,108,38,null,black,white);
    pill(screen,'Sign Up',1276,54,114,38,black,white);
    desktopHero(screen,0,119,1440,414);
    desktopPopular(screen,48,582,1344);
  }
  return screen;
}

function desktopPro(annual,index) {
  const screen = desktopFrame('Outsyd / Desktop Promoters / '+(annual ? 'Annual billing' : 'Monthly billing'),index,1080);
  desktopRail(screen,'promoters');
  desktopMark(screen,244,44,155,false);
  text(screen,'Pro',409,39,40,white,displayBold);
  text(screen,'Plans for event promoters',244,107,26,white,displayBold);
  box(screen,'Billing cycle control',1151,97,242,48,'#141414',24).strokes = [solid('#333333')];
  pill(screen,'Monthly',1155,101,115,40,annual ? null : lime,annual ? white : black);
  pill(screen,'Annually',1273,101,115,40,annual ? lime : null,annual ? black : white);

  for (const [i,plan] of assets.plans.entries()) {
    const x = 244+i*580;
    const y = 164;
    const width = 556;
    const premium = plan.id === 'premium';
    box(screen,plan.name+' plan card',x,y,width,815,'#141414',20).strokes = [solid('#292929')];
    const art = photo(screen,plan.name+' illustration',x+1,y+1,width-2,265,assets.proArtwork[plan.id],19);
    art.bottomLeftRadius = 0;
    art.bottomRightRadius = 0;
    desktopMark(screen,x+29,y+32,112,true);
    text(screen,'Pro',x+147,y+31,20,black,bold);
    text(screen,plan.name,x+29,y+62,43,black,displayBold);
    text(screen,plan.audience,x+22,y+285,16,'#BBBBBB');
    if (premium) pill(screen,'Recommended',x+400,y+278,137,30,yellow,black);
    const amount = new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN',maximumFractionDigits:0})
      .format(plan.monthlyKobo*(annual ? 12 : 1)/100);
    const price = text(screen,amount,x+22,y+310,37,white,displayBold);
    text(screen,annual ? '/ year' : '/ month',x+31+price.width,y+330,14,'#BBBBBB');
    pill(screen,'Choose '+plan.name,x+22,y+366,width-44,46,premium ? lime : '#252525',premium ? black : white);
    text(screen,plan.headline,x+22,y+431,17,white,bold,width-44);
    for (const [row,benefit] of plan.benefits.entries()) {
      const top = y+470+row*25;
      desktopIcon(screen,'Benefit check','<path d="m4 12 5 5L20 6"/>',x+23,top+2,15,lime);
      text(screen,benefit,x+46,top,14,white);
    }
  }
  text(screen,'Docs',1220,1022,16,'#BBBBBB',bold);
  text(screen,'Contact Support',1270,1022,16,'#BBBBBB',bold);
  return screen;
}

async function run() {
  const available = await figma.listAvailableFontsAsync();
  const brand = (family,style,fallback)=>available.find(({fontName})=>fontName.family === family && fontName.style === style)?.fontName ?? fallback;
  regular = brand('General Sans','Regular',regular);
  bold = brand('General Sans','Bold',bold);
  displayBold = brand('Clash Display','Bold',bold);
  await Promise.all([figma.loadFontAsync(regular),figma.loadFontAsync(bold),figma.loadFontAsync(displayBold)]);
  const themes = ['Dark','Light'];
  const frames = [...themes.map(home),...themes.map(transferScreen),...([false,true].map(desktopHome)),desktopPro(false,2),desktopPro(true,3)];
  figma.currentPage.selection = frames;
  figma.viewport.scrollAndZoomIntoView(frames);
  figma.closePlugin('Created editable Outsyd desktop and mobile frames.');
}
void run().catch((error)=>figma.closePlugin(error.message));
