// Display-only previews. Template availability and creation remain renderer/controller owned.
export function renderLayoutPreview(kind, miniature = false) {
  const rect = (x,y,w,h,fill='#a9b6b0',rx=2) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}"/>`;
  const ink = miniature ? 'var(--mini-ink)' : '#243b32';
  const accent = miniature ? 'var(--mini-accent)' : '#70a68a';
  const line = (y,w=95,x=16) => rect(x,y,w,miniature ? 5 : 3,miniature ? 'var(--mini-muted)' : '#aab7b1');
  const heading = rect(16,19,92,miniature ? 10 : 7,ink);
  const photo = (x,y,w,h) => `${rect(x,y,w,h,'#c8ded1',3)}<path d="M${x+4} ${y+h-4}l${w*.3} -${h*.5} ${w*.2} ${h*.25} ${w*.2} -${h*.4} ${w*.23} ${h*.65}z" fill="#75a48c"/>`;
  let content = '';
  switch(kind) {
    case 'cover':
      content = `<path d="M18 28 40 19 62 28 Q62 55 40 72 Q18 55 18 28" fill="${accent}"/>
        <path d="m29 42 8 8 14-16" fill="none" stroke="white" stroke-width="5"/>` + rect(77,32,66,11,ink) + line(52,50,77);
      break;
    case 'overview':
      content = rect(14,15,95,9,ink) + rect(14,33,132,10,accent)
        + [53,65].map(y=>line(y,43,14)+line(y,31,72)+line(y,32,114)).join('');
      break;
    case 'block':
      content = rect(10,9,59,72,'#2d8060',3) + '<path d="M10 45h59M24 9v14h31V9M24 81V67h31v14" fill="none" stroke="white" stroke-width="3"/>'
        + rect(81,16,62,9,ink) + line(36,55,81) + line(48,62,81) + line(60,37,81);
      break;
    case 'birthday':
      content = `<path d="M33 39V22m-15 17V26m30 13V26" stroke="${accent}" stroke-width="6"/>`
        + rect(10,42,48,25,accent) + rect(74,32,70,9,ink) + line(54,50,74);
      break;
    case 'title': content=rect(25,38,110,9,ink);break;
    case 'title-subtitle': content=rect(25,32,110,8,ink)+line(48,75,25);break;
    case 'text': content=heading+[37,45,53,61].map(y=>line(y,y===61?65:120)).join('');break;
    case 'bullets': content=heading+[40,53,66].map(y=>`<circle cx="19" cy="${y+1}" r="2" fill="#70a68a"/>`+line(y,104,28)).join('');break;
    case 'media': content=rect(16,9,86,5,ink)+photo(16,21,128,51)+line(80,86);break;
    case 'split': content=rect(16,21,53,6,ink)+[37,45,53,61].map(y=>line(y,52)).join('')+photo(82,14,62,62);break;
    case 'video': content=heading+[38,46,54].map(y=>line(y,32)).join('')+rect(60,33,84,44,'#263f34',4)+'<circle cx="102" cy="55" r="11" fill="#ffffff18"/><path d="M99 49l9 6-9 6z" fill="#d7f7e4"/>';break;
    case 'match-squad': content=heading+[0,1,2,3,4,5].map(i=>{const x=18+i%3*44,y=43+Math.floor(i/3)*23;return `<circle cx="${x+7}" cy="${y}" r="7" fill="#86b69a"/>`+rect(x+18,y-2,20,3);}).join('');break;
    case 'lineups':
      content = ['#478cff','#ff6363'].map((fill, i) => `<g transform="translate(${8 + i * 75} 6)">${rect(0,0,69,78,'#174940',4)}
        <path d="M4 39h61M20 1v10h29V1M20 77V67h29V77" fill="none" stroke="#ffffff50"/>
        ${[[35,69],[10,54],[26,54],[44,54],[59,54],[35,40],[21,28],[49,28],[12,13],[35,10],[57,13]].map(([x,y])=>`<circle cx="${x}" cy="${y}" r="3.6" stroke="white" fill="${fill}"/>`).join('')}</g>`).join('');
      break;
    case 'build-up':
      content = rect(6,6,148,78,'#174940',4) + '<g fill="none" stroke="#a7d5c8"><path d="M80 6v78M6 24h18v42H6M154 24h-18v42h18"/><circle cx="80" cy="45" r="12"/></g>'
        + '<path d="M42 57l32-24m-8 0h8v8m13-9 28 23m-8 0h8v-8" fill="none" stroke="#ffe395" stroke-width="2.5"/>'
        + [[36,61],[81,27],[121,60],[53,21],[96,61],[120,26]].map(([x,y],i)=>`<circle cx="${x}" cy="${y}" r="5" fill="${i<3?'#478cff':'#ff6363'}" stroke="white"/>`).join('');
      break;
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
  return `<svg viewBox="0 0 160 90" aria-hidden="true" focusable="false"><rect width="160" height="90" rx="4" fill="${miniature ? 'var(--mini-bg)' : '#eef3ef'}"/>${content}</svg>`;
}
