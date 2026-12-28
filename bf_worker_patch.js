$o.length=0;
const BF={S:500,PS:2,M:800,ranges:null,base:null,C:null,E:-1,target:-1,snaps:[],pos:[],tr:[],hard:600000,rs:1,ctl:[],car:null};
for(let mk=0;mk<32;mk++)BF.ctl.push({up:!!(mk&1),right:!!(mk&2),down:!!(mk&4),left:!!(mk&8),reset:!!(mk&16)});
function bfRnd(){let x=BF.rs;x^=x<<13;x>>>=0;x^=x>>>17;x^=x<<5;x>>>=0;BF.rs=x||1;return x/4294967296}
function bfInt(k){return Math.floor(bfRnd()*k)}
function bfPick(arr){return arr[bfInt(arr.length)]}
function bfSnap(){const H=t.HEAPU8;let tot=0;for(const rg of BF.ranges)tot+=rg[1];const out=new Uint8Array(tot*4096);let off=0;for(const rg of BF.ranges){out.set(H.subarray(rg[0]*4096,(rg[0]+rg[1])*4096),off);off+=rg[1]*4096}return out}
function bfRestore(buf){const H=t.HEAPU8;let off=0;for(const rg of BF.ranges){H.set(buf.subarray(off,off+rg[1]*4096),rg[0]*4096);off+=rg[1]*4096}}
function bfRestoreFull(){t.HEAPU8.set(BF.base)}
function bfEvent(u){const fin=(u[11]&2)!==0;if(BF.target<0)return fin;return fin||(u[12]|u[13]<<8)>=BF.target}
function bfPos(u,out){const dv=new DataView(u.buffer,u.byteOffset,u.byteLength);const o=14+((u[11]&2)?3:0);out.push(dv.getFloat32(o,true),dv.getFloat32(o+4,true),dv.getFloat32(o+8,true))}
function bfSim(C,from,limit,rec){const len=C.length;for(let f=from;f<limit;f++){if(rec&&f%BF.S===0)rec.snaps[f/BF.S]=bfSnap();const u=new Uint8Array(n(BF.car,BF.ctl[f<len?C[f]:C[len-1]]));if(rec&&f%BF.PS===0)bfPos(u,rec.pos);if(bfEvent(u))return f+1}return -1}
function bfTransitions(C){const tr=[];for(let i=1;i<C.length;i++)if(C[i]!==C[i-1])tr.push(i);return tr}
function bfSetBaseline(C,Ehint){
  BF.S=Math.max(250,Math.ceil((Ehint>0?Ehint:30000)/80/50)*50);
  bfRestoreFull();const rec={snaps:[],pos:[]};const E=bfSim(C,0,BF.hard,rec);
  if(E<0)return -1;BF.C=C.slice(0,E);BF.E=E;BF.snaps=rec.snaps;BF.pos=rec.pos;BF.tr=bfTransitions(BF.C);return E}
function bfLeak(){const base=BF.base,H=t.HEAPU8;if(H.length!==base.length)return{grew:true,pages:[]};const PG=1024,np=base.length/4096;const inP=new Uint8Array(np);for(const rg of BF.ranges)for(let k=0;k<rg[1];k++)inP[rg[0]+k]=1;const A=new Uint32Array(base.buffer),B=new Uint32Array(H.buffer,H.byteOffset,H.length>>2);const out=[];for(let p=0;p<np;p++){if(inP[p])continue;const o=p*PG;for(let q=0;q<PG;q++){if(A[o+q]!==B[o+q]){out.push(p);break}}}return{grew:false,pages:out}}
function bfSetPages(P){const ranges=[];let s0=null,len=0;for(const p of P){if(s0!==null&&p===s0+len)len++;else{if(s0!==null)ranges.push([s0,len]);s0=p;len=1}}if(s0!==null)ranges.push([s0,len]);BF.ranges=ranges;BF.pages=P}
function bfMutate(){
  const C=BF.C,E=BF.E;let C2,a,b;const kind=bfRnd();
  if(kind<0.30&&BF.tr.length>0){
    const k=BF.tr[bfInt(BF.tr.length)];const d=bfPick([1,2,3,4,6,8,12,16,24,32]);C2=C.slice();
    if(bfRnd()<0.5){const pm=C[k-1];for(let i=k;i<Math.min(k+d,E);i++)C2[i]=pm;a=k;b=k+d}
    else{const nm=C[k];a=Math.max(0,k-d);for(let i=a;i<k;i++)C2[i]=nm;b=k}
  }else if(kind<0.65){
    a=bfInt(E);const L=bfPick([8,15,30,60,120,250]);b=Math.min(E,a+L);const base=C[a];let nm;
    const q=bfInt(8);const st=base&~(2|8);
    nm=q===0?base^1:q===1?base^4:q===2?st|2:q===3?st|8:q===4?st:q===5?(base^2):q===6?(base^8):(base&~1);
    C2=C.slice();for(let i=a;i<b;i++)C2[i]=nm;
  }else if(kind<0.85){
    a=bfInt(E);const d=bfPick([1,2,3,5,8,13]);b=a+300;
    if(bfRnd()<0.5){C2=new Uint8Array(C.length+d);C2.set(C.subarray(0,a));C2.fill(C[a],a,a+d);C2.set(C.subarray(a),a+d)}
    else{if(a+d>=C.length)return null;C2=new Uint8Array(C.length-d);C2.set(C.subarray(0,a));C2.set(C.subarray(a+d),a)}
  }else{
    a=bfInt(E);const L=bfPick([40,80,160,320]);b=Math.min(E,a+L);const per=bfPick([4,6,8,12,16]),duty=bfPick([0.25,0.5,0.75]);const dir=bfRnd()<0.5?2:8;C2=C.slice();
    for(let i=a;i<b;i++){const on=((i-a)%per)<per*duty;C2[i]=(C[i]&~(2|8))|(on?dir:0)}
  }
  return{C2:C2,a:a,b:b};
}
function bfAhead(u,T){const dv=new DataView(u.buffer,u.byteOffset,u.byteLength);const o=14+((u[11]&2)?3:0);const x=dv.getFloat32(o,true),y=dv.getFloat32(o+4,true),z=dv.getFloat32(o+8,true);const P=BF.pos,kT=Math.floor(T/BF.PS),np=P.length/3;const w=Math.ceil(1500/BF.PS);let bj=-1,bd=1e30;for(let j=Math.max(0,kT-w);j<=Math.min(np-1,kT+w);j++){const dx=P[3*j]-x,dy=P[3*j+1]-y,dz=P[3*j+2]-z;const d=dx*dx+dy*dy+dz*dz;if(d<bd){bd=d;bj=j}}return bj<0?-1e9:(bj-kT)*BF.PS}
function bfImprove(sliceMs){
  const t0=performance.now();let tried=0,passed=0,acc=0;const E0=BF.E;
  while(performance.now()-t0<sliceMs){
    tried++;const mu=bfMutate();if(!mu)continue;const C2=mu.C2,len2=C2.length;
    let si=Math.min(Math.floor(mu.a/BF.S),BF.snaps.length-1);const s0=si*BF.S;
    let T=Math.ceil((mu.b+BF.M)/BF.PS)*BF.PS;if(T>=BF.E-2)T=BF.E-2;if(T<=s0)continue;
    bfRestore(BF.snaps[si]);let f=s0,u=null,ev=-1;
    for(;f<=T;f++){u=new Uint8Array(n(BF.car,BF.ctl[f<len2?C2[f]:C2[len2-1]]));if(bfEvent(u)){ev=f+1;break}}
    if(ev<0){const ah=bfAhead(u,T);if(ah<BF.PS)continue;passed++;
      for(;f<BF.E;f++){u=new Uint8Array(n(BF.car,BF.ctl[f<len2?C2[f]:C2[len2-1]]));if(bfEvent(u)){ev=f+1;break}}
    }
    if(ev>0&&ev<BF.E){
      bfRestoreFull();const rec={snaps:[],pos:[]};const E2=bfSim(C2,0,BF.E,rec);
      if(E2>0&&E2<BF.E){BF.C=C2.slice(0,E2);BF.E=E2;BF.snaps=rec.snaps;BF.pos=rec.pos;BF.tr=bfTransitions(BF.C);acc++}
    }
  }
  let leaked=false;const lk=bfLeak();
  if(lk.grew)return{err:'physics memory grew'};
  if(lk.pages.length>0){leaked=true;const set=new Set(BF.pages);for(const p of lk.pages)for(let k=-2;k<=2;k++)if(p+k>=0)set.add(p+k);bfSetPages(Array.from(set).sort((x,y)=>x-y));bfSetBaseline(BF.C,BF.E)}
  return{tried:tried,passed:passed,acc:acc,E:BF.E,improved:BF.E<E0,leaked:leaked}
}
function __bf(d){
  const m=d.bf;
  if(m==='ping'){postMessage({bf:'pong'});return}
  if(m==='setup'){
    const tr=Ko.fromSaveString(d.trackData);if(null==tr){postMessage({bf:'err',msg:'could not load the track'});return}
    const st=tr.getStartTransform();if(null==st){postMessage({bf:'err',msg:'track has no start'});return}
    BF.car={id:900,hasFinished:false,frames:0};BF.target=d.target;BF.rs=(d.seed>>>0)||1;
    s(900,d.mountainVertices,new R(d.mountainOffset.x,d.mountainOffset.y,d.mountainOffset.z),tr,st);
    BF.base=t.HEAPU8.slice();postMessage({bf:'setupdone',heap:BF.base.length});return}
  if(m==='verify'){bfRestoreFull();const E=bfSim(d.C,0,BF.hard,null);postMessage({bf:'verified',E:E});return}
  if(m==='calibrate'){
    const base=BF.base,PG=1024,np=base.length/4096,dirty=new Set();
    BF.C=d.C;BF.E=d.E;BF.tr=bfTransitions(d.C);
    const runs=[d.C];for(let k=0;k<d.variants;k++){const mu=bfMutate();if(mu)runs.push(mu.C2)}
    for(const C of runs){bfRestoreFull();const len=C.length;
      for(let f=0;f<d.E+300;f++){const u=new Uint8Array(n(BF.car,BF.ctl[f<len?C[f]:C[len-1]]));
        if(f%200===199||bfEvent(u)){const H=t.HEAPU8;const A=new Uint32Array(base.buffer),B=new Uint32Array(H.buffer,H.byteOffset,H.length>>2);for(let p=0;p<np;p++){if(dirty.has(p))continue;const o=p*PG;for(let q=0;q<PG;q++){if(A[o+q]!==B[o+q]){dirty.add(p);break}}}}
        if(bfEvent(u))break}}
    const grown=new Set();for(const p of dirty)for(let k=-d.margin;k<=d.margin;k++){const pp=p+k;if(pp>=0&&pp<np)grown.add(pp)}
    postMessage({bf:'calibrated',pages:Array.from(grown).sort((x,y)=>x-y),raw:dirty.size});return}
  if(m==='baseline'){bfSetPages(d.pages);const E=bfSetBaseline(d.C,d.E);postMessage({bf:'baselined',E:E});return}
  if(m==='improve'){const r=bfImprove(d.slice);r.bf='improved';if(r.improved)r.C=BF.C.slice();postMessage(r);return}
  if(m==='rebase'){const E=bfSetBaseline(d.C,d.E);postMessage({bf:'rebased',E:E});return}
}
onmessage=(ev)=>{const d=ev.data;if(d&&d.bf){try{__bf(d)}catch(err){postMessage({bf:'err',msg:'worker exception in '+d.bf+': '+String(err&&err.stack||err)})}}else r(ev)};
