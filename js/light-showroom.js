/* Lightweight, locally generated showroom geometry. No model downloads. */
(() => {
  'use strict';
  const TAU = Math.PI * 2;
  const specs = [
    'crown', 'petal', 'cascade', 'lotus', 'drum', 'ice',
    'imperial', 'modern', 'halo', 'royal', 'drops'
  ];
  function create(id, T) {
    const kind = specs[Number(id) - 1] || specs[0];
    const group = new T.Group();
    // All repeated pieces are batched into a handful of meshes.
    const batches = Array.from({length: 5}, () => []);
    const [gold, glass, frost, cool, warm] = batches;
    const tri = (b, a, c, d) => b.push(...a, ...c, ...d);
    function loft(b, rows) {
      const n = rows[0].length;
      for (let j = 0; j < rows.length - 1; j++) {
        for (let i = 0; i < n; i++) {
          const a = rows[j][i], c = rows[j][(i+1)%n];
          const d = rows[j+1][(i+1)%n], e = rows[j+1][i];
          tri(b,a,c,d); tri(b,a,d,e);
        }
      }
      for (let i=1;i<n-1;i++) {
        tri(b,rows[0][0],rows[0][i+1],rows[0][i]);
        const last=rows[rows.length-1]; tri(b,last[0],last[i],last[i+1]);
      }
    }
    function radial(r,y,a,x=0,z=0) {
      return [(r+z)*Math.cos(a)-x*Math.sin(a), y, (r+z)*Math.sin(a)+x*Math.cos(a)];
    }
    function ring(b,r,y,t=.012,segments=48) {
      const at=(i,j)=>{
        const a=TAU*i/segments, v=TAU*j/6;
        return radial(r+t*Math.cos(v),y+t*Math.sin(v),a);
      };
      for(let i=0;i<segments;i++) for(let j=0;j<6;j++){
        const a=at(i,j),c=at(i+1,j),d=at(i+1,j+1),e=at(i,j+1);
        tri(b,a,c,d);tri(b,a,d,e);
      }
    }
    function prism(b,r,y,a,w,d,h) {
      const outline=[[-.75,-1],[.75,-1],[1,-.75],[1,.75],[.75,1],[-.75,1],[-1,.75],[-1,-.75]];
      loft(b,[[-.5,.52],[-.37,1],[.36,1],[.5,.6]].map(([v,s])=>
        outline.map(([x,z])=>radial(r,y+v*h,a,x*w*s/2,z*d*s/2))));
    }
    function petal(b,r,y,a,w,h,d) {
      loft(b,[0,.19,.50,.81,1].map(u=>{
        const s=Math.max(.06,Math.sin(Math.PI*u)**.8);
        return Array.from({length:6},(_,i)=>radial(r,y+(u-.5)*h,a,
          w*.5*s*Math.cos(TAU*i/6),d*.5*s*Math.sin(TAU*i/6)));
      }));
    }
    function bead(b,r,y,a,s) {
      loft(b,[[-.9,.24],[-.48,.86],[0,1],[.48,.86],[.9,.24]].map(([v,k],j)=>
        Array.from({length:6},(_,i)=>{
          const q=TAU*(i+(j%2)*.5)/6;
          return radial(r,y+s*v,a,s*k*Math.cos(q),s*k*Math.sin(q));
        })));
    }
    function star(r,y,a,s) {
      const center=radial(r,y,a,0,.045);
      const points=Array.from({length:10},(_,i)=>{
        const q=TAU*i/10, k=i%2?.4:1;
        return radial(r,y+Math.cos(q)*s*k,a,Math.sin(q)*s*k);
      });
      points.forEach((p,i)=>tri(gold,p,points[(i+1)%10],center));
    }
    function tier(r,y,n,h=.24) {
      ring(gold,r,y+h/2+.01);
      for(let i=0;i<n;i++) prism(glass,r,y,TAU*i/n,TAU*r/n*.81,.065,h);
    }
    function canopy(y=1.05) {
      loft(gold,[[.028,.03],[.028,y-.22],[.22,y-.03],[.23,y]].map(([r,v])=>
        Array.from({length:20},(_,i)=>radial(r,v,TAU*i/20))));
      ring(gold,.22,y,.01,32);
    }
    if(kind==='crown'||kind==='petal') {
      canopy();
      ring(gold,1.03,.04);
      for(let i=0;i<24;i++){
        const a=TAU*i/24;
        if(kind==='petal') petal(frost,1.03,.23,a,.22,.65,.105);
        else {
          const p=[radial(1.03,.27,a),radial(1.03,.14,a,.115),
            radial(1.03,.01,a),radial(1.03,.14,a,-.115)];
          const front=radial(1.03,.14,a,0,.06), back=radial(1.03,.14,a,0,-.04);
          for(let j=0;j<4;j++){tri(glass,p[j],p[(j+1)%4],front);tri(glass,p[(j+1)%4],p[j],back);}
        }
      }
      [[1,-.19,40],[.82,-.48,32],[.63,-.77,25],[.43,-1.06,17],[.25,-1.34,10],[.10,-1.57,5]]
        .forEach(([r,y,n])=>tier(r,y,n));
    } else if(kind==='cascade') {
      canopy(1.65);
      [[.22,1.32,14],[.38,1.06,20],[.53,.81,26]].forEach(([r,y,n])=>tier(r,y,n,.23));
      [[.72,.56,3],[.9,.2,3],[.76,-.12,3],[.54,-.78,10],[.43,-1.76,9],[.32,-2.61,7],[.2,-3.3,6]]
        .forEach(([r,y,rows])=>{
          const n=Math.max(8,Math.floor(TAU*r/.12));
          for(let j=0;j<rows;j++){
            if(j===0||j===rows-1)ring(gold,r,y-j*.11+.05,.008);
            for(let i=0;i<n;i++)bead(glass,r,y-j*.11,TAU*(i+(j%2)*.5)/n,.052);
          }
        });
      for(let i=0;i<12;i++)star(.94,.20,TAU*i/12,.115);
    } else if(['drum','ice','imperial'].includes(kind)){
      canopy();
      const rings={
        drum:[[1,0,38],[.85,-.27,32],[.64,-.50,24],[.40,-.70,16],[.17,-.86,7]],
        ice:[[.85,0,32],[.71,-.24,27],[.54,-.46,20],[.34,-.65,14],[.14,-.80,6]],
        imperial:[[1.12,0,42],[.99,-.30,36],[.84,-.58,30],[.66,-.84,24],[.46,-1.07,17],[.25,-1.27,10],[.09,-1.42,5]]
      };
      rings[kind].forEach(([r,y,n],j)=>tier(r,y,n,j===0?.28:.22));
    } else if(kind==='lotus'){
      canopy(1.7);
      for(let i=0;i<12;i++)petal(frost,.26,1.3,TAU*i/12,.16,.45,.12);
      for(let j=0;j<10;j++)for(let i=0;i<10;i++)bead(glass,.17,1.12-j*.09,TAU*i/10,.045);
      [[.32,.19,16],[.48,.03,22],[.67,-.13,28],[.86,-.29,34]].forEach(([r,y,n])=>tier(r,y,n,.15));
      [[1,-.49,28],[.77,-.84,22],[.46,-1.12,15]].forEach(([r,y,n])=>{
        ring(gold,r,y);
        for(let i=0;i<n;i++)petal(i%4?frost:glass,r,y-.12,TAU*i/n,.21,.32,.16);
      });
      tier(.24,-1.35,12,.19);
    } else if(kind==='modern'){
      canopy(1.25);ring(gold,.83,0,.04);ring(gold,.83,-.22,.028);
      for(let i=0;i<20;i++){
        const a=TAU*i/20;petal(frost,.83,-.1,a,.26,.39,.22);
        prism(gold,.83,-.02,a,.15,.11,.035);
      }
    } else if(kind==='halo'){
      // A wall light faces the viewer along +Z.
      ring(gold,.49,0,.055);ring(gold,.38,0,.024);ring(frost,.43,0,.045);
      ring(cool,.43,.012,.012);ring(warm,.43,-.012,.012);
    } else if(kind==='royal'){
      for(let i=0;i<5;i++){
        const x=(i-2)*.105;
        prism(glass,Math.abs(x),0,x<0?Math.PI:0,.09,.09,1.55-Math.abs(i-2)*.12);
      }
      for(const y of [-.42,.42])for(let i=0;i<5;i++)
        prism(gold,Math.abs((i-2)*.105),y,i<2?Math.PI:0,.105,.13,.09);
      prism(cool,.025,0,Math.PI,.025,.025,1.12);
      prism(warm,.025,0,0,.025,.025,1.12);
    } else {
      for(let j=0;j<3;j++){
        const r=.22+j*.24,n=8+j*8;ring(gold,r,.42);
        for(let i=0;i<n;i++){
          const a=TAU*i/n,len=.3+(2-j)*.2;
          for(let k=0;k<3;k++)bead(glass,r,.42-k*len/3,a,.046);
          petal(glass,r,.42-len-.11,a,.12,.25,.10);
        }
      }
      ring(cool,.22,.41,.012);ring(warm,.46,.41,.012);
    }
    if(!['halo','royal','drops'].includes(kind)){
      for(const y of (kind==='cascade'?[.25,-.8,-1.8,-2.7]:[-.14,-.50,-.88,-1.23])){
        if(kind!=='cascade' && y < -1 && ['drum','ice','modern'].includes(kind)) continue;
        ring(cool,.09,y,.018,16);ring(warm,.13,y,.018,16);
      }
    }
    const materials=[
      new T.MeshStandardMaterial({name:'Brass',color:0xcfa45e,metalness:.82,roughness:.22}),
      new T.MeshStandardMaterial({name:'Faceted glass',color:0xc9e3eb,metalness:.34,roughness:.095,flatShading:true,transparent:true,opacity:.78,depthWrite:true,side:T.DoubleSide}),
      new T.MeshStandardMaterial({name:'Frosted glass',color:0xf5e5cc,metalness:.15,roughness:.28,flatShading:true}),
      new T.MeshStandardMaterial({name:'LED_Soguk_Beyaz',color:0xffffff,emissive:0xf3f6ff,emissiveIntensity:0}),
      new T.MeshStandardMaterial({name:'LED_Sicak_Sari',color:0xffdc94,emissive:0xffc45c,emissiveIntensity:0})
    ];
    batches.forEach((positions,i)=>{
      if(!positions.length){materials[i].dispose();return;}
      const geo=new T.BufferGeometry();
      geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
      geo.computeVertexNormals();
      group.add(new T.Mesh(geo,materials[i]));
    });
    if(kind==='halo') group.rotation.x=Math.PI/2;
    return group;
  }
  window.LightShowroom = {create, count: specs.length};
})();
