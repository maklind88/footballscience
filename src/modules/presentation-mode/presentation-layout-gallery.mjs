// Display-only previews. Template availability and creation remain renderer/controller owned.
export function renderLayoutPreview(kind) {
  const rect = (x,y,w,h,fill='#a9b6b0',rx=2) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}"/>`;
  const line = (y,w=95,x=16) => rect(x,y,w,3,'#aab7b1');
  const heading = rect(16,19,92,7,'#243b32');
  const photo = (x,y,w,h) => `${rect(x,y,w,h,'#c8ded1',3)}<path d="M${x+4} ${y+h-4}l${w*.3} -${h*.5} ${w*.2} ${h*.25} ${w*.2} -${h*.4} ${w*.23} ${h*.65}z" fill="#75a48c"/>`;
  let content = '';
  switch(kind) {
    case 'title': content=rect(25,38,110,9,'#243b32');break;
    case 'title-subtitle': content=rect(25,32,110,8,'#243b32')+line(48,75,25);break;
    case 'text': content=heading+[37,45,53,61].map(y=>line(y,y===61?65:120)).join('');break;
    case 'bullets': content=heading+[40,53,66].map(y=>`<circle cx="19" cy="${y+1}" r="2" fill="#70a68a"/>`+line(y,104,28)).join('');break;
    case 'media': content=photo(16,12,128,59)+line(78,86);break;
    case 'split': content=rect(16,21,53,6,'#243b32')+[37,45,53,61].map(y=>line(y,52)).join('')+photo(82,14,62,62);break;
    case 'video': content=rect(16,12,128,66,'#263f34',4)+'<circle cx="80" cy="45" r="14" fill="#ffffff18"/><path d="M76 37l12 8-12 8z" fill="#d7f7e4"/>';break;
    case 'match-squad': content=heading+[0,1,2,3,4,5].map(i=>{const x=18+i%3*44,y=43+Math.floor(i/3)*23;return `<circle cx="${x+7}" cy="${y}" r="7" fill="#86b69a"/>`+rect(x+18,y-2,20,3);}).join('');break;
    case 'starting-xi':
    case 'set-piece': {
      content=rect(28,6,104,78,'#d9e8df',3)+'<g fill="none" stroke="#8bb49b" stroke-width="1"><rect x="33" y="11" width="94" height="68"/><path d="M33 45h94M61 11v13h38V11M61 79V66h38v13"/><circle cx="80" cy="45" r="10"/></g>';
      content+=(kind==='starting-xi'?[[80,72],[47,57],[69,59],[91,59],[113,57],[80,45],[62,34],[98,34],[48,19],[80,18],[112,19]]:[[55,24],[80,44],[108,25]]).map(([x,y])=>`<circle cx="${x}" cy="${y}" r="4" fill="#285f45" stroke="#fff"/>`).join('');
      if(kind==='set-piece')content+='<path d="M55 30Q55 50 74 44M84 41l21-12m-7 0h7v7" fill="none" stroke="#c58c41" stroke-width="2" stroke-dasharray="3 2"/>';
      break;
    }
    case 'leaderboard': content=heading+rect(27,54,32,24,'#b8cec0')+rect(64,37,32,41,'#6f9e80')+rect(101,62,32,16,'#d1ded6');break;
    default: content='<path d="M74 45h12M80 39v12" stroke="#9ab3a5" stroke-width="2"/>';
  }
  return `<svg viewBox="0 0 160 90" aria-hidden="true" focusable="false"><rect width="160" height="90" rx="4" fill="#eef3ef"/>${content}</svg>`;
}

export function renderLayoutGallery(templates, escapeHtml) {
  const football = new Set(['match-squad','starting-xi','set-piece','leaderboard']);
  return `<div class="presentation-new-slide-popover presentation-layout-gallery" role="group" aria-label="New slide layout">
    <header class="presentation-layout-gallery-header"><button type="button" class="presentation-layout-close" data-presentation-close-layouts aria-label="Close layout chooser">×</button><strong class="presentation-new-slide-heading">Choose Layout</strong><p>Start with a layout. Make it yours.</p></header>
    ${[['Compose',false],['Football',true]].map(([label,isFootball])=>{
      const items=templates.filter(t=>football.has(t.value)===isFootball);
      return items.length?`<section class="presentation-layout-gallery-section" aria-label="${label}"><h3>${label}</h3><div class="presentation-layout-gallery-grid">${items.map(t=>`<button type="button" data-presentation-add-info="${escapeHtml(t.value)}"><span class="presentation-layout-thumbnail">${renderLayoutPreview(t.value)}</span><span class="presentation-layout-caption"><strong>${escapeHtml(t.label)}</strong><small>${escapeHtml(t.description)}</small></span></button>`).join('')}</div></section>`:'';
    }).join('')}
  </div>`;
}
