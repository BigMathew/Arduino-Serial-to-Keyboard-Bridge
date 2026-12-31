import {createViewer} from './faceplate.js';
import {owner,controls} from './finish.js';

const $ = id => document.getElementById(id);
const paths = {
  left:'M15 5l-7 7 7 7',right:'M9 5l7 7-7 7',
  cw:'M21 5v6h-6m6 0a9 9 0 1 0-3 8',ccw:'M3 5v6h6m-6 0a9 9 0 1 1 3 8',
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M9 9a3 3 0 1 1 4 3q-1 .5-1 2 M12 17v.1',
  refresh:'M20 5v6h-6 M20 11a8 8 0 1 0-2 7',
  keys:'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2 M6 9h.1 M10 9h.1 M14 9h.1 M18 9h.1 M6 12h.1 M10 12h.1 M14 12h.1 M18 12h.1 M8 15h8',
  more:'M5 12h.5 M12 12h.5 M19 12h.5',
  pulse:'M2 12h5l3-9 4 18 3-9h5',
  trash:'M3 6h18 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7',
  close:'M6 6l12 12 M18 6L6 18'
};
function icon(name){
  return `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${name==='more'?3:1.9}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}
document.querySelectorAll('[data-icon]').forEach(el=>el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon)));

let config, saved, connected, lastEvent=-1, timer;
const buttons=()=>config.profiles[config.active_profile].buttons;
async function api(path,body){
  const res=await fetch('/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});
  const data=await res.json();
  if(!res.ok) throw Error(data.error||'Request failed');
  return data;
}
function notify(text){
  if($('serial').open){$('serialError').textContent=text;return}
  $('toast').textContent=text;
  $('toast').hidden=false;
  clearTimeout(timer);
  timer=setTimeout(()=>$('toast').hidden=true,3500);
}
function row(parent,text,tag='span'){
  const el=document.createElement(tag);
  el.textContent=text;
  parent.append(el);
  return el;
}
const knobs=['Left','Middle','Right'];
function controlName(i){
  if(i<=10) return 'Button '+i;
  if(i<=13) return knobs[i-11]+' press';
  return knobs[Math.floor((i-14)/2)]+(i%2?' CCW':' CW');
}

let viewer,selected=0,testing=false;
// Keep edits while moving between controls. Only Apply commits this batch.
const drafts=new Map();
function stageBinding(){
  if(!selected)return;
  const value=$('binding').value.trim().toLowerCase();
  if(value===(buttons()[selected]||''))drafts.delete(selected);
  else drafts.set(selected,value);
}
const pointerInputs=new Map();
function showTestTurns(id){
  $('testTurns').hidden=!(testing&&id>=11&&id<=13);
  if($('testTurns').hidden)return;
  $('testLabel').textContent=knobs[id-11]+' encoder';
  const clockwise=14+(id-11)*2;
  function turn(direction){
    viewer.react(direction,'pulse');
    preview(direction,'TAP');
  }
  $('testLeft').onclick=()=>turn(clockwise+1);
  $('testRight').onclick=()=>turn(clockwise);
}
function makeTargets(){
  for(const {id:i} of controls){
    const tile=row($('targets'),'','button');
    tile.id='tile'+i;
    tile.className=i>10?'knob':'switch';
    tile.onpointerdown=e=>{
      if(e.button!==0||!viewer)return;
      tile.setPointerCapture(e.pointerId);
      pointerInputs.set(e.pointerId,i);
      viewer.react(i,'local');
      if(testing)preview(i,'DOWN');
    };
    tile.onlostpointercapture=e=>{
      if(!pointerInputs.delete(e.pointerId))return;
      viewer.react(i,'local',false);
      if(testing)preview(i,'UP');
    };
    tile.onclick=e=>{
      if(!viewer)return;
      if(testing)showTestTurns(i);
      if(e.detail===0){
        viewer.react(i,'local');
        viewer.react(i,'local',false);
        if(testing)preview(i,'PRESS');
      }
      if(!testing && i!==selected)inspect(i);
    };
  }
}
function render(){
  $('profile').replaceChildren(...Object.keys(config.profiles).map(n=>new Option(n,n)));
  $('profile').value=config.active_profile;
  $('profileName').textContent=config.active_profile;
  for(const {id:i} of controls){
    const value=buttons()[i]?.trim();
    const tile=$('tile'+i);
    tile.title=controlName(i)+' · '+(value||'Unassigned');
    tile.setAttribute('aria-label',tile.title);
  }
  $('save').hidden=!dirty();
  viewer?.refresh(buttons());
}
function dirty(){return config && JSON.stringify(config)!==saved}
window.onbeforeunload=e=>{if(dirty()){e.preventDefault();e.returnValue=true}};
async function save(){
  if(selected)$('inspector').requestSubmit();
  const snapshot=JSON.stringify(config);
  $('save').disabled=true;
  try{
    await api('config',config);
    saved=snapshot;
    render();
    notify('Profiles saved');
  }catch(e){notify(e.message)}
  finally{$('save').disabled=false}
}
$('save').onclick=save;
$('profile').onchange=()=>{
  closeInspector();
  config.active_profile=$('profile').value;
  render();
  notify('Save to activate this profile');
};
function modal(title,html,submit,fn){
  $('title').textContent=title;
  $('content').innerHTML=html;
  $('warning').textContent='';
  $('actions').replaceChildren();
  if(submit){
    const cancel=row($('actions'),'Cancel','button');
    cancel.type='button';
    cancel.onclick=()=>$('modal').close();
    row($('actions'),submit,'button').className=submit==='Delete'?'danger':'primary';
  }
  $('editor').onsubmit=e=>{
    e.preventDefault();
    if(fn && fn()!==false) $('modal').close();
  };
  if(!$('modal').open) $('modal').showModal();
}
$('close').onclick=()=>$('modal').close();

function editorMode(open){
  for(const name of ['header','footer'])document.querySelector(name).inert=open;
}
function inspect(i){
  stageBinding();
  selected=i;
  const id=owner(i);
  editorMode(true);
  $('control').textContent=id<=10?controlName(id):knobs[id-11]+' encoder';
  $('inspector').hidden=false;
  $('directions').hidden=id<=10;
  const inputs=[id,14+(id-11)*2,15+(id-11)*2];
  [...$('directions').children].forEach((btn,k)=>{
    btn.setAttribute('aria-pressed',String(i===inputs[k]));
    btn.onclick=()=>{viewer.react(inputs[k],'pulse');if(selected!==inputs[k])inspect(inputs[k])};
    const key=drafts.get(inputs[k])??buttons()[inputs[k]];
    btn.title=controlName(inputs[k])+' · '+(key||'Unassigned');
  });
  $('binding').value=drafts.get(i)??buttons()[i]??'';
  viewer.center(i);
  if(!matchMedia('(pointer:coarse)').matches)$('binding').select();
}
function closeInspector(){
  drafts.clear();
  const restore=selected&&$('inspector').contains(document.activeElement);
  const original=selected;
  $('inspector').hidden=true;
  selected=0;
  editorMode(false);
  viewer?.center(0);
  if(restore)$('tile'+owner(original)).focus({preventScroll:true});
}
$('inspector').onsubmit=e=>{
  e.preventDefault();
  stageBinding();
  for(const [id,key] of drafts)buttons()[id]=key;
  render();closeInspector();
};
$('unassign').onclick=()=>{$('binding').value='';$('inspector').requestSubmit()};
$('back').onclick=closeInspector;
$('prev').onclick=()=>inspect((owner(selected)+11)%13+1);
$('next').onclick=()=>inspect(owner(selected)%13+1);
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!document.querySelector('dialog[open]'))closeInspector();
});
function mode(test){
  if(test===testing)return;
  testing=test;
  showTestTurns(0);
  $('map').setAttribute('aria-pressed',String(!test));
  $('test').setAttribute('aria-pressed',String(test));
  closeInspector();
}
$('map').onclick=()=>mode(false);
$('test').onclick=()=>mode(true);
function setupRecorder(){
  const input=$('binding');
  const record=$('record');
  record.onclick=()=>{
    record.textContent='Press keys…';
    record.focus();
    record.onkeydown=e=>{
      if(e.key==='Tab')return;
      if(e.key==='Escape'){e.stopPropagation();input.focus();return}
      e.preventDefault();
      if(['Control','Shift','Alt','Meta'].includes(e.key))return;
      const aliases={' ':'space',ArrowLeft:'left',ArrowRight:'right',ArrowUp:'up',ArrowDown:'down','+':'plus',',':'comma'};
      const key=aliases[e.key]||(/^Key[A-Z]$|^Digit\d$/.test(e.code)?e.code.slice(-1).toLowerCase():e.key.toLowerCase());
      input.value=[e.ctrlKey&&'ctrl',e.altKey&&'alt',e.shiftKey&&'shift',e.metaKey&&'windows',key].filter(Boolean).join('+');
      input.focus();
    };
    record.onblur=()=>{record.onkeydown=null;record.innerHTML=icon('keys')+'Record shortcut'};
  };
}
$('manage').onclick=()=>{
  closeInspector();
  modal('Manage profiles','<button type="button" id="new">New profile</button><button type="button" id="rename">Rename profile</button><button type="button" class="danger" id="delete">Delete profile</button>');
  const old=config.active_profile, profiles=config.profiles;
  for(const action of ['new','rename']){
    $(action).onclick=()=>{
      modal(action==='new'?'New profile':'Rename profile','<label>Profile name<input id="name" maxlength="60" required></label>',action==='new'?'Create':'Rename',()=>{
        const name=$('name').value.trim();
        if(!name||name in profiles){
          $('warning').textContent='Enter a unique profile name.';
          return false;
        }
        profiles[name]=action==='new'?{buttons:{}}:profiles[old];
        if(action==='rename') delete profiles[old];
        config.active_profile=name;
        render();
      });
      $('name').value=action==='new'?'':old;
      $('name').select();
    };
  }
  $('delete').disabled=Object.keys(profiles).length===1;
  $('delete').onclick=()=>modal('Delete '+old+'?','This removes all mappings in this profile when you save.','Delete',()=>{
    delete profiles[old];
    config.active_profile=Object.keys(profiles)[0];
    render();
  });
};

$('guide').onclick=()=>modal('Quick guide',`<ol>
  <li>Use <b>Connect</b> to choose the serial port and baud rate. The default is 9600. Close any other serial monitor first.</li>
  <li>In <b>Map</b>, select a button or knob. Choose Press, Right or Left for a knob. Type a key or record a shortcut, then apply it.</li>
  <li>Use <b>Save changes</b> to activate your changes. The three dots open profile management.</li>
  <li>Use the arrows beside the control name to move between controls. Press Escape or close the editor to return to the full panel.</li>
  <li><b>Test</b> previews on-screen controls in Activity. Connected hardware still sends keys to the focused app. Disconnect to stop output.</li>
</ol>`);
$('device').onclick=async()=>{
  $('serialError').textContent='';
  $('serial').showModal();
  if(!connected)await refresh();
};
$('dismiss').onclick=()=>$('serial').close();
async function refresh(){
  try{
    const {ports}=await api('ports');
    const prev=$('port').value;
    $('port').replaceChildren(new Option(ports.length?'Select port':'No ports found',''),...ports.sort().map(p=>new Option(p,p)));
    if(ports.includes(prev)) $('port').value=prev;
  }catch(e){notify(e.message)}
}
$('refresh').onclick=async()=>{$('serialError').textContent='';await refresh()};
function statusView(data){
  if(connected!==data.port){
    connected=data.port;
    $('badge').textContent=connected?'Connected':'Disconnected';
    $('badge').classList.toggle('on',!!connected);
    $('device').querySelector('span').textContent=connected||'Connect';
    $('device').setAttribute('aria-label',connected?'Manage '+connected:'Connect device');
    $('connect').querySelector('span').textContent=connected?'Disconnect':'Connect';
    for(const id of ['port','baud','refresh']) $(id).disabled=!!connected;
    if(connected && !Array.from($('port').options).some(o=>o.value===connected)) $('port').add(new Option(connected,connected));
    if(connected) $('port').value=connected;
    if(!$('baud').querySelector('option[value="'+data.baud+'"]') && !Array.from($('baud').options).some(o=>o.value===String(data.baud))) $('baud').add(new Option(data.baud,data.baud));
    $('baud').value=data.baud;
  }
  $('error').hidden=!data.error;
  $('error').textContent=data.error;

  const latest=data.events[0]?.id||0;
  if(latest<lastEvent){lastEvent=-1;clearEvents()}
  if(lastEvent!==latest){
    for(const event of [...data.events].reverse()){
      if(event.id<=lastEvent)continue;
      logEvent(event);
      if(connected&&lastEvent>=0&&event.action!=='UP')viewer.react(event.button,'pulse');
    }
    lastEvent=latest;
  }
  updateHeld(data.held);
}
let held=[];
function updateHeld(ids){
  for(const id of held)if(!ids.includes(id))viewer.react(id,'held',false);
  for(const id of ids)if(!held.includes(id))viewer.react(id,'held');
  held=ids;
}
function preview(button,action){
  logEvent({time:new Date().toTimeString().slice(0,8),button,action,key:buttons()[button]},true);
}
function logEvent(event,local=false){
  const line=document.createElement('div');
  line.className='event';
  const values=[event.time,controlName(event.button),event.action,event.key||'Unassigned',local?'Preview':'Device'];
  for(const text of values)row(line,text);
  const events=$('events');
  events.querySelector('p')?.remove();
  events.prepend(line);
  if(events.childElementCount>50)events.lastChild.remove();
  $('latest').textContent=values.slice(1).join('   ·   ');
}
function clearEvents(){
  $('events').replaceChildren();
  $('latest').textContent='';
  row($('events'),'Press a control in Test mode or connect your device.','p');
}
$('clear').onclick=clearEvents;
$('activity').onclick=()=>$('log').showModal();
$('dismissLog').onclick=()=>$('log').close();

let busy=false,stream,pollTimer,revision=-1;
$('connect').onclick=async()=>{
  if(!connected&&!$('port').value)return notify('Select a serial port first');
  busy=$('connect').disabled=true;
  $('serialError').textContent='';
  try{
    const status=await api(connected?'disconnect':'connect',{port:$('port').value,baud:+$('baud').value});
    if(status.revision===undefined||status.revision>=revision)receive(status);
    $('serial').close();
  }catch(e){notify(e.message)}
  finally{busy=$('connect').disabled=false}
};
function receive(data){
  revision=data.revision??-1;
  statusView(data);
}
function offline(){
  $('badge').textContent='Server offline';
  $('badge').classList.remove('on');
  connected=undefined;
  updateHeld([]);
}
async function watch(){
  // Poll older running bridges until they restart with the streaming endpoint.
  clearTimeout(pollTimer);
  try{
    const data=await api('status');
    if(!busy)receive(data);
    if(data.revision!==undefined&&window.EventSource){
      stream=new EventSource('/api/live');
      stream.onmessage=e=>{
        const update=JSON.parse(e.data);
        if(update.revision>revision)receive(update);
      };
      stream.onerror=()=>{
        stream.close();
        offline();
        pollTimer=setTimeout(watch,600);
      };
      return;
    }
  }catch{offline()}
  pollTimer=setTimeout(watch,document.hidden?1000:connected?35:550);
}
async function start(){
  config=await api('config');
  saved=JSON.stringify(config);
  makeTargets();setupRecorder();clearEvents();
  render();
  const pageReady=document.readyState==='complete'?Promise.resolve():
    new Promise(resolve=>window.addEventListener('load',resolve,{once:true}));
  [viewer]=await Promise.all([createViewer(buttons()),refresh(),pageReady]);
  await watch();
  viewer.reveal(connected);
}
$('stage').addEventListener('click',e=>{
  if(selected&&!e.target.closest('button')&&!$('inspector').contains(e.target))closeInspector();
});
start().catch(e=>{ $('loading').textContent='Unable to load the faceplate.';notify(e.message) });
