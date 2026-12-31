// Front view in millimetres, aligned to the openings in the Onshape assembly.
const lights=['#ff5358','#45dd94','#4b91ff','#ffae43','#f2f6ff'];
export const switches=Array.from({length:10},(_,i)=>({
  id:i+1,x:(i%5-2)*25,y:29.26-Math.floor(i/5)*30,color:lights[i%5]
}));
export const knobs=[-30.375,-.375,29.625].map((x,i)=>({x,y:-22.87,id:11+i}));
export const controls=[...switches,...knobs];
export const owner=id=>id<=13?id:11+Math.floor((id-14)/2);

const paper='#1a1a1a',ink='#efefef',line='#ababab',hairline='#606060';
function surface(w,h,scale=32){
  const c=document.createElement('canvas');
  c.width=w*scale;c.height=h*scale;
  const g=c.getContext('2d');
  g.translate(c.width/2,c.height/2);
  g.scale(scale,scale);
  g.textAlign='center';g.textBaseline='middle';
  g.lineCap='round';
  return g;
}
function circle(g,r,color,width=0){
  g.beginPath();g.arc(0,0,r,0,Math.PI*2);
  if(width){g.strokeStyle=color;g.lineWidth=width;g.stroke()}
  else{g.fillStyle=color;g.fill()}
}
function frame(g,w,h,r,color,width){
  g.beginPath();g.roundRect(-w/2,-h/2,w,h,r);
  g.strokeStyle=color;g.lineWidth=width;g.stroke();
}
function text(g,value,y,size,width,color){
  if(!value)return;
  const str=value.length>12?value.slice(0,11)+'…':value;
  g.fillStyle=color;
  g.font='500 '+size+'px "Segoe UI",sans-serif';
  g.fillText(str.toUpperCase(),0,y,width);
}
function face(bindings){
  const g=surface(150,100,16);
  g.fillStyle=paper;g.fillRect(-75,-50,150,100);
  frame(g,149.5,99.5,2.4,hairline,.28);
  for(const x of [-70,70])for(const y of [-38.83,37.76]){
    g.save();g.translate(x,y);
    circle(g,2.05,hairline,.22);
    g.strokeStyle=hairline;g.lineWidth=.2;
    g.beginPath();g.moveTo(-.77,.77);g.lineTo(.77,-.77);g.stroke();
    g.restore();
  }
  for(const {x,y} of switches){
    g.save();g.translate(x,-y);
    frame(g,16.9,16.9,1.9,hairline,.21);
    g.restore();
  }
  for(const {x,y,id} of knobs){
    g.save();g.translate(x,-y);
    circle(g,7.85,hairline,.23);
    text(g,bindings[id],11.8,3.2,21,ink);
    g.restore();
  }
  return g.canvas;
}
function keycap(key,color,lit=false,boot=false){
  const g=surface(15,15);
  g.fillStyle=paper;g.fillRect(-7.5,-7.5,15,15);
  g.beginPath();g.roundRect(-7.28,-7.28,14.56,14.56,1.22);
  g.fillStyle='#212121';g.fill();
  if(lit){g.fillStyle=color+'20';g.fill()}
  frame(g,14.56,14.56,1.22,lit?color:line,lit ? .42 : .24);
  g.save();g.translate(0,-4.25);
  if(boot||lit){g.shadowBlur=lit?84:48;g.shadowColor=color}
  circle(g,lit?1.32:boot?1.12:.9,color);
  if(lit)circle(g,.85,'#ffffffaa');
  g.restore();
  text(g,key,1.2,key?.length>2?3.05:4.55,12,ink);
  return g.canvas;
}
function dial(pressed){
  const g=surface(13,13);
  circle(g,6.23,pressed?ink:'#222');
  circle(g,6.23,pressed?ink:line,.27);
  g.strokeStyle=pressed?paper:ink;g.lineWidth=.62;
  g.beginPath();g.moveTo(0,-5);g.lineTo(0,-2.35);g.stroke();
  return g.canvas;
}
export function surfaces(bindings){
  return {
    face:face(bindings),
    caps:switches.map(({id,color})=>[
      keycap(bindings[id],color),keycap(bindings[id],color,true),keycap(bindings[id],color,false,true)
    ]),
    dials:[dial(false),dial(true)]
  };
}
