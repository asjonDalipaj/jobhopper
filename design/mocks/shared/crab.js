/* JobHopper mascot: "Hopper", a kawaii hermit crab with a briefcase shell.
   Rules: no transform attributes on animated nodes (GSAP rewrites them); everything is drawn in absolute
   coordinates and rotated with svgOrigin at its joint. The page flips the wrapper div, never the svg. */
(function(){
const K='#2b2230',BODY='#ff9a76',BELLY='#ffd2b8',CHEEK='#ff7fa6',BAG='#b9a7ff',BAGD='#8f7bf0',GOLD='#ffd45e';
const ln=(w=5)=>`stroke="${K}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`;
window.crabSVG=()=>`<svg viewBox="0 0 300 260" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Hopper the hermit crab" style="overflow:visible;display:block;width:100%;height:auto">
<ellipse id="shadow" cx="150" cy="243" rx="86" ry="9" fill="${K}" opacity=".13"/>
<g id="bag"><rect x="92" y="38" width="150" height="104" rx="22" fill="${BAG}" ${ln(6)}/>
<path d="M139 38v-14a9 9 0 0 1 9-9h30a9 9 0 0 1 9 9v14" fill="none" ${ln(6)}/>
<path d="M104 92h126" ${ln(5)} opacity=".35"/><rect x="170" y="80" width="26" height="24" rx="7" fill="${GOLD}" ${ln(5)}/><circle cx="183" cy="94" r="3.5" fill="${K}"/></g>
<g id="legs">
${[100,128,172,200].map((x,i)=>`<g id="l${i+1}"><path d="M${x} 205v26" ${ln(15)}/><path d="M${x} 205v26" stroke="${BODY}" stroke-width="7" stroke-linecap="round"/></g>`).join('')}
</g>
<g id="body"><path d="M62 178c0-44 36-70 88-70s88 26 88 70c0 28-30 42-88 42s-88-14-88-42z" fill="${BODY}" ${ln(6)}/>
<ellipse cx="150" cy="198" rx="46" ry="14" fill="${BELLY}" opacity=".9"/>
<ellipse cx="92" cy="176" rx="19" ry="12" fill="${CHEEK}" opacity=".95"/><ellipse cx="208" cy="176" rx="19" ry="12" fill="${CHEEK}" opacity=".95"/>
<g id="m-smile"><path d="M138 175q6 8 12 0q6 8 12 0" fill="none" ${ln(5)}/></g>
<g id="m-open" style="display:none"><path d="M138 171q12 26 24 0z" fill="#7a2a45" ${ln(5)}/><path d="M144 184q6-6 12 0" fill="${CHEEK}"/></g>
</g>
<g id="eyes">
<path d="M122 120v-24M178 120v-24" ${ln(14)}/><path d="M122 120v-24M178 120v-24" stroke="${BODY}" stroke-width="6" stroke-linecap="round"/>
<g id="eyeL"><circle cx="122" cy="84" r="27" fill="#fff" ${ln(6)}/><g class="pup"><circle cx="122" cy="86" r="14" fill="${K}"/><circle cx="117" cy="80" r="5.5" fill="#fff"/><circle cx="127" cy="91" r="2.4" fill="#fff"/></g><path class="heart" d="M122 98c-14-9-13-22-3-22 3 0 5 2 3 5 2-3 4-5 7-5 9 0 9 12-7 22z" fill="${CHEEK}" ${ln(3)} style="display:none"/></g>
<g id="eyeR"><circle cx="178" cy="84" r="27" fill="#fff" ${ln(6)}/><g class="pup"><circle cx="178" cy="86" r="14" fill="${K}"/><circle cx="173" cy="80" r="5.5" fill="#fff"/><circle cx="183" cy="91" r="2.4" fill="#fff"/></g><path class="heart" d="M178 98c-14-9-13-22-3-22 3 0 5 2 3 5 2-3 4-5 7-5 9 0 9 12-7 22z" fill="${CHEEK}" ${ln(3)} style="display:none"/></g>
<g id="lids" style="display:none"><path d="M95 84h54M151 84h54" ${ln(6)}/></g>
</g>
<g id="armL"><path d="M70 172q-22 0-26-18" fill="none" ${ln(15)}/><path d="M70 172q-22 0-26-18" fill="none" stroke="${BODY}" stroke-width="7" stroke-linecap="round"/><g id="clawL"><path d="M44 154c-14-4-18-22-8-30 5-4 9 0 10 6 1-8 8-10 13-5 7 8 2 26-15 29z" fill="${BODY}" ${ln(6)}/></g></g>
<g id="armR"><path d="M230 172q22 0 26-18" fill="none" ${ln(15)}/><path d="M230 172q22 0 26-18" fill="none" stroke="${BODY}" stroke-width="7" stroke-linecap="round"/><g id="clawR"><path d="M256 154c14-4 18-22 8-30-5-4-9 0-10 6-1-8-8-10-13-5-7 8-2 26 15 29z" fill="${BODY}" ${ln(6)}/></g></g>
<g id="hearts" style="display:none"><path id="h1" d="M150 50c-12-8-11-19-3-19 3 0 5 2 3 4 2-2 4-4 7-4 8 0 8 11-7 19z" fill="${CHEEK}" ${ln(3.5)}/></g>
</svg>`;
window.mountCrab=function(el,box,o={}){
  el.innerHTML=crabSVG();const q=s=>el.querySelector(s),g=window.gsap;
  if(!g||matchMedia('(prefers-reduced-motion:reduce)').matches)return{cheer(){}};
  const mood=m=>{q('#m-smile').style.display=m==='happy'?'':'none';q('#m-open').style.display=m==='wow'?'':'none';
    el.querySelectorAll('.heart').forEach(h=>h.style.display=m==='love'?'':'none');el.querySelectorAll('.pup').forEach(p=>p.style.display=m==='love'?'none':'');};
  g.set([q('#bag')],{rotation:-7,svgOrigin:'167 142'});
  g.to(q('#body'),{scaleY:.95,scaleX:1.03,svgOrigin:'150 232',duration:1.1,repeat:-1,yoyo:true,ease:'sine.inOut'});
  g.to(q('#eyes'),{y:2.5,duration:1.1,repeat:-1,yoyo:true,ease:'sine.inOut'});
  g.to(q('#bag'),{rotation:5,duration:1.7,repeat:-1,yoyo:true,ease:'sine.inOut',svgOrigin:'167 142'});
  g.set(q('#clawL'),{rotation:-10,svgOrigin:'44 154'});g.set(q('#clawR'),{rotation:10,svgOrigin:'256 154'});
  g.to(q('#clawL'),{rotation:12,duration:1.4,repeat:-1,yoyo:true,ease:'sine.inOut',svgOrigin:'44 154'});
  g.to(q('#clawR'),{rotation:-12,duration:1.4,repeat:-1,yoyo:true,ease:'sine.inOut',svgOrigin:'256 154',delay:.35});
  const look=()=>{const x=g.utils.random(-7,7),y=g.utils.random(-4,5);g.to(el.querySelectorAll('.pup'),{x,y,duration:.5,ease:'back.out(2)'});g.delayedCall(g.utils.random(1.2,3.2),look)};look();
  const blink=()=>{const e=[q('#eyeL'),q('#eyeR')];g.to(e,{scaleY:.08,svgOrigin:'150 84',duration:.09,yoyo:true,repeat:1});g.delayedCall(g.utils.random(2.4,5.2),blink)};blink();
  const legs=['#l1','#l2','#l3','#l4'].map(s=>q(s));
  const step=g.timeline({paused:true,repeat:-1});
  legs.forEach((l,i)=>step.to(l,{y:-9,rotation:i%2?8:-8,svgOrigin:`${[100,128,172,200][i]} 205`,duration:.28,yoyo:true,repeat:1,ease:'sine.inOut'},i%2?.28:0));
  const bob=g.to(q('#body'),{rotation:2.5,svgOrigin:'150 232',duration:.5,repeat:-1,yoyo:true,ease:'sine.inOut',paused:true});
  let hearts;const heartsUp=()=>{const h=q('#hearts');h.style.display='';g.fromTo(h,{y:0,opacity:1,scale:.6,svgOrigin:'150 40'},{y:-46,opacity:0,scale:1.4,svgOrigin:'150 40',duration:1.6,ease:'power1.out',onComplete:()=>h.style.display='none'})};
  const hop=n=>{const t=g.timeline();for(let i=0;i<n;i++)t.to(el,{y:-26,duration:.3,ease:'power2.out'}).to(el,{y:0,duration:.34,ease:'bounce.out'});return t};
  const gags=[
    ()=>{const t=g.timeline();t.call(()=>mood('wow')).to(q('#clawL'),{rotation:-70,svgOrigin:'44 154',duration:.5},0).to(q('#clawR'),{rotation:70,svgOrigin:'256 154',duration:.5},0).add(hop(2)).call(()=>mood('happy')).to(q('#clawL'),{rotation:-10,svgOrigin:'44 154',duration:.5},'>').to(q('#clawR'),{rotation:10,svgOrigin:'256 154',duration:.5},'<');return t},
    ()=>{const t=g.timeline();t.call(()=>mood('love')).call(heartsUp).to(q('#body'),{scaleX:1.08,scaleY:.9,svgOrigin:'150 232',duration:.35,yoyo:true,repeat:3,ease:'sine.inOut'},0).to({},{duration:1.1}).call(()=>mood('happy'));return t},
    ()=>{const t=g.timeline();t.to(el.querySelectorAll('.pup'),{x:-8,y:6,duration:.3}).to(q('#bag'),{rotation:-16,svgOrigin:'167 142',duration:.14,yoyo:true,repeat:5}).to(el.querySelectorAll('.pup'),{x:0,y:0,duration:.3});return t}];
  let gi=0,dir=1;const W=()=>Math.max(0,box.clientWidth-el.clientWidth);
  const lap=()=>{const t=g.timeline();
    t.call(()=>{step.play();bob.play();g.set(el,{scaleX:dir})})
     .to(el,{x:dir>0?W():0,duration:Math.max(6,W()/34),ease:'sine.inOut'})
     .call(()=>{step.pause(0);bob.pause();g.to(q('#body'),{rotation:0,svgOrigin:'150 232',duration:.3})})
     .add(()=>gags[gi++%gags.length]())
     .to({},{duration:.6}).call(()=>{dir*=-1;lap()});};
  g.set(el,{x:0,scaleX:1,transformOrigin:'50% 60%'});lap();
  return{cheer(){const t=gags[0]();return t}};
};
})();
