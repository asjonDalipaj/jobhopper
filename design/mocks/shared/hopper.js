/* Hopper stickers: 16 poses cut from the owner's mascot sheet (shared/crabs/NN.png, all face right).
   walkHopper: slow walk in the hero with a pose gag at each end. sprinkle: a few random stickers, minimal. */
(function(){
const P=n=>`../shared/crabs/${String(n).padStart(2,'0')}.png`;
window.HOPPER={base:1,cheer:6,love:10,pearl:15,hat:7,wink:16,boba:8,popcorn:13,sleepy:11,zzz:11,sunny:4,surprise:14};
const still=()=>matchMedia('(prefers-reduced-motion:reduce)').matches;
Object.values(HOPPER).forEach(n=>{const i=new Image();i.src=P(n)});
window.walkHopper=function(el,box){
  el.innerHTML=`<div class="bb"><div class="bw"><img alt="Hopper, the JobHopper hermit crab" src="${P(1)}" style="display:block;width:100%;height:auto"></div></div>`;
  const img=el.querySelector('img'),bw=el.querySelector('.bw'),bb=el.querySelector('.bb'),g=window.gsap;if(!g||still())return;
  const pose=n=>{img.src=P(n)};
  const gags=[
    ()=>{pose(HOPPER.cheer);return g.timeline().to(el,{y:-24,duration:.32,ease:'power2.out'}).to(el,{y:0,duration:.4,ease:'bounce.out'}).to(el,{y:-24,duration:.32,ease:'power2.out'}).to(el,{y:0,duration:.4,ease:'bounce.out'})},
    ()=>{pose(HOPPER.love);return g.timeline().to(img,{scale:1.1,duration:.35,yoyo:true,repeat:3,ease:'sine.inOut'})},
    ()=>{pose(HOPPER.pearl);return g.timeline().to(img,{rotation:-6,duration:.3,yoyo:true,repeat:3,ease:'sine.inOut'})},
    ()=>{pose(HOPPER.wink);return g.timeline().to({},{duration:1.4})}];
  let gi=0,dir=1;const W=()=>Math.max(0,box.clientWidth-el.clientWidth);
  const bob=g.timeline({paused:true,repeat:-1}).to(bb,{y:-7,rotation:3,duration:.3,ease:'sine.inOut',transformOrigin:'50% 100%'}).to(bb,{y:0,rotation:-3,duration:.3,ease:'sine.inOut'});
  g.to(bw,{scaleY:.97,scaleX:1.02,duration:1.2,repeat:-1,yoyo:true,ease:'sine.inOut',transformOrigin:'50% 100%'});
  g.set(el,{x:0,scaleX:1,transformOrigin:'50% 100%'});
  const lap=()=>{g.timeline().call(()=>{pose(HOPPER.base);g.set(el,{scaleX:dir});bob.play()})
    .to(el,{x:dir>0?W():0,duration:Math.max(7,W()/32),ease:'sine.inOut'})
    .call(()=>{bob.pause();g.to(bb,{y:0,rotation:0,duration:.25})}).to({},{duration:.3})
    .add(()=>gags[gi++%gags.length]()).to({},{duration:.5}).call(()=>{dir*=-1;lap()})};
  lap();
};
/* random, minimal sprinkle: stickers sit ON some cards (inside the coloured top, never over the logo or buttons)
   and two peek in beside the hero headline. The grid itself never changes. Mood follows the verdict. */
const MOOD={strong:[1,6,10,15,16,17,18,19,20,24],fair:[4,7,8,13,26,27,29,31],weak:[5,11,25,30,29,23],applied:[18,20,24,6,10]};
const POOL=[1,4,6,7,8,10,13,15,16,17,18,19,20,24,26,27,31];
Object.values(MOOD).flat().concat(POOL).forEach(n=>{const i=new Image();i.src=P(n)});
const hash=s=>{let x=2166136261;for(const c of s){x^=c.charCodeAt(0);x=Math.imul(x,16777619)}return (x>>>0)};
/* deterministic per job (stable across sort, filter, paging): about 1 in 5 cards, left side only, mood by verdict */
window.cardSticker=function(job,verdict,idx,state,chance=.2){const k=hash(job.company+'|'+job.title);
  if((k%1000)/1000>=chance||idx-(state.last??-9)<3)return '';state.last=idx;
  const m=MOOD[verdict]||POOL,n=m[(k>>>10)%m.length],rot=((k>>>20)%11)-5;
  return `<img class="stk" src="${P(n)}" alt="" aria-hidden="true" loading="lazy" style="--r:${rot}deg">`};
const seen=new Set();const pick=k=>{let a=POOL.filter(n=>!seen.has(n));if(a.length<k){seen.clear();a=POOL.slice()}const o=[];while(o.length<k){const n=a.splice(Math.floor(Math.random()*a.length),1)[0];seen.add(n);o.push(n)}return o};
window.sprinkleEdges=function(host){host.querySelectorAll('.peek').forEach(e=>e.remove());
  pick(2).forEach((n,i)=>{const el=document.createElement('img');el.className='peek';el.alt='';el.src=P(n);el.setAttribute('aria-hidden','true');
    const left=i===0;el.style.cssText=`position:absolute;width:${70+Math.round(Math.random()*20)}px;${left?'left':'right'}:${-26+Math.round(Math.random()*10)}px;top:${40+Math.round(Math.random()*110)}px;transform:rotate(${(left?1:-1)*(8+Math.random()*10)}deg);pointer-events:none;z-index:2`;host.appendChild(el)})};
})();
