import {controls,knobs,switches,owner,surfaces} from './finish.js';

const byId=id=>document.getElementById(id);
const parts=['face','cover','tray','interface','switch','encoder'];

// Onshape exports metres with the face tilted 25° from vertical.
// Align all six bodies to the same face-centred millimetre coordinate system.
async function loadBody(T,loader,name){
  const gltf=await loader.loadAsync('/parts/'+name+'.glb');
  const fixed=[],moving=[];
  gltf.scene.traverse(obj=>{
    if(!obj.isMesh)return;
    const geo=obj.geometry;
    geo.scale(1000,1000,1000);
    geo.rotateX(-65*Math.PI/180);
    geo.translate(0,-11.51,-82.54);
    geo.computeBoundingBox();
    // The encoder export includes the board, threaded bush and D-shaft.
    if(name==='encoder' && geo.boundingBox.min.z>3.46)moving.push(geo);
    else fixed.push(geo);
  });
  const result={body:T.mergeGeometries(fixed)};
  if(moving.length)result.rotor=T.mergeGeometries(moving);
  return result;
}

async function assembly(host,images){
  const canvas=document.createElement('canvas');
  const context=canvas.getContext('webgl2',{alpha:true,antialias:true});
  if(!context)return flatView(host,images);
  const T=await import('./vendor/three.js');
  const renderer=new T.WebGLRenderer({canvas,context});
  const loader=new T.GLTFLoader();
  const [face,cover,tray,layer,button,encoder]=await Promise.all(parts.map(name=>loadBody(T,loader,name)));
  // A long focal length keeps the front elevation and shaft outlines concentric.
  const scene=new T.Scene(), camera=new T.PerspectiveCamera(1);
  const plate=new T.Group();
  scene.add(plate);
  const solid=new T.MeshBasicMaterial({color:0x1a1a1a,side:T.DoubleSide});
  function add(parent,geo,mat,x=0,y=0,z=0){
    const m=new T.Mesh(geo,mat);parent.add(m);m.position.set(x,y,z);return m;
  }
  function print(canvas){
    const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
    map.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
    return new T.MeshBasicMaterial({map,transparent:true,alphaTest:.1});
  }
  function decal(parent,w,h,material,x,y,z){
    return add(parent,new T.PlaneGeometry(w,h),material,x,y,z);
  }
  for(const part of [tray,cover,layer,face])add(plate,part.body,solid);
  const ink=print(images.face);
  decal(plate,150,100,ink,0,0,.03);
  const caps=images.caps.map(states=>states.map(print));
  const dials=images.dials.map(print);
  const moving=new Map();
  for(const {id,x,y} of switches){
    const group=new T.Group();plate.add(group);
    group.position.set(x,y,0);
    add(group,button.body,solid,50,-29.26,0);
    const top=decal(group,15,15,caps[id-1][0],0,0,2.34);
    moving.set(id,(press,angle,flash)=>{
      group.position.z=-press*1.98;
      top.material=caps[id-1][press>.1?1:flash?2:0];
    });
  }
  for(const {x,y,id} of knobs){
    add(plate,encoder.body,solid,x+30.375);
    const rotor=new T.Group();plate.add(rotor);
    rotor.position.set(x,y,0);
    add(rotor,encoder.rotor,solid,30.375,22.87);
    const dial=decal(rotor,13,13,dials[0],0,0,11.44);
    moving.set(id,(press,angle)=>{
      rotor.rotation.z=-angle;
      rotor.position.z=-press*2.7;
      dial.material=dials[+(press>.1)];
    });
  }
  await renderer.compileAsync(scene,camera);
  host.replaceChildren(renderer.domElement);
  const point=new T.Vector3();
  return {
    async ready(){
      // Wait for the hidden first render to reach the GPU, not just for fetch().
      const fence=context.fenceSync(context.SYNC_GPU_COMMANDS_COMPLETE,0);
      if(!fence)return;
      context.flush();
      while(context.clientWaitSync(fence,0,0)===context.TIMEOUT_EXPIRED)
        await new Promise(requestAnimationFrame);
      context.deleteSync(fence);
    },
    resize(w,h){
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1,2));
      renderer.setSize(w,h,false);
      camera.aspect=w/h;
      camera.updateProjectionMatrix();
    },
    refresh(){
      function upload(material,canvas){
        material.map.image=canvas;
        material.map.needsUpdate=true;
        renderer.initTexture(material.map);
      }
      upload(ink,images.face);
      caps.forEach((set,i)=>set.forEach((m,j)=>upload(m,images.caps[i][j])));
      dials.forEach((m,i)=>upload(m,images.dials[i]));
    },
    draw(view,states){
      const {scale,w,h,cx,cy,dx,dy}=view;
      const distance=h/(2*scale*Math.tan(camera.fov*Math.PI/360));
      camera.near=distance-50;
      camera.far=distance+200;
      camera.setViewOffset(w,h,dx,dy,w,h);
      camera.position.set(cx,cy,distance);
      for(const [id,update] of moving)update(states[id].press,states[id].angle,states[id].flash);
      renderer.render(scene,camera);
    },
    project(x,y,z,{w,h}){
      point.set(x,y,z).applyMatrix4(plate.matrixWorld).project(camera);
      return [(point.x+1)*w/2,(1-point.y)*h/2];
    }
  };
}

// A fully mappable front view for machines without hardware acceleration.
function flatView(host,images){
  const canvas=document.createElement('canvas'),g=canvas.getContext('2d');
  host.replaceChildren(canvas);
  return {
    resize(w,h){canvas.width=w*2;canvas.height=h*2},
    refresh(){},
    project(x,y,z,{w,h,cx,cy,scale,dx,dy}){return [w/2-dx+(x-cx)*scale,h/2-dy-(y-cy)*scale]},
    draw({w,h,cx,cy,scale,dx,dy},states){
      g.resetTransform();g.clearRect(0,0,2*w,2*h);
      g.translate(w-2*(cx*scale+dx),h+2*(cy*scale-dy));g.scale(2*scale,2*scale);
      g.drawImage(images.face,-75,-50,150,100);
      for(const {x,y,id} of switches){
        const p=states[id].press;
        g.drawImage(images.caps[id-1][p>.1?1:states[id].flash?2:0],x-7.5+p*.4,-y-7.5+p,15-p*.8,15-p*.8);
      }
      for(const {x,y,id} of knobs){
        g.save();g.translate(x,-y+states[id].press);g.rotate(states[id].angle);
        g.drawImage(images.dials[+(states[id].press>.1)],-6.5,-6.5,13,13);g.restore();
      }
    }
  };
}

export async function createViewer(bindings){
  const stage=byId('stage'),host=byId('model');
  await document.fonts.ready;
  const images=surfaces(bindings);
  let model;
  try {model=await assembly(host,images)}
  catch(error){
    console.warn('Using the front view',error);
    model=flatView(host,images);
  }
  model.refresh();
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const states=[null,...controls.map(()=>({press:0,angle:0,target:0,held:false,local:false,until:0}))];
  const rest={zoom:1,cx:0,cy:0,dx:0,dy:0};
  const view={...rest},goal={...rest};
  const panel=byId('inspector');
  let focus=0,frame,previous=0,w,h,baseScale;
  let visible=false,introStart=null,sweep=false;
  function layout(){
    const compact=w<=740;
    const space=compact?216:190;
    baseScale=Math.max(1,Math.min(w/165,(h-space)/108,7.3));
    document.querySelector('main').style.setProperty('--plate',baseScale*150+'px');
    if(!focus){
      Object.assign(goal,rest,{dy:compact?-12:0});
      return;
    }
    const c=controls[owner(focus)-1];
    // Aim into the box from either edge, keeping adjacent lights behind the glass.
    const vertical=compact&&h>w;
    const side=c.x>1?-1:1;
    const above=c.y<0;
    const pw=panel.offsetWidth,ph=panel.offsetHeight;
    let scale,dx,dy,px,py;
    if(vertical){
      const free=Math.max(110,h-ph-44);
      scale=Math.min(w/32,free/24,15);
      dx=0;
      dy=(above?-1:1)*(ph+12)/2;
      px=w/2;
      py=above?ph/2+18:h-ph/2-18;
    }else{
      scale=Math.min(w/65,h/46,20);
      const spacing=Math.max(25*scale,pw/2+10*scale+24);
      const offset=Math.min(spacing/2,(w-pw)/2-18);
      dx=side*(spacing-offset);
      dy=focus>10?-Math.min(8*scale,h*.18):0;
      px=w/2+side*offset;
      py=h/2+(focus>10?-h*.065:0);
    }
    panel.style.left=px+'px';panel.style.top=py+'px';
    Object.assign(goal,{zoom:scale/baseScale,cx:c.x,cy:c.y,dx,dy});
  }

  function paint(time){
    frame=null;
    const dt=previous?Math.min(100,time-previous):16;previous=time;
    let more=false;
    function approach(obj,key,target,speed){
      const d=target-obj[key];
      if(reduced.matches||Math.abs(d)<.001)obj[key]=target;
      else {obj[key]+=d*(1-Math.exp(-dt/speed));more=true}
    }
    const elapsed=introStart===null?Infinity:time-introStart;
    if(elapsed<700&&!reduced.matches){
      const blend=Math.max(0,1-elapsed/480)**3;
      view.zoom=1-.045*blend;
      view.dy=goal.dy-8*blend;
      more=true;
    }else{
      for(const k in goal)approach(view,k,goal[k],60);
    }
    for(const {id} of controls){
      const s=states[id],active=s.local||s.held||s.until>time;
      const lightTime=elapsed-100-((id-1)%5)*90;
      s.flash=sweep&&id<=10&&lightTime>0&&lightTime<145;
      if(s.until>time)more=true;
      approach(s,'press',+active,active?18:35);
      approach(s,'angle',s.target,55);
      byId('tile'+id).classList.toggle('held',active);
    }
    const scale=baseScale*view.zoom;
    const params={...view,w,h,scale};
    model.draw(params,states);
    for(const {id,x,y,color} of controls){
      const target=byId('tile'+id);
      const [left,top]=model.project(x,y,id<=10?2:4,params);
      const side=Math.max(44,(id<=10?16.8:13)*scale);
      target.style.cssText='left:'+left+'px;top:'+top+'px;width:'+side+'px;height:'+side+'px';
      if(color)target.style.setProperty('--glow',color+'55');
      if(id===owner(focus)){
        stage.style.setProperty('--x',left+'px');
        stage.style.setProperty('--y',top+'px');
        stage.style.setProperty('--sharp',side*.71+'px');
      }
    }
    if(more)request();
    else previous=0;
  }
  function request(){
    if(visible&&!frame)frame=requestAnimationFrame(paint);
  }
  function center(id){
    introStart=null;focus=id;
    for(const c of controls)byId('tile'+c.id).hidden=!!id&&c.id!==owner(id);
    stage.classList.toggle('focused',!!id);
    layout();request();
  }
  function resize(){
    w=stage.clientWidth;h=stage.clientHeight;
    if(!w||!h)return;
    model.resize(w,h);
    layout();
    if(visible)request();
    else {Object.assign(view,goal);paint(performance.now())}
  }
  resize();
  await model.ready?.();
  function reveal(connected){
    // Populate the first frame with any switches held during a reload.
    for(const s of states.slice(1))s.press=+s.held;
    paint(performance.now());
    requestAnimationFrame(()=>{
      visible=true;
      sweep=!connected&&!reduced.matches;
      introStart=reduced.matches?null:performance.now();
      byId('loading').hidden=true;
      document.body.setAttribute('aria-busy','false');
      host.classList.add('ready');
      new ResizeObserver(resize).observe(stage);
      new ResizeObserver(()=>{layout();request()}).observe(panel);
      request();
    });
  }
  function react(id,source,down=true){
    sweep=false;
    const state=states[owner(id)];
    if(id>13){
      if(!down)return;
      state.target+=(id%2?-1:1)*Math.PI/8;
    }else{
      if(source!=='pulse')state[source]=down;
      if(down)state.until=performance.now()+115;
    }
    request();
  }
  return {center,react,reveal,
    refresh(values){Object.assign(images,surfaces(values));model.refresh();request()}
  };
}
