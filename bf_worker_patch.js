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
function bfFit(C,E){const o=new Uint8Array(E);const n2=Math.min(C.length,E);o.set(C.subarray(0,n2));if(C.length<E)o.fill(C[C.length-1],C.length,E);return o}
function bfTransitions(C){const tr=[];for(let i=1;i<C.length;i++)if(C[i]!==C[i-1])tr.push(i);return tr}
function bfSetBaseline(C,Ehint){
  BF.S=Math.max(250,Math.ceil((Ehint>0?Ehint:30000)/80/50)*50);
  bfRestoreFull();const rec={snaps:[],pos:[]};const E=bfSim(C,0,BF.hard,rec);
  if(E<0)return -1;BF.C=bfFit(C,E);BF.E=E;BF.snaps=rec.snaps;BF.pos=rec.pos;BF.tr=bfTransitions(BF.C);return E}
function bfLeak(){const base=BF.base,H=t.HEAPU8;if(H.length!==base.length)return{grew:true,pages:[]};const PG=1024,np=base.length/4096;const inP=new Uint8Array(np);for(const rg of BF.ranges)for(let k=0;k<rg[1];k++)inP[rg[0]+k]=1;const A=new Uint32Array(base.buffer),B=new Uint32Array(H.buffer,H.byteOffset,H.length>>2);const out=[];for(let p=0;p<np;p++){if(inP[p])continue;const o=p*PG;for(let q=0;q<PG;q++){if(A[o+q]!==B[o+q]){out.push(p);break}}}return{grew:false,pages:out}}
function bfSetPages(P){const ranges=[];let s0=null,len=0;for(const p of P){if(s0!==null&&p===s0+len)len++;else{if(s0!==null)ranges.push([s0,len]);s0=p;len=1}}if(s0!==null)ranges.push([s0,len]);BF.ranges=ranges;BF.pages=P}
function bfMutate(){
  const C=BF.C,E=BF.E;let C2,a,b;const kind=bfRnd();
  if(kind<0.45&&BF.tr.length>0){
    const k=BF.tr[bfInt(BF.tr.length)];const d=bfPick([1,2,3,4,6,8,12,16,24,32]);C2=C.slice();
    if(bfRnd()<0.5){const pm=C[k-1];for(let i=k;i<Math.min(k+d,E);i++)C2[i]=pm;a=k;b=k+d}
    else{const nm=C[k];a=Math.max(0,k-d);for(let i=a;i<k;i++)C2[i]=nm;b=k}
  }else if(kind<0.75){
    a=bfInt(E);const L=bfPick([8,15,30,60,120,250]);b=Math.min(E,a+L);const base=C[a];let nm;
    const q=bfInt(8);const st=base&~(2|8);
    nm=q===0?base^1:q===1?base^4:q===2?st|2:q===3?st|8:q===4?st:q===5?(base^2):q===6?(base^8):(base&~1);
    C2=C.slice();for(let i=a;i<b;i++)C2[i]=nm;
  }else if(kind<0.90){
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
    let T1=Math.ceil((mu.b+250)/BF.PS)*BF.PS;if(T1>T)T1=T;
    bfRestore(BF.snaps[si]);let f=s0,u=null,ev=-1,early=false;
    for(;f<=T;f++){u=new Uint8Array(n(BF.car,BF.ctl[f<len2?C2[f]:C2[len2-1]]));if(bfEvent(u)){ev=f+1;break}
      if(f===T1&&T1<T){if(bfAhead(u,T1)<-8){early=true;break}}}
    if(early)continue;
    let cand=null;
    if(ev<0){const ah=bfAhead(u,T);if(ah<BF.PS)continue;passed++;
      const fstar=T+ah;const Ct=BF.C;const lt=Ct.length;
      // keep driving with the original inputs, lined up to where the car now is
      const snapState=bfSnap();let f2=T+1;
      for(;f2<BF.E;f2++){const idx=fstar+1+(f2-T-1);u=new Uint8Array(n(BF.car,BF.ctl[idx<lt?Ct[idx]:Ct[lt-1]]));if(bfEvent(u)){ev=f2+1;break}}
      if(ev>0&&ev<BF.E){const tail=Ct.subarray(Math.min(fstar+1,lt));const C3=new Uint8Array(T+1+tail.length);C3.set(C2.subarray(0,Math.min(T+1,len2)));if(len2<T+1)C3.fill(C2[len2-1],len2,T+1);C3.set(tail,T+1);cand=C3}
      else{
        bfRestore(snapState);ev=-1;
        for(let f3=T+1;f3<BF.E;f3++){u=new Uint8Array(n(BF.car,BF.ctl[f3<len2?C2[f3]:C2[len2-1]]));if(bfEvent(u)){ev=f3+1;break}}
        if(ev>0&&ev<BF.E)cand=C2;
      }
    }else if(ev<BF.E)cand=C2;
    if(cand&&ev>0&&ev<BF.E){
      bfRestoreFull();const rec={snaps:[],pos:[]};const E2=bfSim(cand,0,BF.E,rec);
      if(E2>0&&E2<BF.E){BF.C=bfFit(cand,E2);BF.E=E2;BF.snaps=rec.snaps;BF.pos=rec.pos;BF.tr=bfTransitions(BF.C);acc++}
    }
  }
  let leaked=false;const lk=bfLeak();
  if(lk.grew)return{err:'physics memory grew'};
  if(lk.pages.length>0){leaked=true;const set=new Set(BF.pages);for(const p of lk.pages)for(let k=-2;k<=2;k++)if(p+k>=0)set.add(p+k);bfSetPages(Array.from(set).sort((x,y)=>x-y));bfSetBaseline(BF.C,BF.E)}
  return{tried:tried,passed:passed,acc:acc,E:BF.E,improved:BF.E<E0,leaked:leaked}
}

// ---- drivable-surface distance fields: one per stretch (start -> cp1 -> cp2 -> ... -> finish)
function bfRotV(q,vx,vy,vz){const qx=q.x,qy=q.y,qz=q.z,qw=q.w;const cx=qy*vz-qz*vy,cy=qz*vx-qx*vz,cz=qx*vy-qy*vx;const tx=cx+qw*vx,ty=cy+qw*vy,tz=cz+qw*vz;const rx=qy*tz-qz*ty,ry=qz*tx-qx*tz,rz=qx*ty-qy*tx;return[vx+2*rx,vy+2*ry,vz+2*rz]}
function bfBuildField(d){
  const t0=performance.now(),g=d.g||1.5,ps=No.partSize,stepMax=d.stepMax||2.0,gapMax=d.gapMax||3;
  const cells=new Map();let x0=1e9,x1=-1e9,z0=1e9,z1=-1e9;const tris=[];
  const cps=[];let fin=null;
  BF.track.forEachPart((x,y,z,pid,rot,axis,col,order)=>{
    const dt=d.detectors[pid];
    if(dt&&(dt.type===0||dt.type===1)){const q=io(rot,axis);const r=bfRotV(q,dt.center[0],dt.center[1],dt.center[2]);const wp={p:[x*ps+r[0],y*ps+r[1],z*ps+r[2]],size:dt.size,order:order==null?0:order};if(dt.type===0)cps.push(wp);else fin=wp}
    const mesh=d.meshes[pid];if(!mesh)return;const q=io(rot,axis),ox=x*ps,oy=y*ps,oz=z*ps;
    for(let i=0;i+8<mesh.length;i+=9){
      const w=[0,0,0,0,0,0,0,0,0];
      for(let k=0;k<3;k++){const r=bfRotV(q,mesh[i+3*k],mesh[i+3*k+1],mesh[i+3*k+2]);w[3*k]=r[0]+ox;w[3*k+1]=r[1]+oy;w[3*k+2]=r[2]+oz}
      const e1x=w[3]-w[0],e1y=w[4]-w[1],e1z=w[5]-w[2],e2x=w[6]-w[0],e2y=w[7]-w[1],e2z=w[8]-w[2];
      const nx=e1y*e2z-e1z*e2y,ny=e1z*e2x-e1x*e2z,nz=e1x*e2y-e1y*e2x;const nl=Math.sqrt(nx*nx+ny*ny+nz*nz);
      if(nl<1e-6||Math.abs(ny)/nl<0.5)continue;
      tris.push(w);for(let k=0;k<3;k++){const px=w[3*k],pz=w[3*k+2];if(px<x0)x0=px;if(px>x1)x1=px;if(pz<z0)z0=pz;if(pz>z1)z1=pz}
    }});
  cps.sort((a,b)=>a.order-b.order);const wps=cps.concat(fin?[fin]:[]);
  x0=Math.floor(x0/g)*g-g;z0=Math.floor(z0/g)*g-g;const W=Math.ceil((x1-x0)/g)+3,H=Math.ceil((z1-z0)/g)+3;
  for(const w of tris){
    const ax=w[0],ay=w[1],az=w[2],bx=w[3],by=w[4],bz=w[5],cx=w[6],cy=w[7],cz=w[8];
    const den=(bz-cz)*(ax-cx)+(cx-bx)*(az-cz);if(Math.abs(den)<1e-9)continue;
    const i0=Math.max(0,Math.floor((Math.min(ax,bx,cx)-x0)/g)),i1=Math.min(W-1,Math.floor((Math.max(ax,bx,cx)-x0)/g));
    const j0=Math.max(0,Math.floor((Math.min(az,bz,cz)-z0)/g)),j1=Math.min(H-1,Math.floor((Math.max(az,bz,cz)-z0)/g));
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
      const px=x0+(i+0.5)*g,pz=z0+(j+0.5)*g;
      const l1=((bz-cz)*(px-cx)+(cx-bx)*(pz-cz))/den,l2=((cz-az)*(px-cx)+(ax-cx)*(pz-cz))/den,l3=1-l1-l2;
      if(l1<-0.02||l2<-0.02||l3<-0.02)continue;
      const key=j*W+i;let arr=cells.get(key);if(!arr){arr=[];cells.set(key,arr)}arr.push(l1*ay+l2*by+l3*cy)}
  }
  const cs=new Int32Array(W*H+1);const hs=[];let total=0;
  for(let key=0;key<W*H;key++){cs[key]=total;const arr=cells.get(key);if(!arr)continue;arr.sort((p,q)=>p-q);let cur=arr[0];const out=[];
    for(let k=1;k<arr.length;k++){if(arr[k]-cur>1.0){out.push(cur);cur=arr[k]}else cur=arr[k]}out.push(cur);
    for(const h of out){hs.push(h);total++}}
  cs[W*H]=total;const N=total,hh=Float32Array.from(hs);
  const cellOf=new Int32Array(N);for(let key=0;key<W*H;key++)for(let k=cs[key];k<cs[key+1];k++)cellOf[k]=key;
  const dirs=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
  function dijkstra(seeds){
    const D=new Float64Array(N).fill(Infinity);const heap=[];
    function push(dv,nd){heap.push([dv,nd]);let c=heap.length-1;while(c>0){const p=(c-1)>>1;if(heap[p][0]<=heap[c][0])break;const tmp=heap[p];heap[p]=heap[c];heap[c]=tmp;c=p}}
    function pop(){const top=heap[0],last=heap.pop();if(heap.length){heap[0]=last;let c=0;for(;;){let l=2*c+1,r=l+1,m=c;if(l<heap.length&&heap[l][0]<heap[m][0])m=l;if(r<heap.length&&heap[r][0]<heap[m][0])m=r;if(m===c)break;const tmp=heap[m];heap[m]=heap[c];heap[c]=tmp;c=m}}return top}
    for(const sd of seeds){D[sd]=0;push(0,sd)}
    while(heap.length){const [dv,u]=pop();if(dv>D[u])continue;const key=cellOf[u],ui=key%W,uj=(key-ui)/W,uh=hh[u];
      for(const [di,dj] of dirs){const diag=(di&&dj)?1.4142:1;
        for(let st=1;st<=gapMax;st++){const ni=ui+di*st,nj=uj+dj*st;if(ni<0||nj<0||ni>=W||nj>=H)break;const nk=nj*W+ni;let found=false;
          for(let k=cs[nk];k<cs[nk+1];k++){if(Math.abs(hh[k]-uh)>stepMax*diag*st)continue;found=true;const nd=dv+g*diag*st;if(nd<D[k]){D[k]=nd;push(nd,k)}}
          if(found)break}}}
    return D}
  function seedsFor(wp){const seeds=[];const rx=Math.max(wp.size[0],wp.size[2])/2+g,ry=4;const ci=Math.floor((wp.p[0]-x0)/g),cj=Math.floor((wp.p[2]-z0)/g),rr=Math.ceil(rx/g)+1;
    for(let j=cj-rr;j<=cj+rr;j++)for(let i=ci-rr;i<=ci+rr;i++){if(i<0||j<0||i>=W||j>=H)continue;const px=x0+(i+0.5)*g,pz=z0+(j+0.5)*g;if(Math.hypot(px-wp.p[0],pz-wp.p[2])>rx)continue;
      for(let k=cs[j*W+i];k<cs[j*W+i+1];k++)if(Math.abs(hh[k]-wp.p[1])<=ry)seeds.push(k)}
    return seeds}
  BF.F={g:g,x0:x0,z0:z0,W:W,H:H,cs:cs,hh:hh,N:N,stage:[],wps:wps};
  const st=BF.startPos;const pts=[st].concat(wps.map(w=>w.p));const stageInfo=[];BF.L=[];BF.cumL=[0];
  for(let s=0;s<wps.length;s++){
    const D=dijkstra(seedsFor(wps[s]));BF.F.stage.push(D);
    const prev=pts[s];const dd=bfFieldD(s,prev[0],prev[1],prev[2]);const straight=Math.hypot(prev[0]-pts[s+1][0],prev[1]-pts[s+1][1],prev[2]-pts[s+1][2]);
    const L=dd<Infinity?dd:straight;BF.L.push(L);BF.cumL.push(BF.cumL[s]+L);stageInfo.push({connected:dd<Infinity,L:Math.round(L),straight:Math.round(straight)})}
  return{nodes:N,stages:stageInfo,total:Math.round(BF.cumL[wps.length]),ms:Math.round(performance.now()-t0)}
}
function bfFieldD(s,x,y,z){
  const F=BF.F;if(!F)return Infinity;const D=F.stage[s];const i=Math.floor((x-F.x0)/F.g),j=Math.floor((z-F.z0)/F.g);let best=Infinity,bdh=1e9;
  for(let rad=0;rad<=2&&best===Infinity;rad++){
    for(let jj=j-rad;jj<=j+rad;jj++)for(let ii=i-rad;ii<=i+rad;ii++){
      if(rad>0&&Math.abs(ii-i)<rad&&Math.abs(jj-j)<rad)continue;if(ii<0||jj<0||ii>=F.W||jj>=F.H)continue;
      const key=jj*F.W+ii;for(let k=F.cs[key];k<F.cs[key+1];k++){const dh=y-F.hh[k];if(dh>=-1.0&&dh<=3.5){const a=Math.abs(dh-0.8);if(D[k]<Infinity&&a<bdh){bdh=a;best=D[k]+(rad>0?rad*F.g:0)}}}}}
  return best}
// progress along the whole track for a car state: stretches before the current checkpoint count in full
function bfProgress(cp,x,y,z){const F=BF.F;const n=F.wps.length;const s=Math.min(cp,n-1);const L=BF.L[s];let d=bfFieldD(s,x,y,z);
  if(d===Infinity){const w=F.wps[s].p;d=Math.hypot(x-w[0],y-w[1],z-w[2])*1.0}
  return BF.cumL[s]+L-Math.min(d,L*3)}


// ---- braking foresight: look ahead along the road; going too fast toward an edge or obstacle is penalised
function bfSurfH(x,z,yref,lo,hi){const F=BF.F;const i=Math.floor((x-F.x0)/F.g),j=Math.floor((z-F.z0)/F.g);if(i<0||j<0||i>=F.W||j>=F.H)return NaN;const key=j*F.W+i;let best=NaN,bd=1e9;for(let k=F.cs[key];k<F.cs[key+1];k++){const dh=F.hh[k]-yref;if(dh>=lo&&dh<=hi&&Math.abs(dh)<bd){bd=Math.abs(dh);best=F.hh[k]}}return best}
function bfFreeRun(x,y,z,dx,dz,R){let yr=y,step=2;for(let d=step;d<=R;d+=step){const px=x+dx*d,pz=z+dz*d;const h=bfSurfH(px,pz,yr,-2.5,2.5);if(h!==h){
      // a void: a wide gap with a landing beyond is a jump, not a hazard
      for(let e=d;e<=d+45;e+=step){const hh=bfSurfH(x+dx*e,z+dz*e,yr,-30,3);if(hh===hh){if(e-d>=12)return R;break}}
      return d-step}yr=h}return R}
function bfHazardPenalty(dc){
  if(dc.speed<40)return 0;const R=BF.HR||150;
  const fw=bfRotV({x:dc.qx,y:dc.qy,z:dc.qz,w:dc.qw},0,0,1);const hl=Math.hypot(fw[0],fw[2]);if(hl<0.3)return 0;const fx=fw[0]/hl,fz=fw[2]/hl;
  const y0=dc.y-0.8;if(bfSurfH(dc.x,dc.z,y0,-2.5,2.5)!==bfSurfH(dc.x,dc.z,y0,-2.5,2.5))return 0;
  let best=0;for(const a of [-0.42,-0.21,0,0.21,0.42]){const c=Math.cos(a),sn=Math.sin(a);const r=bfFreeRun(dc.x,y0,dc.z,fx*c-fz*sn,fx*sn+fz*c,R);if(r>best)best=r;if(best>=R)return 0}
  const vmax=Math.sqrt(2*(BF.BA||12)*Math.max(0,best-8))*3.6;return 0.7*Math.max(0,dc.speed-vmax)}

// ---- driving from scratch (beam search guided by the road-distance fields)
function bfDecodeB(u){const dv=new DataView(u.buffer,u.byteOffset,u.byteLength);const fl=u[11];const fin=(fl&2)!==0;let o=12,ff=-1;if(fin){ff=u[o]|u[o+1]<<8|u[o+2]<<16;o+=3}const cp=dv.getUint16(o,true);o+=2;return{frames:u[4]|u[5]<<8|u[6]<<16,speed:dv.getFloat32(7,true),fin:fin,fl:fl,ff:ff,cp:cp,x:dv.getFloat32(o,true),y:dv.getFloat32(o+4,true),z:dv.getFloat32(o+8,true),qx:dv.getFloat32(o+12,true),qy:dv.getFloat32(o+16,true),qz:dv.getFloat32(o+20,true),qw:dv.getFloat32(o+24,true)}}
function bfScoreB(dc){if(dc.fin)return 1e9-dc.ff;let pr=bfProgress(dc.cp,dc.x,dc.y,dc.z);const upY=1-2*(dc.qx*dc.qx+dc.qz*dc.qz);if(upY<0.2&&Math.abs(dc.speed)<10)pr-=400;return pr-bfHazardPenalty(dc)}
function __bf(d){
  const m=d.bf;
  if(m==='ping'){postMessage({bf:'pong'});return}
  if(m==='setup'){
    const tr=Ko.fromSaveString(d.trackData);if(null==tr){postMessage({bf:'err',msg:'could not load the track'});return}
    const st=tr.getStartTransform();if(null==st){postMessage({bf:'err',msg:'track has no start'});return}
    BF.track=tr;BF.startPos=[st.position.x,st.position.y,st.position.z];BF.car={id:900,hasFinished:false,frames:0};BF.target=d.target;BF.rs=(d.seed>>>0)||1;
    s(900,d.mountainVertices,new R(d.mountainOffset.x,d.mountainOffset.y,d.mountainOffset.z),tr,st);
    BF.base=t.HEAPU8.slice();postMessage({bf:'setupdone',heap:BF.base.length});return}
  if(m==='field'){const r=bfBuildField(d);postMessage(Object.assign({bf:'fielddone'},r));return}
  if(m==='fieldq'){const o=[];for(let i=0;i<d.pts.length;i+=4)o.push(bfProgress(d.pts[i],d.pts[i+1],d.pts[i+2],d.pts[i+3]));postMessage({bf:'fieldq',P:o});return}
  if(m==='fieldimg'){const F=BF.F,D=F.stage[d.stage];const img=new Float32Array(F.W*F.H).fill(NaN),hm=new Float32Array(F.W*F.H).fill(NaN);for(let key=0;key<F.W*F.H;key++){let bd=NaN,bh=NaN;for(let k=F.cs[key];k<F.cs[key+1];k++){if(D[k]<Infinity){bd=D[k];bh=F.hh[k]}}img[key]=bd;hm[key]=bh}postMessage({bf:'fieldimg',W:F.W,H:F.H,g:F.g,x0:F.x0,z0:F.z0,img:img,hm:hm,wps:F.wps.map(w=>w.p)});return}
  if(m==='bcalibrate'){
    const base=BF.base,PG=1024,np=base.length/4096,dirty=new Set();
    function scan(){const H=t.HEAPU8;const A=new Uint32Array(base.buffer),B=new Uint32Array(H.buffer,H.byteOffset,H.length>>2);for(let p=0;p<np;p++){if(dirty.has(p))continue;const o=p*PG;for(let q=0;q<PG;q++){if(A[o+q]!==B[o+q]){dirty.add(p);break}}}}
    for(let run=0;run<d.runs;run++){bfRestoreFull();BF.rs=1234+run*77;let a=1;
      for(let f=0;f<d.frames;f++){if(f%40===0){const r=bfRnd();a=r<0.5?1:r<0.65?9:r<0.8?3:r<0.88?8:r<0.94?2:r<0.97?4:0;if(run%2===1&&bfRnd()<0.1)a|=4}
        const u=new Uint8Array(n(BF.car,BF.ctl[a]));if(f%500===499)scan();if(bfEvent(u))break}
      scan()}
    const grown=new Set();for(const p of dirty)for(let k=-d.margin;k<=d.margin;k++){const pp=p+k;if(pp>=0&&pp<np)grown.add(pp)}
    postMessage({bf:'bcalibrated',pages:Array.from(grown).sort((x,y)=>x-y),raw:dirty.size});return}
  if(m==='bsetpages'){bfSetPages(d.pages);bfRestoreFull();const root=bfSnap();postMessage({bf:'bpages',root:root,bytes:root.length},[root.buffer]);return}
  if(m==='bgetpages'){const out=[];for(const p of d.pages)out.push(BF.base.slice(p*4096,(p+1)*4096));postMessage({bf:'bgot',data:out});return}
  if(m==='bexpand'){
    const keep=[],K=d.keep;let total=0;
    for(let ni=0;ni<d.nodes.length;ni++){const node=d.nodes[ni];
      for(let ai=0;ai<d.actions.length;ai++){
        bfRestore(node.delta);let u=null;const c=BF.ctl[d.actions[ai]];
        for(let k=0;k<d.seg;k++){u=new Uint8Array(n(BF.car,c));if(bfEvent(u))break}
        const dc=bfDecodeB(u);const sc=bfScoreB(dc);total++;
        if(keep.length>=K&&sc<=keep[keep.length-1].score)continue;
        const ent={ni:ni,ai:ai,score:sc,dc:dc,delta:dc.fin?null:bfSnap()};
        let pos=keep.length;while(pos>0&&keep[pos-1].score<sc)pos--;keep.splice(pos,0,ent);if(keep.length>K)keep.pop()}}
    const tr=[];for(const k of keep)if(k.delta)tr.push(k.delta.buffer);
    const lk=bfLeak();postMessage({bf:'bexpanded',children:keep,n:total,leak:lk},tr);return}
  if(m==='probe'){
    bfRestoreFull();const C=d.C;for(let f=0;f<C.length;f++)n(BF.car,BF.ctl[C[f]]);const snap=t.HEAPU8.slice();const out=[];
    for(const tst of d.tests){t.HEAPU8.set(snap);let u=null;for(let f=0;f<tst.frames;f++){u=new Uint8Array(n(BF.car,BF.ctl[tst.mask]))}const dc=bfDecodeB(u);
      out.push({mask:tst.mask,frames:tst.frames,x:+dc.x.toFixed(1),y:+dc.y.toFixed(1),z:+dc.z.toFixed(1),speed:+dc.speed.toFixed(0),cp:dc.cp,up:+(1-2*(dc.qx*dc.qx+dc.qz*dc.qz)).toFixed(2),score:+bfScoreB(dc).toFixed(1),prog:+bfProgress(dc.cp,dc.x,dc.y,dc.z).toFixed(1),haz:+bfHazardPenalty(dc).toFixed(1)})}
    postMessage({bf:'probed',out:out});return}
  if(m==='verify'){bfRestoreFull();const E=bfSim(d.C,0,BF.hard,null);postMessage({bf:'verified',E:E});return}
  if(m==='prepare'){
    const base=BF.base,PG=1024,np=base.length/4096,dirty=new Set();const C=d.C,len=C.length;BF.hard=Math.min(600000,len+3000);bfRestoreFull();let E=-1;
    function scan(){const H=t.HEAPU8;const A=new Uint32Array(base.buffer),B=new Uint32Array(H.buffer,H.byteOffset,H.length>>2);for(let p=0;p<np;p++){if(dirty.has(p))continue;const o=p*PG;for(let q=0;q<PG;q++){if(A[o+q]!==B[o+q]){dirty.add(p);break}}}}
    for(let f=0;f<BF.hard;f++){const u=new Uint8Array(n(BF.car,BF.ctl[f<len?C[f]:C[len-1]]));if(f%400===399)scan();if(bfEvent(u)){E=f+1;scan();break}}
    const grown=new Set();for(const p of dirty)for(let k=-d.margin;k<=d.margin;k++){const pp=p+k;if(pp>=0&&pp<np)grown.add(pp)}
    postMessage({bf:'prepared',E:E,pages:Array.from(grown).sort((x,y)=>x-y),raw:dirty.size});return}
  if(m==='baseline'){BF.hard=Math.min(600000,d.C.length+3000);bfSetPages(d.pages);const E=bfSetBaseline(d.C,d.E);postMessage({bf:'baselined',E:E});return}
  if(m==='improve'){const r=bfImprove(d.slice);r.bf='improved';if(r.improved)r.C=BF.C.slice();postMessage(r);return}
  if(m==='rebase'){BF.hard=Math.min(600000,d.C.length+3000);const E=bfSetBaseline(d.C,d.E);postMessage({bf:'rebased',E:E});return}
}
onmessage=(ev)=>{const d=ev.data;if(d&&d.bf){try{__bf(d)}catch(err){postMessage({bf:'err',msg:'worker exception in '+d.bf+': '+String(err&&err.stack||err)})}}else r(ev)};
