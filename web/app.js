const $ = id => document.getElementById(id);
const paths = {
  moon:'M21 14a9.5 9.5 0 0 1-11-11 9.5 9.5 0 1 0 11 11Z',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0 M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1.5 1.5 M17.5 17.5 19 19 M5 19l1.5-1.5 M17.5 6.5 19 5',
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M9 9a3 3 0 1 1 4 3q-1 .5-1 2 M12 17v.1',
  info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M12 11v5 M12 7v.1',
  refresh:'M20 5v6h-6 M20 11a8 8 0 1 0-2 7',
  plug:'M14 4l6 6 M16 6l4-4 M8 10l6 6 M6 12l-2 2a4 4 0 0 0 6 6l2-2 M3 22l2-2 M10 12l2-2 M12 14l2-2 M13 5l-2 2 6 6 2-2',
  keys:'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2 M6 9h.1 M10 9h.1 M14 9h.1 M18 9h.1 M6 12h.1 M10 12h.1 M14 12h.1 M18 12h.1 M8 15h8',
  save:'M4 3h12l5 5v13H3V3Z M7 3v6h9V3 M7 21v-8h10v8',
  more:'M5 12h.5 M12 12h.5 M19 12h.5',
  pulse:'M2 12h5l3-9 4 18 3-9h5',
  trash:'M3 6h18 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7',
  close:'M6 6l12 12 M18 6L6 18', plus:'M5 12h14 M12 5v14'
};
function icon(name){
  return `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${name==='more'?3:1.9}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}
document.querySelectorAll('[data-icon]').forEach(el=>el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon)));

const root = document.documentElement;
function renderTheme(){
  const dark = root.dataset.theme === 'dark';
  $('theme').setAttribute('aria-pressed', String(dark));
  $('theme').title = dark ? 'Switch to light mode' : 'Switch to dark mode';
  $('theme').innerHTML = icon(dark ? 'sun' : 'moon');
}
$('theme').onclick = () => {
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  renderTheme();
  try { localStorage.setItem('keybridge.theme', root.dataset.theme); } catch {}
};
renderTheme();

let config, saved, connected, cleared=0, lastEvent=-1, timer;
const buttons=()=>config.profiles[config.active_profile].buttons;
async function api(path,body){
  const res=await fetch('/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});
  const data=await res.json();
  if(!res.ok) throw Error(data.error||'Request failed');
  return data;
}
function notify(text){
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
function render(){
  $('profile').replaceChildren(...Object.keys(config.profiles).map(n=>new Option(n,n)));
  $('profile').value=config.active_profile;
  $('grid').replaceChildren();
  $('knobs').replaceChildren();
  let count=0;
  function addTile(parent,i,label){
    const tile=row(parent,'','button');
    tile.dataset.id=i;
    tile.setAttribute('aria-label',controlName(i));
    tile.className='tile';
    tile.id='tile'+i;
    row(tile,label);
    const value=buttons()[i]?.trim();
    const key=row(tile,value||'','kbd');
    if(value){
      count++;
      key.title=value;
    }else{
      key.className='empty';
      key.innerHTML=icon('plus')+' Assign';
    }
    tile.onclick=()=>assign(i);
  }
  for(let i=1;i<=10;i++) addTile($('grid'),i,controlName(i));
  knobs.forEach((name,index)=>{
    const group=row($('knobs'),'','div');
    row(group,name+' encoder','h3');
    addTile(group,11+index,'Press');
    addTile(group,14+2*index,'↻ Clockwise');
    addTile(group,15+2*index,'↺ Counterclockwise');
  });
  $('count').textContent=count+' / 19 mapped';
  $('save').lastChild.textContent=dirty()?'Save profile *':'Save profile';
}
function dirty(){return config && JSON.stringify(config)!==saved}
window.onbeforeunload=e=>{if(dirty()){e.preventDefault();e.returnValue=true}};
async function save(){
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
  config.active_profile=$('profile').value;
  render();
  notify('Save to activate this profile');
};
function modal(title,html,submit,fn){
  $('title').textContent=title;
  $('content').innerHTML=html;
  $('warning').textContent='';
  $('actions').replaceChildren();
  if(submit) row($('actions'),submit,'button').className='primary';
  $('editor').onsubmit=e=>{
    e.preventDefault();
    if(fn && fn()!==false) $('modal').close();
  };
  if(!$('modal').open) $('modal').showModal();
}
$('close').onclick=()=>$('modal').close();
function assign(i){
  modal(controlName(i),'<label>Key or shortcut<input id="binding" maxlength="60" placeholder="e.g. space or ctrl+shift+a"></label><button type="button" id="record">Record shortcut</button>','Apply',()=>{
    buttons()[i]=$('binding').value.trim().toLowerCase();
    render();
  });
  const input=$('binding');
  input.value=buttons()[i]||'';
  input.select();
  const clear=document.createElement('button');
  clear.textContent='Unassign';
  clear.onclick=()=>input.value='';
  $('actions').prepend(clear);
  const record=$('record');
  record.onclick=()=>{
    record.textContent='Press keys…';
    record.focus();
    record.onkeydown=e=>{
      if(e.key==='Escape'||e.key==='Tab') return;
      e.preventDefault();
      if(['Control','Shift','Alt','Meta'].includes(e.key))return;
      const aliases={' ':'space',ArrowLeft:'left',ArrowRight:'right',ArrowUp:'up',ArrowDown:'down','+':'plus',',':'comma'};
      const key=aliases[e.key]||(/^Key[A-Z]$|^Digit\d$/.test(e.code)?e.code.slice(-1).toLowerCase():e.key.toLowerCase());
      input.value=[e.ctrlKey&&'ctrl',e.altKey&&'alt',e.shiftKey&&'shift',e.metaKey&&'windows',key].filter(Boolean).join('+');
      record.blur();
    };
    record.onblur=()=>{record.onkeydown=null;record.textContent='Record shortcut'};
  };
}
$('manage').onclick=()=>{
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
$('guide').onclick=()=>modal('Quick guide','<ol><li>Set your Arduino to <code>Serial.begin(9600)</code>. Close any serial monitor using the same port.</li><li>Select the port and connect. Match the baud rate to your sketch.</li><li>Choose a profile. Select a control to type a key or record a shortcut. Use the three dots to manage profiles.</li><li>Save to apply all changes and activate the selected profile.</li><li>Send <code>BTN:1:DOWN</code> and <code>BTN:1:UP</code> on separate lines. IDs 1–13 use DOWN and UP. Each encoder step sends one TAP, e.g. <code>BTN:14:TAP</code>. Keys go to the focused app. Disconnect to stop output.</li></ol>');
async function refresh(){
  try{
    const {ports}=await api('ports');
    const prev=$('port').value;
    $('port').replaceChildren(new Option(ports.length?'Select port':'No ports found',''),...ports.sort().map(p=>new Option(p,p)));
    if(ports.includes(prev)) $('port').value=prev;
  }catch(e){notify(e.message)}
}
$('refresh').onclick=async()=>{await refresh();notify('Port list refreshed')};
function statusView(data){
  if(connected!==data.port){
    connected=data.port;
    $('badge').textContent=connected?'Connected':'Disconnected';
    $('badge').classList.toggle('on',!!connected);
    $('connect').querySelector('span').textContent=connected?'Disconnect':'Connect';
    for(const id of ['port','baud','refresh']) $(id).disabled=!!connected;
    if(connected && !Array.from($('port').options).some(o=>o.value===connected)) $('port').add(new Option(connected,connected));
    if(connected) $('port').value=connected;
    if(!$('baud').querySelector('option[value="'+data.baud+'"]') && !Array.from($('baud').options).some(o=>o.value===String(data.baud))) $('baud').add(new Option(data.baud,data.baud));
    $('baud').value=data.baud;
    lastEvent=-1;
  }
  $('error').hidden=!data.error;
  $('error').textContent=data.error;
  document.querySelectorAll('.tile').forEach(el=>el.classList.toggle('on',data.held.includes(+el.dataset.id)));
  const latest=data.events[0]?.id||0;
  if(lastEvent===latest) return;
  for(const event of data.events){
    if(event.id<=lastEvent || lastEvent<0) break;
    if(event.action==='TAP'){
      const tile=$('tile'+event.button);
      if(tile) tile.animate([{borderColor:'#51edba',boxShadow:'0 0 0 2px #51edba'},{}],350);
    }
  }
  lastEvent=latest;
  $('events').replaceChildren();
  for(const event of data.events){
    if(event.id<=cleared) break;
    const line=row($('events'),'','div');
    line.className='event';
    for(const text of [event.time,controlName(event.button),event.action,event.key||'Unassigned']) row(line,text);
  }
  if(!$('events').children.length) row($('events'),connected?'Waiting for input…':'Connect a device to see button events here.','p');
}
$('clear').onclick=()=>{cleared=Math.max(0,lastEvent);lastEvent=-1;poll()};
let busy=false;
$('connect').onclick=async()=>{
  if(!connected&&!$('port').value) return notify('Select a serial port first');
  busy=$('connect').disabled=true;
  try{
    statusView(await api(connected?'disconnect':'connect',{port:$('port').value,baud:+$('baud').value}));
  }catch(e){notify(e.message)}
  finally{busy=$('connect').disabled=false}
};
async function poll(){
  if(busy)return;
  try{
    const data=await api('status');
    if(!busy) statusView(data);
  }catch{
    $('badge').textContent='Server offline';
    $('badge').classList.remove('on');
    connected=undefined;
  }
}
async function start(){
  config=await api('config');
  saved=JSON.stringify(config);
  render();
  await refresh();
  await poll();
  setInterval(poll,400);
}
start().catch(e=>notify(e.message));
