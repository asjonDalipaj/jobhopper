/* shared helpers for the three mocks: data, icons, formatting, confetti, theme */
const P='M'; 
window.IC={
 eyeoff:'<path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A10 10 0 0 1 12 5c5 0 9 4 10 7a13 13 0 0 1-3 4M6.6 6.6A13 13 0 0 0 2 12c1 3 5 7 10 7a9.7 9.7 0 0 0 4-.9"/>',
 up:'<path d="M7 11v9H4v-9zM7 11l4-8a2 2 0 0 1 2 2v4h6a2 2 0 0 1 2 2l-1 7a2 2 0 0 1-2 2H7"/>',
 check:'<path d="M20 6 9 17l-5-5"/>',
 x:'<path d="M18 6 6 18M6 6l12 12"/>',
 search:'<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
 arrow:'<path d="M5 12h14M13 6l6 6-6 6"/>',
 moon:'<path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z"/>',
 sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
 user:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
 spark:'<path d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z"/>',
 pin:'<path d="M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/>',
 filter:'<path d="M3 5h18M6 12h12M10 19h4"/>'
};
window.icon=(n,s=18)=>`<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[n]}</svg>`;
window.money=j=>j.salary_min?`${({EUR:'€',USD:'$',GBP:'£'})[j.salary_currency]||''}${Math.round(j.salary_min/1000)}K${j.salary_max?'–'+Math.round(j.salary_max/1000)+'K':''}`:null;
window.ago=j=>{const h=Math.floor((Date.now()-Date.parse(j.posted_at))/36e5);if(isNaN(h))return'';if(h<24)return h<1?'just now':h+'h ago';const d=Math.floor(h/24);return d===1?'Yesterday':d+' days ago'};
window.cleanTitle=t=>t.split(/\s+[|–-]\s+/)[0].replace(/\s+/g,' ').trim();
window.place=j=>(j.location||'').split(/[;|]/)[0].replace(/\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]/gu,'').replace(/\(.*?\)/g,'').replace(/\s+/g,' ').trim();
window.VERDICT={strong:'Strong match',fair:'Fair match',weak:'Weak match',applied:'Applied'};
window.vOf=j=>j.applied?'applied':j.verdict;
window.logoImg=(j,base='../shared/logos/')=>j.logo?`<img src="${base}${j.logo}" alt="" loading="lazy">`:`<span>${j.company[0]}</span>`;
window.loadData=()=>fetch('../shared/data.json').then(r=>r.json());
/* confetti: canvas, honours reduced motion */
window.confetti=(x,y,cols)=>{if(matchMedia('(prefers-reduced-motion:reduce)').matches)return;
 let cv=document.getElementById('fx');if(!cv){cv=document.createElement('canvas');cv.id='fx';cv.style.cssText='position:fixed;inset:0;pointer-events:none;z-index:99';document.body.appendChild(cv)}
 cv.width=innerWidth;cv.height=innerHeight;const c=cv.getContext('2d');let ps=[];
 for(let i=0;i<120;i++){const a=Math.random()*Math.PI*2,s=4+Math.random()*9;ps.push({x,y,vx:Math.cos(a)*s,vy:Math.sin(a)*s-7,r:Math.random()*6,w:7+Math.random()*7,h:4+Math.random()*5,c:cols[i%cols.length],l:80+Math.random()*40,round:i%4===0})}
 (function tick(){c.clearRect(0,0,cv.width,cv.height);ps=ps.filter(p=>p.l>0);for(const p of ps){p.vy+=.28;p.vx*=.99;p.x+=p.vx;p.y+=p.vy;p.r+=.2;p.l--;c.save();c.translate(p.x,p.y);c.rotate(p.r);c.globalAlpha=Math.min(1,p.l/25);c.fillStyle=p.c;if(p.round){c.beginPath();c.arc(0,0,p.h/1.2,0,7);c.fill()}else c.fillRect(-p.w/2,-p.h/2,p.w,p.h);c.restore()}
 if(ps.length)requestAnimationFrame(tick);else c.clearRect(0,0,cv.width,cv.height)})()};
/* theme toggle, remembers choice */
window.initTheme=btn=>{const r=document.documentElement,set=t=>{r.dataset.theme=t;try{localStorage.setItem('jh-theme',t)}catch{}btn&&(btn.innerHTML=icon(t==='dark'?'sun':'moon'),btn.setAttribute('aria-label',t==='dark'?'Switch to light mode':'Switch to dark mode'))};
 let t='light';try{t=localStorage.getItem('jh-theme')||(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light')}catch{}set(t);btn&&btn.addEventListener('click',()=>set(r.dataset.theme==='dark'?'light':'dark'))};
/* paging: show N more */
window.pager=(list,render,host,btn,step=9)=>{let n=0;const go=()=>{host.insertAdjacentHTML('beforeend',list.slice(n,n+step).map(render).join(''));n+=step;btn.hidden=n>=list.length;btn.textContent=`Show ${Math.min(step,list.length-n)} more`};btn.addEventListener('click',go);go()};

/* decorative card tint (confetti): stable per company; verdict is always spelled out separately */
window.tint=(j,skip=[])=>{const p=['var(--peach)','var(--sky)','var(--mint)','var(--lilac)','var(--gum)','var(--sun)'].filter(x=>!skip.includes(x));let h=0;for(const c of j.company)h=(h*31+c.charCodeAt(0))>>>0;return p[h%p.length]};

window.xbtn=(label,n)=>`<button class="xchip" aria-label="${label}">${n} ${icon('x',12)}</button>`;
