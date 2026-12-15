import { BrowserClient } from './client.js';
import { parseHash, serializeHash } from './browse-state.js';
import { enhanceTagInputs } from './tag-input.js';
import { createEntityPicker } from './entity-picker.js';
let client;
const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths = {
  collapse:'M3 3h18v18H3z M9 3v18 M17 9l-3 3 3 3', expand:'M3 3h18v18H3z M9 3v18 M14 9l3 3-3 3',
  grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M16 3a4 4 0 0 1 0 8 M22 21v-2a4 4 0 0 0-3-3.87 M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  group:'M12 3 3 7l9 4 9-4-9-4z M3 12l9 4 9-4 M3 17l9 4 9-4',
  folder:'M3 7V5a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z',
  image:'M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z M3 16l5-5 5 5 3-3 5 5 M15 8h.01',
  server:'M4 3h16v7H4z M4 14h16v7H4z M7 6.5h.01 M7 17.5h.01 M11 6.5h6 M11 17.5h6',
  activity:'M3 12h4l3-8 4 16 3-8h4',
  file:'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M8 13h8 M8 17h5',
  database:'M21 5c0 2.2-4 4-9 4S3 7.2 3 5s4-4 9-4 9 1.8 9 4z M3 5v14c0 2.2 4 4 9 4s9-1.8 9-4V5 M3 12c0 2.2 4 4 9 4s9-1.8 9-4',
  mail:'M3 5h18v14H3z M3 5l9 7 9-7',
  key:'M15 7a4 4 0 1 1 0 8 4 4 0 0 1 0-8z M11 15l-8 7 M5 20l-2-2 M8 17l-2-2',
  link:'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2 M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
  plus:'M12 5v14 M5 12h14', refresh:'M20 7a9 9 0 1 0 1 9 M20 2v5h-5',
  arrow:'M5 12h14 M13 6l6 6-6 6', external:'M15 3h6v6 M10 14 21 3 M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5',
  logout:'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4 M16 17l5-5-5-5 M21 12H9',
  search:'M21 21l-6-6 M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0',
  close:'M6 6l12 12 M6 18 18 6', shield:'m12 2 9 4v6c0 6-9 10-9 10S3 18 3 12V6l9-4z M8 12l3 3 5-5',
  edit:'m16 3 5 5-12 12H4v-5L16 3z M13 6l5 5', trash:'M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7',
  download:'M12 3v12 M6 9l6 6 6-6 M5 16v5h14v-5', clock:'M12 8v5l3 2 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0', lock:'M6 10V7a6 6 0 0 1 12 0v3 M4 10h16v12H4z M12 14v4', settings:'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8z M12 2v3 M12 19v3 M2 12h3 M19 12h3 M5 5l2 2 M17 17l2 2 M5 19l2-2 M17 7l2-2',
  alert:'M12 3 2 21h20L12 3z M12 9v5 M12 18h.01', menu:'M4 7h16 M4 12h16 M4 17h16',
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name] || paths.grid}"/></svg>`;
const menus = [ ['overview','grid','总览'], ['users','users','用户管理'], ['groups','group','用户组与权限'], ['sources','server','媒体目录'], ['galleries','folder','图库管理'], ['resources','image','媒体素材'], ['tasks','activity','后台任务'], ['audit','file','审计日志'], ['backups','database','数据库备份'], ['mail','mail','邮件服务'], ['connections','link','媒体服务连接'], ['settings','settings','控制台设置'] ];
const state = { sidebarCollapsed:readSidebarPreference(), session:null, connections:[], saved:[], active:null, info:null, online:false, page:'overview', q:'', filters:{}, index:1, rows:[], sources:[], groups:[], ticket:0, galleryCache:new Map(), galleryRequests:new Map(), galleryCacheVersion:0 };
const labels = { active:'已激活',disabled:'已禁用',pending_activation:'待激活',pending_email_verification:'待验证邮箱', completed:'已完成',pending:'等待处理',running:'处理中',failed:'失败',partial:'部分完成',ready:'已就绪',scanning:'扫描中',processing:'生成中',archived:'已归档',missing:'文件丢失',RUNNING:'运行中',STOPPED:'已停止',EXITED:'已结束',FATAL:'启动失败',STARTING:'启动中',system_admin:'系统管理员',normal_user:'普通用户',propaganda_member:'宣传部成员',wechat_editor_teacher:'官微编辑老师' };
const mediaTypeLabels = { image:'图片', video:'视频', other:'其他' };
const resourceStatusLabels = { active:'正常', archived:'已归档' };
const filterLabels = { tag:'标签',type:'类型',status:'状态',gallery_id:'图库',derivative_status:'预览状态',source_id:'媒体目录',role:'角色',action:'操作',actor:'操作者' };
const fmt = n => Number(n || 0).toLocaleString('zh-CN');
const date = n => n ? new Date(typeof n === 'number' ? n*1000 : n).toLocaleString('zh-CN', {hour12:false}) : '—';
const bytes = n => { let value = Number(n || 0), i=0; while(value>=1024 && i<4){ value/=1024;i++; } return `${value.toFixed(i ? 1 : 0)} ${['B','KB','MB','GB','TB'][i]}`; };
const dateOnly = value => value ? String(value).slice(0,10) : '';
const durationText = seconds => { const total=Math.round(Number(seconds)); if(!Number.isFinite(total) || total<=0)return ''; const h=Math.floor(total/3600),m=Math.floor((total%3600)/60),s=total%60; return h?`${h}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`:`${m}:${String(s).padStart(2,'0')}`; };
const resolutionText = item => item?.width && item?.height ? `${item.width}×${item.height}` : '';
const badge = value => `<span class="badge ${['failed','disabled','FATAL','missing'].includes(value)?'bad':['pending','processing','running','scanning','partial','STARTING'].includes(value)?'warn':['STOPPED','EXITED','archived'].includes(value)?'neutral':''}">${esc(labels[value] || value)}</span>`;
const btn = (text, action, id='', type='', glyph='') => `<button class="button ${type}" data-action="${action}" data-id="${esc(id)}">${glyph?icon(glyph):''}${esc(text)}</button>`;
const active = () => state.connections.find(c => c.id === state.active);
function connectionList(){
  const byId=new Map();
  for(const c of state.saved || [])byId.set(c.id,c);
  for(const c of state.connections)byId.set(c.id,c);
  return Array.from(byId.values());
}
const remote = (path, method='GET', data) => client.remote(state.active, path, method, data);
// The newer library UI depends on exact tag filtering and name-based gallery
// lookups. Only the current daemon release advertises that capability.
function supportsLibraryUx(){
  return Array.isArray(state.info?.capabilities) && state.info.capabilities.includes('library_ux_v2');
}
function toast(message, error=false) { const node=$('#toast');node.textContent=message;node.className=`visible${error?' error':''}`;clearTimeout(toast.timer);toast.timer=setTimeout(()=>node.className='',5000); }
const api = (path, method='GET', data) => client.api(path, method, data);
function brand(){return '<img src="/logo.png" alt=""><div><strong>VisionSY<span class="brand-period">.</span></strong><small>校园影像管理</small></div>';}
const frameCorners=()=>'<svg class="frame-corners" viewBox="0 0 64 64" fill="none" aria-hidden="true" focusable="false"><path d="M3 20V3h17M44 3h17v17M61 44v17H44M20 61H3V44" stroke="currentColor" stroke-width="2"/><circle cx="32" cy="32" r="9" stroke="currentColor" stroke-width="1.6"/></svg>';
const apertureBladePath='M553.897 243.79A246 246 0 0 1 502.948 484.455L408 320L364 243.79Z';
const apertureHexPoints='408,320 364,243.79 276,243.79 232,320 276,396.21 364,396.21';
function posterAperture(){
  const blade=deg=>`<path class="blade __CLASS__" d="${apertureBladePath}"${deg?` transform="rotate(${deg} 320 320)"`:''}/>`;
  const blades=[['blade-white',0],['blade-sky',60],['blade-electric',120],['blade-white',180],['blade-sky',240],['blade-lime',300]].map(([tone,deg])=>blade(deg).replace('__CLASS__',tone)).join('');
  return `<svg class="poster-aperture" viewBox="0 0 640 640" fill="none" aria-hidden="true" focusable="false"><defs><linearGradient id="ap-white" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#d6e6ff"/></linearGradient><linearGradient id="ap-sky" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#dcebff"/><stop offset="1" stop-color="#8eb9ff"/></linearGradient><linearGradient id="ap-blue" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4a76ff"/><stop offset="1" stop-color="#1438ae"/></linearGradient><linearGradient id="ap-lime" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e7ff9d"/><stop offset="1" stop-color="#d5fc64"/></linearGradient></defs><path class="frame-line" d="M24 132V24h108M508 24h108v108M616 508v108H508M132 616H24V508"/><path class="guide-line" d="M0 320h92M548 320h92M320 0v92M320 548v92"/><path class="guide-line guide-ticks" d="M320 50v24M320 566v24M50 320h24M566 320h24"/><circle class="lens-ring lens-ring-outer" cx="320" cy="320" r="286"/><circle class="lens-ring lens-ring-inner" cx="320" cy="320" r="260"/><circle class="lens-glass" cx="320" cy="320" r="248"/><g class="aperture-blades">${blades}</g><g class="aperture-opening"><polygon class="opening-core" points="${apertureHexPoints}"/><polygon class="opening-outline" points="${apertureHexPoints}"/><path class="opening-mark" d="M320 306v28M306 320h28"/></g></svg>`;
}
function overviewLens(){
  const blade=deg=>`<path class="blade __CLASS__" d="${apertureBladePath}"${deg?` transform="rotate(${deg} 320 320)"`:''}/>`;
  const blades=[['blade-white',0],['blade-sky',60],['blade-electric',120],['blade-white',180],['blade-sky',240],['blade-lime',300]].map(([tone,deg])=>blade(deg).replace('__CLASS__',tone)).join('');
  return `<svg class="overview-lens" viewBox="0 0 640 640" fill="none" aria-hidden="true" focusable="false"><defs><linearGradient id="ov-white" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#d6e6ff"/></linearGradient><linearGradient id="ov-sky" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#dcebff"/><stop offset="1" stop-color="#8eb9ff"/></linearGradient><linearGradient id="ov-blue" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4a76ff"/><stop offset="1" stop-color="#1438ae"/></linearGradient><linearGradient id="ov-lime" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e7ff9d"/><stop offset="1" stop-color="#d5fc64"/></linearGradient></defs><path class="frame-line" d="M24 132V24h108M508 24h108v108M616 508v108H508M132 616H24V508"/><path class="guide-line" d="M0 320h92M548 320h92M320 0v92M320 548v92"/><path class="guide-line guide-ticks" d="M320 50v24M320 566v24M50 320h24M566 320h24"/><circle class="lens-ring lens-ring-outer" cx="320" cy="320" r="286"/><circle class="lens-ring lens-ring-inner" cx="320" cy="320" r="260"/><circle class="lens-glass" cx="320" cy="320" r="248"/><g class="aperture-blades">${blades}</g><g class="aperture-opening"><polygon class="opening-core" points="${apertureHexPoints}"/><polygon class="opening-outline" points="${apertureHexPoints}"/><path class="opening-mark" d="M320 306v28M306 320h28"/></g></svg>`;
}
function resetDialog(dialog){if(dialog._closeTimer){clearTimeout(dialog._closeTimer);dialog._closeTimer=0;}dialog._closing=false;dialog.classList.remove('is-closing');}
function openDialog(dialog){resetDialog(dialog);if(!dialog.open)dialog.showModal();}
function closeDialog(){
  const dialog=$('#dialog');if(!dialog?.open || dialog._closing)return;
  const finish=()=>{if(dialog._closeTimer){clearTimeout(dialog._closeTimer);dialog._closeTimer=0;}dialog._closing=false;dialog.classList.remove('is-closing');if(dialog.open)dialog.close();};
  if(matchMedia('(prefers-reduced-motion: reduce)').matches){finish();return;}
  dialog._closing=true;dialog.classList.add('is-closing');dialog._closeTimer=setTimeout(finish,150);
}
function saveSessionUi(){const d=$('#dialog');if(d?.open){resetDialog(d);d.close();}}
function mobileNavItems(layout){
  const sidebar=layout?.querySelector('.sidebar');if(!sidebar)return [];
  return Array.from(sidebar.querySelectorAll('a[href],button:not([disabled]),summary,[tabindex]:not([tabindex="-1"])')).filter(item=>item.getClientRects().length>0 && !item.hasAttribute('hidden'));
}
function setMobileNavInert(layout,open){
  const toggleInert=(node,state)=>{if(!node)return;node.inert=state;if(state)node.setAttribute('inert','');else node.removeAttribute('inert');};
  toggleInert(layout?.querySelector('.main-wrap'),open);
  toggleInert(document.querySelector('.skip'),open);
}
function setMobileNav(open,restoreFocus=false){
  const layout=$('.layout');const toggle=layout?.querySelector('.topbar [data-action="toggle-mobile-nav"]');
  if(!layout)return;
  const sidebar=layout.querySelector('.sidebar'),focusWasInside=Boolean(sidebar?.contains(document.activeElement));
  layout.classList.toggle('nav-open',open);
  setMobileNavInert(layout,open);
  if(toggle){const label=open?'关闭导航菜单':'打开导航菜单';toggle.setAttribute('aria-expanded',String(open));toggle.setAttribute('aria-label',label);toggle.title=label;}
  if(open){
    requestAnimationFrame(()=>{if(!layout.classList.contains('nav-open'))return;const target=layout.querySelector('.nav-link.active')||layout.querySelector('.nav-link');target?.focus({preventScroll:true});});
  }else if(restoreFocus){toggle?.focus({preventScroll:true});}
  else if(focusWasInside){(layout.querySelector('#main')||layout.querySelector('.main-wrap'))?.focus({preventScroll:true});}
}
function closeMobileNav(restoreFocus=false){if(!$('.layout')?.classList.contains('nav-open'))return;setMobileNav(false,restoreFocus);}
function savedBackends(){
  const saved=client.savedConnections().data;
  if(!saved.length)return '';
  return `<section class="saved-backends" aria-label="已记住的媒体服务"><div class="saved-head"><div><h2>已记住的媒体服务</h2><p class="saved-sub">选择入口即可直接连接</p></div><span>${saved.length} 个入口</span></div><div class="saved-list">${saved.map(c=>`<article class="saved-backend"><div class="saved-main"><strong>${esc(c.name)}</strong><small class="mono">${esc(c.baseUrl || c.url)}</small></div><div class="saved-actions">${btn('连接','use-saved',c.id,'small primary')}${btn('编辑','edit-saved',c.id,'small')}${btn('忘记','forget-saved-one',c.id,'small danger')}</div></article>`).join('')}</div><button type="button" class="connect-forget" data-action="forget-saved">忘记所有已记住的入口</button></section>`;
}
function showConnect(){
  state.saved=client.savedConnections().data;
  $('#app').innerHTML=`<div class="auth-layout connect-layout"><section class="auth-art connect-art" aria-label="VisionSY 校园影像管理"><div class="connect-poster" aria-hidden="true">${posterAperture()}</div><div class="connect-art-inner"><div class="brand brand-on-poster">${brand()}</div><div class="art-title"><h1>聚焦校园影像，<br>从这里开始。</h1><p>连接学校的媒体服务。用户、图库、素材与任务，都在同一处管理。</p></div><div class="art-foot"><span>浏览器直连媒体服务</span><span>管理操作不经第三方中转</span></div></div></section><section class="auth-form-wrap connect-panel"><div class="connect-stack"><div class="connect-paper"><form class="auth-form connect-form" id="connect-form" novalidate><div class="connect-heading"><h1>连接媒体服务</h1><p>填写服务地址和管理密钥，确认可用后进入控制台。</p></div><button type="button" class="connect-reset" id="reset-connect-form" hidden>取消编辑并新建连接</button><div class="auth-fields connect-fields"><label class="field field-name">连接名称（可选）<input name="name" maxlength="80" autocomplete="off" placeholder="例如：本机媒体服务"></label><label class="field field-url">服务地址<input name="url" type="url" inputmode="url" autocomplete="url" spellcheck="false" placeholder="http://127.0.0.1:8000"></label><small class="field-help">例如 http://192.168.1.10:8000。只填写以 http:// 或 https:// 开头的地址，不要带路径或账号密码。</small><label class="field field-token">管理密钥<input name="token" type="password" autocomplete="off" placeholder="填写媒体服务的管理密钥"></label><label class="check remember-check"><input type="checkbox" name="remember"> 在这台设备上记住这个连接</label><input type="hidden" name="id" value=""></div><p class="storage-warning"><strong>密钥提醒</strong> 勾选“记住”后，地址和管理密钥会以明文保存在这台设备上，关闭浏览器后仍会保留。共用设备请勿勾选；不勾选时只在当前标签页内有效。</p><div id="connect-status" class="connect-status" role="status" aria-live="polite"></div><div class="connect-actions"><button class="button" type="button" id="test-connection">测试连接</button><button class="button primary" type="submit">连接 ${icon('arrow')}</button></div><noscript><p>请启用 JavaScript 后连接媒体服务。</p></noscript></form></div>${savedBackends()}<p class="connect-footnote">连接信息只发送给你填写的媒体服务。控制台不设账号，也不保存额外的访问密码。</p></div></section></div>`;
  bindConnectForm();
}
function connectFormData(){
  const form=$('#connect-form'),data=Object.fromEntries(new FormData(form));
  data.remember=form.elements.remember.checked;
  if(!data.id)delete data.id;
  return data;
}
function setConnectStatus(message,error=false,ok=false){
  const node=$('#connect-status');if(!node)return;
  node.className=`connect-status${error?' error':ok?' ok':''}`;node.textContent=message;
}
function connectBusy(busy){
  for(const button of [$('#test-connection'),$('#connect-form [type=submit]')])if(button)button.disabled=busy;
}
function editSavedConnection(id){
  const form=$('#connect-form'),record=(state.saved || []).find(c=>c.id===id) || state.connections.find(c=>c.id===id);
  if(!form || !record){toast('未找到要编辑的连接。',true);return;}
  form.elements.id.value=id;form.elements.name.value=record.name || '';
  form.elements.url.value=record.baseUrl || record.url || '';form.elements.token.value='';
  form.elements.token.placeholder='留空保留已保存的密钥（地址未更改时）';
  form.elements.remember.checked=Boolean(record.remember);
  form.querySelector('h1').textContent='编辑服务连接';
  form.querySelector('[type=submit]').innerHTML=`保存并连接 ${icon('arrow')}`;
  const reset=$('#reset-connect-form');if(reset)reset.hidden=false;
  setConnectStatus('修改后仍会先确认服务可用，再进入控制台。');
  form.elements.url.focus();
}
function bindConnectForm(){
  const form=$('#connect-form');if(!form)return;
  const reset=$('#reset-connect-form');if(reset)reset.onclick=()=>showConnect();
  form.onsubmit=async event=>{
    event.preventDefault();connectBusy(true);setConnectStatus('正在验证媒体服务…');
    try{
      const result=await client.connect(connectFormData());
      setConnectStatus(`连接成功 · ${result.info.name} · v${result.info.version} · ${result.info.latency_ms} ms`,false,true);
      state.session=client.session();await start();
    }catch(error){setConnectStatus(error.message,true);}
    finally{connectBusy(false);}
  };
  $('#test-connection').onclick=async()=>{
    connectBusy(true);setConnectStatus('正在验证媒体服务…');
    try{const info=await client.test(connectFormData());setConnectStatus(`连接成功 · ${info.name} · v${info.version} · ${info.latency_ms} ms`,false,true);}
    catch(error){setConnectStatus(error.message,true);}
    finally{connectBusy(false);}
  };
}
function readSidebarPreference(){
  try{return localStorage.getItem('visionsy.sidebarCollapsed')==='1';}catch{return false;}
}
function fitSidebar(){
  const sidebar=$('.sidebar'),nav=sidebar?.querySelector('nav');
  if(!nav)return;
  sidebar.style.setProperty('--menu-scale','1');
  if(!matchMedia('(min-width:761px)').matches)return;
  let scale=1;
  // Fonts stop shrinking at 11px; tighter spacing absorbs the rest on short windows.
  for(let i=0;i<16 && nav.scrollHeight>nav.clientHeight+1;i++){
    scale=Math.max(.1,scale*(nav.clientHeight-2)/nav.scrollHeight*.98);
    sidebar.style.setProperty('--menu-scale',String(scale));
  }
}
function toggleSidebar(button){
  state.sidebarCollapsed=!state.sidebarCollapsed;
  try{localStorage.setItem('visionsy.sidebarCollapsed',state.sidebarCollapsed?'1':'0');}catch{}
  $('.layout').classList.toggle('sidebar-collapsed',state.sidebarCollapsed);
  button.setAttribute('aria-expanded',String(!state.sidebarCollapsed));
  const label=state.sidebarCollapsed?'展开左侧菜单':'收起左侧菜单';
  button.setAttribute('aria-label',label);button.title=label;
  button.innerHTML=icon(state.sidebarCollapsed?'expand':'collapse');
  fitSidebar();
}
function shell(){
  const current=menus.find(x=>x[0]===state.page) || menus[0];
  $('#app').innerHTML=`<div class="layout${state.sidebarCollapsed?' sidebar-collapsed':''}"><aside class="sidebar" id="dashboard-sidebar"><div class="sidebar-top"><a class="brand" href="#overview" aria-label="VisionSY 总览">${brand()}</a><button class="icon-btn mobile-nav-close" type="button" data-action="close-mobile-nav" aria-label="关闭导航菜单" title="关闭导航菜单">${icon('close')}</button></div><nav id="dashboard-navigation" aria-label="管理导航">${menus.map(([name,glyph,label],i)=>`${[0,3,6,10].includes(i)?`<div class="nav-label">${{0:'工作台',3:'媒体库',6:'运行与记录',10:'连接与设置'}[i]}</div>`:''}<a class="nav-link ${state.page===name?'active':''}" href="#${name}" aria-label="${label}" title="${label}" ${state.page===name?'aria-current="page"':''}>${icon(glyph)}<span>${label}</span></a>`).join('')}</nav><div class="sidebar-foot"><div class="foot-line"></div><div class="status-line"><span class="dot"></span>直连媒体服务</div><p>校园影像，井然有序。</p><small>VisionSY 管理台 &nbsp; v0.2.0</small></div></aside><button class="nav-backdrop" type="button" data-action="close-mobile-nav" aria-label="关闭导航菜单" tabindex="-1"></button><div class="main-wrap"><header class="topbar"><div class="topbar-leading"><button class="icon-btn sidebar-toggle" type="button" data-action="toggle-sidebar" aria-controls="dashboard-navigation" aria-expanded="${!state.sidebarCollapsed}" aria-label="${state.sidebarCollapsed?'展开左侧菜单':'收起左侧菜单'}" title="${state.sidebarCollapsed?'展开左侧菜单':'收起左侧菜单'}">${icon(state.sidebarCollapsed?'expand':'collapse')}</button><button class="icon-btn mobile-nav-toggle" type="button" data-action="toggle-mobile-nav" aria-controls="dashboard-navigation" aria-expanded="false" aria-label="打开导航菜单" title="打开导航菜单">${icon('menu')}</button><div class="breadcrumb">工作空间<span>/</span><strong>${current[2]}</strong></div></div><div class="top-actions"><select class="node-select" id="node-select" aria-label="切换媒体服务"><option value="">选择媒体服务</option>${connectionList().map(c=>`<option value="${c.id}" ${c.id===state.active?'selected':''}>${esc(c.name)}</option>`).join('')}</select><span class="profile"><span class="avatar">${esc((active()?.name || 'M').slice(0,1).toUpperCase())}</span><span>${esc(active()?.name || '媒体服务')}</span></span><button class="icon-btn" data-action="disconnect" title="断开连接" aria-label="断开连接">${icon('logout')}</button></div></header><main class="content" id="main" tabindex="-1"><div id="view"></div><footer class="page-footer"><span>© ${new Date().getFullYear()} VisionSY · 媒体管理控制台</span><span>${icon('shield')} 浏览器直连媒体服务 · 管理操作不经过第三方服务器</span></footer></main></div></div>`;
  fitSidebar();
  $('#node-select').onchange=async event=>{
    const id=event.target.value;if(!id)return;
    event.target.disabled=true;
    try{await client.activate(id);await loadConnections();state.info=null;state.online=false;await route(true);}
    catch(error){toast(error.message,true);event.target.value=state.active || '';}
    finally{event.target.disabled=false;}
  };
}
function pageHead(title, description, buttons=''){return `<div class="page-head"><div class="page-head-copy"><h1>${title}</h1><p>${description}</p></div><div class="head-buttons">${buttons}</div></div>`;}
function empty(title, description, action=''){return `<div class="panel empty"><div class="empty-icon" aria-hidden="true">${frameCorners()}</div><h2>${esc(title)}</h2><p>${esc(description)}</p>${action}</div>`;}
function libraryUpgradePanel(){
  const pages={galleries:['图库管理','管理自动发现和手动创建的图库，查看扫描结果与素材数量。'],resources:['媒体素材','浏览与管理素材索引；缩略图直接从媒体服务加载。']};
  const [title,description]=pages[state.page] || ['工作空间总览',''];
  return pageHead(title,description)+empty('请先升级媒体服务','当前媒体服务版本较旧，升级后可使用标签检索、按名称选择图库和封面。',`<div class="head-buttons"><a class="button" href="#connections">管理连接</a>${btn('打开媒体网站','open-site','','primary','external')}${btn('重新检查服务版本','refresh','','','refresh')}</div>`);
}
function table(headers, rows){return `<div class="table-wrap"><table><thead><tr>${headers.map(h=>`<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.length?rows.map(r=>`<tr>${r.map(c=>`<td>${c}</td>`).join('')}</tr>`).join(''):`<tr class="empty-row"><td colspan="${headers.length}"><div class="empty">暂无符合条件的记录</div></td></tr>`}</tbody></table></div>`;}
function pager(data){return data.last_page?`<div class="pager"><span>共 ${fmt(data.total)} 条 · 第 ${data.current_page} / ${data.last_page} 页</span><button class="button small" data-action="page-prev" ${data.current_page<=1?'disabled':''}>上一页</button><button class="button small" data-action="page-next" ${data.current_page>=data.last_page?'disabled':''}>下一页</button></div>`:'';}
// Repair an out-of-range ?page= only after the daemon's paginator response has
// been accepted for this render (stale-ticket check first). replaceState keeps
// every filter key and the existing history entries; the route() ticket bump
// makes this stale render discard its own rows and HTML.
function reconcilePage(data,current){
  if(!current())return false;
  const last=Math.max(1,Number(data?.last_page)||1);
  if(state.index<=last)return false;
  const filters={...state.filters};
  if(state.q)filters.q=state.q;
  filters.page=last;
  history.replaceState(null,'',serializeHash(state.page,filters));
  route();
  return true;
}
function labeledFilter(label, control, wide=false){return `<label class="filter-field${wide?' filter-wide':''}"><span>${esc(label)}</span>${control}</label>`;}
let entityPickerCounter = 0;
function nextEntityPickerId(){entityPickerCounter++;return `entity-picker-${entityPickerCounter}`;}
// Static markup for the shared picker. The hidden named field carries the
// submitted ID; the visible combobox is intentionally unnamed so typed text is
// never sent as a filter value.
function entityPickerMarkup({id,name,value='',entity='gallery',galleryId='',placeholder='',clearLabel='清除选择',listLabel='搜索结果',emptyLabel='',describedBy=''}){
  const listId=`${id}-listbox`, hiddenValue=value===null||value===undefined?'':String(value);
  return `<div class="entity-picker" data-entity-picker data-entity="${esc(entity)}" data-gallery-id="${esc(galleryId)}" data-empty-label="${esc(emptyLabel)}"><div class="entity-picker-control"><input type="hidden" name="${esc(name)}" value="${esc(hiddenValue)}"><input class="entity-picker-input" id="${esc(id)}" type="text" role="combobox" aria-autocomplete="list" aria-haspopup="listbox" aria-expanded="false" aria-controls="${esc(listId)}"${describedBy?` aria-describedby="${esc(describedBy)}"`:''} autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${esc(placeholder)}"><button class="entity-picker-clear" type="button" data-picker-clear aria-label="${esc(clearLabel)}" title="${esc(clearLabel)}" ${hiddenValue?'':'disabled'}>×</button></div><div class="entity-picker-popup" data-picker-popup hidden><ul class="entity-picker-list" id="${esc(listId)}" role="listbox" aria-label="${esc(listLabel)}"></ul><div class="entity-picker-status" data-picker-status role="status" aria-live="polite"></div><div class="entity-picker-error" data-picker-error role="alert" hidden></div><button class="entity-picker-retry" data-picker-retry type="button" hidden>重试</button><button class="entity-picker-more" data-picker-more type="button" hidden>加载更多</button></div><div class="entity-picker-notice" data-picker-notice role="status" aria-live="polite" hidden></div></div>`;
}
function entityFilterField(label, config){
  const id=nextEntityPickerId();
  return `<div class="filter-field entity-filter-field filter-wide"><label for="${esc(id)}">${esc(label)}</label>${entityPickerMarkup({id,name:config.name,value:config.value,entity:config.entity||'gallery',galleryId:config.galleryId||'',placeholder:config.placeholder||'',clearLabel:config.clearLabel||`清除${label}`,listLabel:config.listLabel||`${label}搜索结果`,emptyLabel:config.emptyLabel||''})}</div>`;
}
function galleryCacheKey(daemon,id){return `${daemon}:${String(id)}`;}
function cacheGalleryEntity(daemon,gallery){
  if(!gallery || gallery.id===undefined || gallery.id===null)return;
  state.galleryCache.set(galleryCacheKey(daemon,gallery.id),gallery);
}
// A save/delete is authoritative. Bump the cache generation so searches or
// lookups that started earlier cannot repopulate an old name, and drop the
// matching in-flight lookup. Its callbacks verify promise identity before
// writing or deleting anything.
function invalidateGalleryEntity(daemon,id){
  if(id===undefined || id===null || String(id)==='')return;
  state.galleryCacheVersion++;
  const key=galleryCacheKey(daemon,id);
  state.galleryCache.delete(key);
  state.galleryRequests.delete(key);
}
function rememberSavedGallery(daemon,gallery,id){
  const savedId=gallery?.id ?? id;
  if(gallery && savedId!==undefined && savedId!==null && String(savedId).trim()!=='' && (gallery.name || gallery.relative_path)){
    state.galleryCacheVersion++;
    const key=galleryCacheKey(daemon,savedId);
    // The fresh row wins over any lookup that was already in flight.
    state.galleryRequests.delete(key);
    state.galleryCache.set(key,gallery);
    return;
  }
  invalidateGalleryEntity(daemon,savedId);
}
function clearGalleryCacheForActive(){
  const prefix=`${state.active}:`;
  state.galleryCacheVersion++;
  for(const key of Array.from(state.galleryCache.keys()))if(key.startsWith(prefix))state.galleryCache.delete(key);
  for(const key of Array.from(state.galleryRequests.keys()))if(key.startsWith(prefix))state.galleryRequests.delete(key);
}
// De-duplicate initial-name lookups between the active-filter chip and the
// picker itself. Only the documented galleries/{id} endpoint is used.
function loadGalleryEntity(daemon,id){
  if(id===undefined || id===null || String(id)==='')return Promise.resolve(null);
  const key=galleryCacheKey(daemon,id);
  if(state.galleryCache.has(key))return Promise.resolve(state.galleryCache.get(key));
  if(state.galleryRequests.has(key))return state.galleryRequests.get(key);
  const request=client.remote(daemon,`galleries/${encodeURIComponent(id)}`,'GET').then(result=>{
    const gallery=result?.data || null;
    // A save/delete may have replaced this request while it was in flight, so
    // only the promise still registered for this key may populate the cache.
    if(state.galleryRequests.get(key)===request && gallery)cacheGalleryEntity(daemon,gallery);
    return gallery;
  }).catch(()=>null).finally(()=>{
    // Never let an old request delete the entry for a newer request.
    if(state.galleryRequests.get(key)===request)state.galleryRequests.delete(key);
  });
  state.galleryRequests.set(key,request);return request;
}
function galleryFilterLabel(value){
  const gallery=state.galleryCache.get(galleryCacheKey(state.active,value));
  return gallery?.name || gallery?.relative_path || '名称不可用';
}
// Gallery covers are a daemon-rendered collage. Newer daemons send cover_mode
// plus up to four cover_items with already-signed thumbnail URLs; older
// releases may only expose the manual selection, which still renders when it
// carries a thumbnail. Nothing here builds a URL from remote data directly:
// relative thumbnails are resolved against the active daemon origin only.
const galleryCoverModeLabels = {
  manual: {text:'手选', hint:'来源：手选素材', tone:'manual'},
  auto: {text:'自动', hint:'来源：系统自动生成', tone:'auto'},
  fallback: {text:'自动代用', hint:'来源：手选素材不可用，当前显示自动代用封面', tone:'fallback'},
  empty: {text:'暂无封面', hint:'来源：暂无可用封面', tone:'empty'},
};
const galleryCoverModeValues = new Set(['manual','auto','fallback','empty']);
function galleryCoverMode(gallery){
  const value=String(gallery?.cover_mode ?? '');
  return galleryCoverModeValues.has(value)?value:'';
}
function galleryCoverItemTitle(item){
  return item?.title || item?.original_name || item?.relative_path || '封面素材';
}
function galleryCoverItems(gallery){
  const source=Array.isArray(gallery?.cover_items)?gallery.cover_items:[];
  const items=source.map(item=>({
    id:item?.id,
    title:galleryCoverItemTitle(item),
    thumbnail_url:item?.thumbnail_url || item?.temporary_signed_thumbnail_url || '',
  })).filter(item=>item.id!==undefined && item.id!==null && String(item.id)!=='');
  if(items.length)return items.slice(0,4);
  const legacy=gallery?.cover && typeof gallery.cover==='object'?gallery.cover:{};
  const thumbnail=legacy.thumbnail_url || legacy.temporary_signed_thumbnail_url || gallery?.cover_thumbnail_url || '';
  if(!thumbnail)return [];
  return [{id:gallery?.cover_media_resource_id ?? legacy.id,title:galleryCoverItemTitle(legacy),thumbnail_url:thumbnail}].slice(0,4);
}
function galleryCoverImageUrl(value){
  if(!value)return '';
  try{
    const base=active()?.baseUrl;
    const url=base?new URL(String(value),base):new URL(String(value));
    return ['http:','https:'].includes(url.protocol)?url.href:'';
  }catch{return '';}
}
function galleryCoverSource(mode,hasItems){
  if(mode==='manual' || mode==='auto' || mode==='fallback')return galleryCoverModeLabels[mode];
  if(mode==='empty' && !hasItems)return galleryCoverModeLabels.empty;
  return hasItems?{text:'已设置',hint:'来源：当前图库封面',tone:'unknown'}:galleryCoverModeLabels.empty;
}
function galleryCoverMarkup(gallery,options={}){
  const large=Boolean(options.large),items=galleryCoverItems(gallery),mode=galleryCoverMode(gallery),source=galleryCoverSource(mode,items.length>0);
  const wrap=`gallery-cover-wrap${large?' gallery-cover-wrap-large':''}`;
  if(!items.length)return `<div class="${wrap}"><div class="gallery-cover" data-cover-count="0" role="img" aria-label="暂无封面"><span class="gallery-cover-placeholder">${icon('image')}<span>暂无封面</span></span></div></div>`;
  const tiles=items.map(item=>{
    const url=galleryCoverImageUrl(item.thumbnail_url),title=item.title || '封面素材';
    return `<span class="gallery-cover-tile" data-cover-tile title="${esc(title)}"><span class="gallery-cover-placeholder" aria-hidden="true">${icon('image')}</span>${url?`<img src="${esc(url)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-gallery-cover-image>`:''}</span>`;
  }).join('');
  const sourceMarkup=options.showSource===false?'':`<span class="gallery-cover-source" data-tone="${esc(source.tone)}" title="${esc(source.hint)}">${esc(source.text)}</span>`;
  return `<div class="${wrap}"><div class="gallery-cover" data-cover-count="${items.length}" role="img" aria-label="${esc(`图库封面：共 ${items.length} 张素材，${source.hint}`)}">${tiles}</div>${sourceMarkup}</div>`;
}
// Callbacks are captured against one daemon. Search always goes through the
// existing remote() client; no URL or fetch target is accepted from data.
function entityPickerOptions(container){
  const daemon=state.active, entity=container.dataset.entity||'gallery', isGallery=entity==='gallery', galleryId=container.dataset.galleryId||'', emptyLabel=container.dataset.emptyLabel||'';
  async function search(query,page){
    const params=new URLSearchParams();
    if(!isGallery){
      if(!galleryId)throw new Error('缺少图库信息，无法搜索素材。');
      params.set('gallery_id',String(galleryId));params.set('status','active');
    }
    if(query)params.set('q',query);
    params.set('page',String(page||1));
    // The picker guards its own DOM ordering, but this global map is shared.
    // Pin the write to the route and cache generation that started the search
    // so a late response cannot restore a name changed by a save/delete.
    const routeTicket=state.ticket,cacheVersion=state.galleryCacheVersion;
    const result=await client.remote(daemon,`${isGallery?'galleries':'resources'}?${params.toString()}`,'GET');
    if(isGallery && Array.isArray(result?.data) && daemon===state.active && routeTicket===state.ticket && cacheVersion===state.galleryCacheVersion)result.data.forEach(gallery=>cacheGalleryEntity(daemon,gallery));
    return result;
  }
  async function resolve(id){
    if(isGallery)return loadGalleryEntity(daemon,id);
    try{const result=await client.remote(daemon,`resources/${encodeURIComponent(id)}`,'GET');return result?.data || null;}catch{return null;}
  }
  function labelOf(item){
    if(isGallery)return item?.name || item?.relative_path || '未命名图库';
    return item?.title || item?.original_name || item?.relative_path || '未命名素材';
  }
  function metaOf(item){
    if(isGallery)return [item?.relative_path || '根图库',item?.storage_source?.name].filter(Boolean).join(' · ');
    return [mediaTypeLabels[item?.type] || item?.type || '素材',item?.relative_path].filter(Boolean).join(' · ');
  }
  function thumbnailOf(item){
    if(isGallery)return '';
    return item?.thumbnail_url || item?.temporary_signed_thumbnail_url || '';
  }
  function unavailableReasonOf(item){
    if(isGallery)return '';
    if(!item)return '素材不存在';
    if(item.status==='archived')return '素材已归档';
    if(item.index_status==='missing')return '文件已丢失';
    const hasThumb=item.has_thumb===true || item.has_thumb===1 || item.has_thumb==='1' || Boolean(item.thumbnail_url || item.temporary_signed_thumbnail_url);
    if(!hasThumb)return '暂无可用预览';
    if(galleryId && item.gallery && String(item.gallery.id)!==String(galleryId))return '不属于当前图库';
    return '';
  }
  return {kind:entity,emptyLabel,label:labelOf,meta:metaOf,thumbnail:thumbnailOf,unavailableReason:unavailableReasonOf,search,resolve,messages:isGallery?{}:{emptyCover:'此图库暂无可用于封面的素材。'},onChange:(id,item)=>{if(isGallery && item)cacheGalleryEntity(daemon,item);}};
}
function mountEntityPickers(root){
  if(!root)return;
  root.querySelectorAll('[data-entity-picker]').forEach(container=>createEntityPicker(container,entityPickerOptions(container)));
}
function tagList(tags){
  const list=(Array.isArray(tags)?tags:[]).filter(tag=>tag!==null && tag!==undefined).map(tag=>String(tag)).filter(tag=>tag.trim()!=='');
  if(!list.length)return '';
  const item=tag=>`<button type="button" class="tag-button" data-action="filter-tag" data-id="${esc(tag)}" title="${esc(tag)}" aria-label="按标签「${esc(tag)}」筛选">${esc(tag)}</button>`;
  const rest=list.slice(3);
  return `<div class="tag-list">${list.slice(0,3).map(item).join('')}${rest.length?`<details class="tag-more"><summary>更多${rest.length}个</summary><div class="tag-list tag-more-list">${rest.map(item).join('')}</div></details>`:''}</div>`;
}
function mediaTypeBadge(value){return `<span class="badge neutral media-type">${esc(mediaTypeLabels[value] || '其他')}</span>`;}
function filterValueLabel(key,value){
  if(key==='type')return mediaTypeLabels[value] || value;
  if(key==='status')return state.page==='resources'?(resourceStatusLabels[value] || value):(labels[value] || value);
  if(key==='derivative_status' || key==='role')return labels[value] || value;
  if(key==='source_id')return state.sources.find(source=>String(source.id)===String(value))?.name || `#${value}`;
  if(key==='gallery_id')return galleryFilterLabel(value);
  return String(value);
}
function activeFilterSummary(data){
  const entries=[];
  if(state.q)entries.push(['q','搜索',state.q]);
  for(const [key,value] of Object.entries(state.filters))if(String(value??'').trim()!=='')entries.push([key,filterLabels[key] || key,filterValueLabel(key,value)]);
  if(!entries.length)return '';
  const chips=entries.map(([key,name,value])=>`<button type="button" class="filter-chip" data-action="remove-filter" data-key="${esc(key)}" aria-label="移除${esc(name)}筛选：${esc(value)}">${esc(name)}：${esc(value)}<span aria-hidden="true">×</span></button>`).join('');
  return `<div class="active-filters" aria-label="当前筛选条件"><span class="active-filters-label">当前筛选</span>${chips}<button type="button" class="filter-clear" data-action="clear-filters">清除全部</button>${data?.total!==undefined?`<span class="active-filters-count">共 ${fmt(data.total)} 条</span>`:''}</div>`;
}
function hasFilters(){return Boolean(state.q.trim()) || Object.values(state.filters).some(value=>String(value??'').trim()!=='');}
function searchBar(placeholder, extra=''){return `<form class="toolbar search-toolbar" id="search-form"><div class="search-line"><label class="search">${icon('search')}<input name="q" aria-label="搜索" placeholder="${esc(placeholder)}" value="${esc(state.q)}"></label><button class="button small search-submit" type="submit">查询</button></div>${extra}</form>`;}
function bindSearch(){const form=$('#search-form');if(form)form.onsubmit=event=>{event.preventDefault();const unmatched=form.querySelector('[data-entity-picker] [role="combobox"][aria-invalid="true"]');if(unmatched){unmatched.reportValidity();return;}const data=Object.fromEntries(new FormData(form));state.q=String(data.q ?? '');delete data.q;const filters={};for(const [key,value] of Object.entries(data)){const text=String(value ?? '');if(text.trim()!=='')filters[key]=text;}state.filters=filters;state.index=1;navigate();};}
function navigate(page=state.page, filters={q:state.q,...state.filters,page:state.index}){
  const next=serializeHash(page,filters);
  if(location.hash===next)return route();
  location.hash=next;
}
function query(extra={}){
  const params={page:state.index};
  if(state.q)params.q=state.q;
  for(const [key,value] of Object.entries(state.filters)){
    if(value===null || value===undefined || String(value).trim()==='')continue;
    params[key]=value;
  }
  return new URLSearchParams({...params,...extra}).toString();
}
function overview(data){
  const connection=active();const stats=data.stats;const processes=data.runtime.processes.filter(p=>p.name!=='bootstrap');
  const running=processes.filter(p=>p.state==='RUNNING').length;
  const uptime=processes.find(p=>p.name==='web')?.started_at;
  const failedJobs=Number(stats.failed_jobs)||0,pendingJobs=Number(stats.pending_jobs)||0,failedPreviews=Number(stats.failed_derivatives)||0;
  const needsPreview=failedPreviews>0;
  const statItems=[
    ['users','用户',stats.users,`${fmt(stats.groups)} 个用户组`,'#users','用户管理'],
    ['folder','图库',stats.galleries,`${fmt(stats.sources)} 个媒体目录`,'#galleries','图库管理'],
    ['image','素材',stats.resources,`${fmt(failedPreviews)} 项预览待处理`,'#resources','媒体素材'],
    ['activity','任务',stats.pending_jobs,`${fmt(failedJobs)} 条历史失败记录`,'#tasks','后台任务'],
  ];
  const attention=[
    ['历史失败任务',failedJobs,'#tasks','历史记录，仅供查阅，不代表当前待办'],
    ['队列待办',pendingJobs,'#tasks','等待处理或正在执行'],
    ['失败预览素材',failedPreviews,'#resources?derivative_status=failed','需要重建预览的素材'],
  ];
  return `<section class="overview-band" aria-labelledby="overview-title"><div class="overview-band-copy"><div class="overview-status-line"><span class="overview-live"><span class="dot"></span>已连接</span><span class="overview-host mono">${esc(state.info?.name || connection.name)} · ${esc(connection.host)}:${esc(String(connection.port))}</span></div><h1 id="overview-title">工作空间总览</h1><p class="overview-summary">${esc(state.info?.name || connection.name)} · v${esc(state.info?.version || '—')} · ${running} / ${processes.length} 个服务运行中 · 浏览器直连</p><div class="overview-band-actions">${btn('打开媒体网站','open-site','','overview-ghost','external')}${btn('刷新状态','refresh','','overview-primary','refresh')}</div></div><div class="overview-band-art" aria-hidden="true">${overviewLens()}</div></section>`+
  `<section class="stats" aria-label="快捷入口">${statItems.map(([glyph,title,value,foot,href,target])=>`<a class="stat" href="${href}" aria-label="${esc(`${target}：${title} ${fmt(value)}，${foot}`)}"><span class="stat-top"><span>${title}</span><span class="stat-icon">${icon(glyph)}</span></span><span class="stat-value">${fmt(value)}</span><span class="stat-foot">${icon('arrow')}<strong>${foot}</strong><span>${target}</span></span></a>`).join('')}</section>`+
  `<section class="attention${needsPreview?' attention-alert':''}" aria-labelledby="attention-title"><div class="attention-head"><div class="attention-title"><h2 id="attention-title">${needsPreview?`${fmt(failedPreviews)} 项素材预览失败`:'队列与历史记录'}</h2><p>${needsPreview?`失败预览素材 ${fmt(failedPreviews)} 项需重建预览；`:`失败预览素材 ${fmt(failedPreviews)} 项；`}队列待办 ${fmt(pendingJobs)} 项；历史失败任务 ${fmt(failedJobs)} 条，仅作记录，不代表当前待办。</p></div><a class="button" href="#tasks">查看后台任务${icon('arrow')}</a></div><div class="attention-grid">${attention.map(([title,value,href,note])=>`<a class="attention-item" href="${href}" aria-label="${esc(`${title}：${fmt(value)}，${note}`)}"><span>${esc(title)}</span><strong>${fmt(value)}</strong><small>${esc(note)}</small></a>`).join('')}</div></section>`+
  `<div class="grid-two"><section class="panel daemon-card"><header class="panel-head"><h2>当前媒体服务</h2><span class="badge">已连接</span></header><div class="panel-body"><small>${esc(state.info?.name || connection.name)}</small><div class="daemon-address">${esc(connection.host)}<span class="muted">:${connection.port}</span></div><small>浏览器直连 · ${esc(connection.protocol.toUpperCase())} · 管理 API v1</small><dl class="daemon-meta"><div><dt>服务版本</dt><dd>v${esc(state.info?.version || '—')}</dd></div><div><dt>本次运行</dt><dd>${uptime?`${Math.max(1,Math.floor((Date.now()/1000-uptime)/60))} 分钟`:'—'}</dd></div><div><dt>存储可用空间</dt><dd>${bytes(data.runtime.storage_free_bytes)}</dd></div></dl></div></section><section class="panel"><header class="panel-head"><h2>运行服务</h2><small>${running} / ${processes.length} 正常运行</small></header><div class="panel-body services">${processes.length?processes.map(p=>`<div class="service"><div class="service-name">${icon({database:'database',web:'server',worker:'activity',scheduler:'clock'}[p.name])}<div><strong>${esc({database:'数据库',web:'媒体网站',worker:'队列处理',scheduler:'任务调度'}[p.name] || p.name)}</strong><small>${esc(p.name)} · PID ${p.pid}</small></div></div>${badge(p.state)}</div>`).join(''):'<p class="help">当前部署未提供进程状态；数据库连接正常。</p>'}</div></section></div><div class="grid-two"><section class="panel"><header class="panel-head"><h2>最近更新的图库</h2><a class="help" href="#galleries">查看全部 <span aria-hidden="true">→</span></a></header>${table(['图库','素材数量','扫描状态'],data.recent_galleries.map(g=>[`<div class="table-label"><div class="folder-icon">${icon('folder')}</div><div><strong>${esc(g.name)}</strong><small>${date(g.updated_at)}</small></div></div>`,fmt(g.media_count),badge(g.scan_status)]))}</section><section class="panel"><header class="panel-head"><h2>最近动态</h2><a class="help" href="#audit">审计日志 <span aria-hidden="true">→</span></a></header><div class="panel-body activity">${data.recent_logs.length?data.recent_logs.map(log=>`<div class="activity-item"><span class="activity-dot"></span><div><p>${esc(actionLabel(log.action))}</p><small>${esc(log.actor_email || '系统')} · ${date(log.created_at)}</small></div></div>`).join(''):'<p class="help">管理操作会记录在这里。</p>'}</div></section></div>`;
}
const actionLabel = action => ({'management.key_created':'创建了管理 API 密钥','admin.user_created':'创建了用户账号','admin.user_updated':'更新了用户信息','admin.user_deleted':'删除了用户账号','admin.user_password_reset':'重置了用户密码','user_group.saved':'保存了用户组权限','user_group.deleted':'删除了用户组','storage_source.saved':'保存了媒体目录','storage_source.scan':'发起了目录扫描','gallery.saved':'更新了图库','gallery.scan':'发起了图库扫描','gallery.scanned':'完成了图库扫描','management.key_revoked':'撤销了管理 API 密钥','database.backup_requested':'创建了数据库备份任务','database.backup_downloaded':'下载了数据库备份','database.backup_deleted':'删除了数据库备份','queue.restart_requested':'请求重启队列进程'}[action] || action);
async function pageContent(){
  const renderTicket=state.ticket,renderActive=state.active;
  const current=()=>renderTicket===state.ticket && renderActive===state.active;
  if(state.page==='connections')return connectionsPage();
  if(state.page==='settings')return settingsPage();
  if(!active())return pageHead('连接媒体服务','控制台已准备就绪。连接一个媒体服务后开始管理。')+empty('还没有连接媒体服务','输入服务地址和管理密钥即可开始。连接设置随时可以修改。',btn('返回连接页','disconnect','','primary','link'));
  if(!state.info){
    const info=await api(`/api/connections/${state.active}/test`,'POST',{});
    if(!current())return '';
    state.info=info;state.online=true;
  }
  // Only the library-facing pages require the new capability. Everything else
  // keeps working against older daemons without a global connection block.
  if((state.page==='galleries' || state.page==='resources') && !supportsLibraryUx())return libraryUpgradePanel();
  if(state.page==='mail'){
    const data=(await remote('mail')).data;
    if(!current())return '';
    return mailPage(data);
  }
  if(state.page==='overview')return overview(await remote('overview'));
  if(state.page==='users'){
    const data=await remote('users?'+query());
    if(!current())return '';
    if(reconcilePage(data,current))return '';
    state.rows=data.data;
    return pageHead('用户管理','管理媒体网站账号、角色、状态和所属用户组。',btn('创建用户','new','','primary','plus'))+`<section class="panel">${searchBar('搜索姓名或邮箱',`<select name="role" aria-label="角色筛选"><option value="">所有角色</option>${['system_admin','propaganda_member','wechat_editor_teacher','normal_user'].map(r=>`<option value="${r}" ${state.filters.role===r?'selected':''}>${labels[r]}</option>`).join('')}</select><select name="status" aria-label="状态筛选"><option value="">所有状态</option>${['active','disabled','pending_activation','pending_email_verification'].map(r=>`<option value="${r}" ${state.filters.status===r?'selected':''}>${labels[r]}</option>`).join('')}</select>`)}${activeFilterSummary(data)}${table(['用户','角色与用户组','状态','创建时间','操作'],data.data.map(u=>[`<div class="table-label"><span class="avatar">${esc(u.display_name?.slice(0,1))}</span><div><strong>${esc(u.display_name)}</strong><small>${esc(u.email)}</small></div></div>`,`${esc(labels[u.role])}<small>${esc(u.user_group?.name || '角色默认权限')}</small>`,badge(u.status),date(u.created_at),`<div class="row-actions">${btn('编辑','edit',u.id,'small')}${btn('重置密码','reset',u.id,'small')}${btn('删除','delete',u.id,'small danger')}</div>`]))}${pager(data)}</section>`;
  }
  if(state.page==='groups'){
    const data=await remote('groups');
    if(!current())return '';
    state.rows=data.data;state.groups=data.data;
    return pageHead('用户组与权限','按组分配媒体权限，设置下载限额和新注册用户默认组。',btn('创建用户组','new','','primary','plus'))+`<section class="panel">${table(['用户组','媒体权限','下载限额','成员','操作'],data.data.map(g=>[`<strong>${esc(g.name)}</strong>${g.is_registration_default?' <span class="badge">注册默认组</span>':''}<small>${esc(g.description || '—')}</small>`,Object.entries(data.flags).filter(([flag])=>g[flag]).map(([,label])=>`<span class="badge neutral">${esc(label[0])}</span>`).join(' ') || '无媒体权限',g.download_limit_per_day?`${fmt(g.download_limit_per_day)} 次 / 天`:'不限额',fmt(g.users_count),`<div class="row-actions">${btn('编辑','edit',g.id,'small')}${btn('删除','delete',g.id,'small danger')}</div>`]))}</section>`;
  }
  if(state.page==='sources'){
    const data=await remote('sources');
    if(!current())return '';
    state.rows=data.data;state.sources=data.data;
    return pageHead('媒体目录','登记媒体服务可以访问的目录，统一扫描已有文件和新上传素材。',btn('添加目录','new','','primary','plus'))+`<div class="info-card">${icon('server')}<div>目录路径属于媒体服务所在服务器。使用 NAS 时，先在该服务器挂载共享目录。<br>当前允许范围：<span class="mono">${esc(data.allowed_roots.join(' · '))}</span></div></div><section class="panel">${table(['媒体目录','可用状态','图库 / 素材','最近扫描','操作'],data.data.map(s=>[`<strong>${esc(s.name)}</strong><small class="mono">${esc(s.root_path)}</small>`,`${badge(s.is_enabled?'active':'disabled')} <span class="badge neutral">${s.is_read_only?'只读':'可写'}</span>`,`${fmt(s.galleries_count)} / ${fmt(s.media_resources_count)}`,`${badge(s.last_scan_status || 'pending')}<small>${date(s.last_scan_finished_at)}</small>`,`<div class="row-actions">${btn('检查','verify',s.id,'small')}${btn('扫描','scan',s.id,'small')}${btn('编辑','edit',s.id,'small')}${btn('移除','delete',s.id,'small danger')}</div>`]))}</section>`;
  }
  if(state.page==='galleries'){
    const [data,sources]=await Promise.all([remote('galleries?'+query()),remote('sources')]);
    if(!current())return '';
    if(reconcilePage(data,current))return '';
    state.rows=data.data;state.sources=sources.data;
    const galleryMoreOpen=matchMedia('(max-width:760px)').matches?'':' open';
    const rows=data.data.map(g=>[`<div class="gallery-cover-cell">${galleryCoverMarkup(g)}</div>`,`<div class="table-label"><div class="folder-icon">${icon('folder')}</div><div><strong>${esc(g.name)}</strong>${g.is_visible?'':' <span class="badge neutral">已隐藏</span>'}<small>${esc(g.relative_path || '根图库')}</small></div></div>${tagList(g.tags)}`,esc(g.storage_source?.name),fmt(g.media_resources_count),`${badge(g.scan_status)}<small>${date(g.last_scanned_at)}</small>`,`<div class="row-actions">${btn('管理封面','manage-cover',g.id,'small cover-action','image')}${btn('素材','browse',g.id,'small')}<details class="gallery-more"${galleryMoreOpen}><summary class="button small gallery-more-toggle" aria-label="更多操作" title="更多操作">更多</summary><div class="gallery-more-menu">${btn('扫描','scan',g.id,'small')}${btn('重建预览','retry',g.id,'small')}${btn('编辑','edit',g.id,'small')}${btn('删除','delete',g.id,'small danger')}</div></details></div>`]);
    const body=!data.data.length&&hasFilters()?empty('没有符合筛选的图库','尝试调整筛选条件，或清除全部筛选后重新浏览。',btn('清除全部筛选','clear-filters','','small')):table(['封面','图库','媒体目录','素材数量','扫描状态','操作'],rows);
    return pageHead('图库管理','管理自动发现和手动创建的图库，查看扫描结果、素材数量并直接管理封面。',btn('创建图库','new','','primary','plus'))+`<section class="panel gallery-panel">${searchBar('搜索图库名称、说明或标签',labeledFilter('标签',`<input name="tag" type="text" aria-label="标签（精确匹配）" placeholder="精确匹配标签" value="${esc(state.filters.tag || '')}">`,true)+labeledFilter('媒体目录',`<select name="source_id" aria-label="媒体目录筛选"><option value="">所有媒体目录</option>${sources.data.map(s=>`<option value="${s.id}" ${String(state.filters.source_id)===String(s.id)?'selected':''}>${esc(s.name)}</option>`).join('')}</select>`))}${activeFilterSummary(data)}${body}${pager(data)}</section>`;
  }
  if(state.page==='resources'){
    const galleryLookup=state.filters.gallery_id?loadGalleryEntity(state.active,state.filters.gallery_id):null;
    const data=await remote('resources?'+query());
    if(!current())return '';
    if(reconcilePage(data,current))return '';
    if(galleryLookup)await galleryLookup;
    if(!current())return '';
    state.rows=data.data;
    const cards=data.data.map(m=>{
      const tags=tagList(m.tags);
      const gallery=m.gallery?.name || m.gallery?.relative_path || '未归属图库';
      const effectiveDate=dateOnly(m.shot_date || m.taken_at);
      // 选片公开信息；不展示 EXIF / 系统路径等原始元数据。
      const publicMeta=[m.credit?`署名：${esc(m.credit)}`:'',m.venue?`地点：${esc(m.venue)}`:'',effectiveDate?`日期：${esc(effectiveDate)}`:''].filter(Boolean).join(' · ');
      const videoMeta=m.type==='video'?[durationText(m.duration_seconds),resolutionText(m)].filter(Boolean).join(' · '):'';
      return `<article class="media-card"><div class="media-image">${m.thumbnail_url?`<img src="${esc(safeUrl(m.thumbnail_url))}" alt="${esc(m.title || m.original_name)}" loading="lazy" referrerpolicy="no-referrer">`:icon('image')}</div><div class="media-body"><h3 title="${esc(m.title || m.original_name)}">${esc(m.title || m.original_name)}</h3><div class="media-meta">${mediaTypeBadge(m.type)}<span class="gallery-identity">${icon('folder')}图库：${esc(gallery)}</span></div>${publicMeta?`<div class="media-meta">${publicMeta}</div>`:''}<small>${bytes(m.size_bytes)}${videoMeta?` · ${videoMeta}`:''}</small>${tags?`<div class="media-tags">${tags}</div>`:''}<div class="media-statuses">${badge(m.derivative_status || 'pending')} ${m.status==='archived'?badge('archived'):''}</div><div class="row-actions">${btn('编辑','edit',m.id,'small')}${btn('重建预览','retry',m.id,'small')}${btn('删除','delete',m.id,'small danger')}</div></div></article>`;
    }).join('');
    const toolbar=searchBar('搜索标题、文件名、署名、地点、日期或标签',labeledFilter('标签',`<input name="tag" type="text" aria-label="精确标签" placeholder="精确匹配标签" value="${esc(state.filters.tag || '')}">`,true)+labeledFilter('类型',`<select name="type" aria-label="素材类型"><option value="">所有类型</option>${['image','video','other'].map(t=>`<option value="${t}" ${state.filters.type===t?'selected':''}>${mediaTypeLabels[t]}</option>`).join('')}</select>`)+labeledFilter('素材状态',`<select name="status" aria-label="素材状态"><option value="">所有状态</option>${['active','archived'].map(s=>`<option value="${s}" ${state.filters.status===s?'selected':''}>${resourceStatusLabels[s]}</option>`).join('')}</select>`)+entityFilterField('图库',{name:'gallery_id',value:state.filters.gallery_id || '',entity:'gallery',placeholder:'搜索图库名称',clearLabel:'清除图库筛选',listLabel:'图库筛选搜索结果'})+labeledFilter('预览',`<select name="derivative_status" aria-label="预览状态"><option value="">所有预览状态</option>${['ready','pending','failed','partial'].map(s=>`<option value="${s}" ${state.filters.derivative_status===s?'selected':''}>${labels[s]}</option>`).join('')}</select>`));
    const body=!data.data.length&&hasFilters()?empty('没有符合筛选的素材','尝试调整筛选条件，或清除全部筛选后重新浏览。',btn('清除全部筛选','clear-filters','','small')):`<section class="media-grid">${cards}</section>${!data.data.length?empty('暂无素材','选择其他筛选条件，或前往媒体目录发起扫描。'):''}`;
    return pageHead('媒体素材','浏览与管理素材索引；缩略图直接从媒体服务加载。',btn('打开媒体网站','open-site','','','external'))+`<section class="panel picker-panel">${toolbar}${activeFilterSummary(data)}</section><br>${body}${pager(data)}`;
  }
  if(state.page==='tasks'){
    const data=await remote('tasks');
    if(!current())return '';
    state.rows=data.failed;
    return pageHead('后台任务','查看扫描与处理队列，重试失败任务。此页面会自动刷新。',btn('重启队列进程','restart-worker','','','refresh')+btn('刷新','refresh','','primary','refresh'))+`<div class="stats">${[['等待 / 执行中',data.pending.length],['扫描中的图库',data.scanning.length],['失败任务',data.failed.length],['进行中的备份',data.backups.length]].map(([title,n])=>`<article class="stat"><div class="stat-top">${title}</div><div class="stat-value">${fmt(n)}</div><small>最多显示最近 50 条</small></article>`).join('')}</div><section class="panel"><header class="panel-head"><h2>任务队列</h2></header>${table(['任务 ID','队列','尝试次数','状态','创建时间'],data.pending.map(j=>[`<span class="mono">#${j.id}</span>`,esc(j.queue),j.attempts,badge(j.reserved_at?'running':'pending'),date(j.created_at)]))}</section><br><section class="panel"><header class="panel-head"><h2>失败任务</h2></header>${table(['任务标识','队列','失败时间','操作'],data.failed.map(j=>[`<span class="mono">${esc(j.uuid)}</span>`,esc(j.queue),date(j.failed_at),`<div class="row-actions">${btn('重试','retry-failed',j.uuid,'small')}${btn('删除记录','forget-failed',j.uuid,'small danger')}</div>`]))}</section>`;
  }
  if(state.page==='audit'){
    const data=await remote('audit?'+query());
    if(!current())return '';
    if(reconcilePage(data,current))return '';
    state.rows=data.data;
    return pageHead('审计日志','查看媒体服务上发生的管理操作与业务事件。')+`<section class="panel"><form class="toolbar" id="search-form"><input name="action" aria-label="操作筛选" placeholder="操作名称，例如 database.backup" value="${esc(state.filters.action || '')}"><input name="actor" aria-label="操作者筛选" placeholder="操作者邮箱" value="${esc(state.filters.actor || '')}"><button class="button small">查询</button></form>${activeFilterSummary(data)}${table(['时间','操作','操作者','目标','来源 IP'],data.data.map(l=>[date(l.created_at),`<strong>${esc(actionLabel(l.action))}</strong><small class="mono">${esc(l.action)}</small>`,esc(l.actor_email || '系统'),`${esc(l.target_type || '—')}<small>#${esc(l.target_id || '—')}</small>`,`<span class="mono">${esc(l.ip || '—')}</span>`]))}${pager(data)}</section>`;
  }
  if(state.page==='backups'){
    const data=await remote('backups?'+query());
    if(!current())return '';
    if(reconcilePage(data,current))return '';
    state.rows=data.data;
    return pageHead('数据库备份','在媒体服务上创建一致性备份，完成后下载到本地保存。',btn('创建数据库备份','backup','','primary','plus'))+`<div class="info-card">${icon('shield')}<div>备份格式为 MariaDB SQL 压缩文件，包含数据库中的用户、权限和媒体索引。<br>照片原件、预览文件及应用密钥不包含在内，请单独备份。备份文件包含敏感数据，请妥善保存。</div></div><section class="panel">${table(['创建时间','状态','文件大小','完成时间','操作'],data.data.map(b=>[`${date(b.created_at)}<small class="mono">${esc(b.id.slice(0,8))}</small>`,`${badge(b.status)}${b.error?`<small>${esc(b.error)}</small>`:''}`,bytes(b.size_bytes),date(b.finished_at),`<div class="row-actions">${b.status==='completed'?`${btn('下载','download-backup',b.id,'small','download')}`:''}${!['pending','running'].includes(b.status)?btn('删除','delete',b.id,'small danger'):''}</div>`]))}${pager(data)}</section>`;
  }

}
function mailPage(data){
  state.mailConfig=data;
  const fields=[{name:'host',label:'SMTP 服务器',required:true,full:true,placeholder:'smtp.example.com',max:253},
    {name:'port',label:'端口',required:true,placeholder:'587 或 465'},
    {name:'security',label:'加密方式',options:[['starttls','STARTTLS（常用端口 587）'],['smtps','SSL / TLS（常用端口 465）'],['none','无加密（本机邮件中继）']]},
    {name:'username',label:'SMTP 用户名',full:true,max:255,help:'通常是完整的发件邮箱地址。'},
    {name:'password',label:'SMTP 密码或授权码',type:'password',full:true,help:data.has_password?'已保存授权信息。留空保留，输入新值则替换。':'按邮箱服务商要求填写 SMTP 授权码或应用密码。'},
    {name:'from_address',label:'发件邮箱地址',type:'email',required:true,full:true,max:255},
    {name:'from_name',label:'发件人名称',required:true,full:true,max:100},
    {name:'enabled',label:'启用邮件发送',type:'check',full:true},
    {name:'clear_password',label:'清除已保存的 SMTP 授权信息',type:'check',full:true}];
  return pageHead('邮件服务','配置当前媒体服务的发信服务，用于注册验证码和密码重置。')+
    `<div class="info-card">${icon('mail')}<div>${data.enabled?'已保存发信设置，请通过测试邮件确认投递正常。':'当前尚未启用真实邮件发送，注册验证码不会送达邮箱。'}<br>授权信息加密保存在媒体服务，保存后不会回显，也不会写入操作审计。</div></div>`+
    `<div class="grid-two"><section class="panel"><header class="panel-head"><h2>发信设置</h2>${badge(data.enabled?'active':'disabled')}</header><form class="panel-body" id="mail-form"><div class="form-grid">${fields.map(f=>field(f,data[f.name] ?? '')).join('')}</div><div class="form-actions"><button class="button primary" type="submit">保存发信设置</button></div></form></section>`+
    `<section class="panel"><header class="panel-head"><h2>发送测试邮件</h2></header><form class="panel-body" id="mail-test-form"><p class="help">先保存左侧配置，再填写你可以接收邮件的地址。发送成功代表邮件服务器已接受，请同时检查收件箱和垃圾箱。</p><br><label class="field">收件邮箱<input name="recipient" type="email" required maxlength="255" placeholder="填写你的收件邮箱"></label><div class="form-actions"><button class="button primary" type="submit" ${data.enabled?'':'disabled'}>发送测试邮件</button></div><div id="mail-test-result" role="status"></div></form></section></div>`;
}
function bindMail(){
  $('#mail-form').onsubmit=async event=>{
    event.preventDefault();const form=event.target,button=form.querySelector('[type=submit]');button.disabled=true;
    const data=Object.fromEntries(new FormData(form));data.enabled=form.elements.enabled.checked;data.clear_password=form.elements.clear_password.checked;data.port=Number(data.port);
    if(!data.password)delete data.password;
    try{toast((await remote('mail','PUT',data)).message);await route();}catch(error){toast(error.message,true);}finally{button.disabled=false;}
  };
  $('#mail-test-form').onsubmit=async event=>{
    event.preventDefault();const button=event.target.querySelector('button');button.disabled=true;const result=$('#mail-test-result');result.className='inline-message';result.textContent='正在连接邮件服务器…';
    try{result.textContent=(await remote('mail/test','POST',Object.fromEntries(new FormData(event.target)))).message;}
    catch(error){result.className='inline-message error';result.textContent=error.message;}finally{button.disabled=false;}
  };
}
function safeUrl(value){try{const url=new URL(value);return ['http:','https:'].includes(url.protocol)?url.href:'#';}catch{return '#';}}
function connectionsPage(){
  const records=connectionList();
  return pageHead('媒体服务连接','浏览器直接连接媒体服务，可在多个已保存的服务之间切换。',btn('添加服务','connect','','primary','plus')+btn('忘记已保存','forget-saved','','','trash'))+`<div class="info-card">${icon('link')}<div>管理操作由浏览器直接发送到媒体服务，不经过其他服务器。<br>连接默认只在本次浏览时有效；选择“记住”后会以明文保存在这台设备上。共用设备请勿记住。</div></div><section class="connection-grid">${records.map(c=>`<article class="connection-card ${c.id===state.active?'selected':''}"><div class="connection-top">${icon('server')}${c.id===state.active?'<span class="badge">当前连接</span>':c.remember?'<span class="badge neutral">已记住</span>':'<span class="badge neutral">本次浏览</span>'}</div><h2>${esc(c.name)}</h2><div class="mono">${esc(c.baseUrl || c.url)}</div><p class="help">${esc(String(c.protocol || '').toUpperCase())} 连接</p><div class="row-actions">${c.id!==state.active?btn('切换连接','activate',c.id,'small primary'):btn('断开连接','disconnect','','small danger')}${btn('测试连接','test-connection',c.id,'small')}${btn('编辑','edit-connection',c.id,'small')}${btn('移除','delete-connection',c.id,'small danger')}</div></article>`).join('')}<button class="add-connection" data-action="connect">${icon('plus')}<strong>添加一个媒体服务</strong><span class="help">输入服务地址与管理密钥即可连接</span></button></section>`;
}
function settingsPage(){
  const saved=client.savedConnections().data,current=client.connections().data;
  return pageHead('控制台设置','查看连接如何保存。控制台本身不需要账号或密码。')+`<div class="info-card">${icon('shield')}<div>这里不需要另外注册账号，管理操作由浏览器直接发送到媒体服务。管理密钥只保存在浏览器里：默认刷新页面后仍可使用，关闭标签页后失效；勾选“记住”后关闭浏览器也会保留，但会以明文保存在本机。共用设备请勿记住。</div></div><section class="panel settings-panel"><header class="panel-head"><h2>连接保存方式</h2><span class="badge neutral">${saved.length?`已记住 ${saved.length} 个`:'仅本次浏览'}</span></header><div class="panel-body"><dl class="storage-summary"><div><dt>当前连接</dt><dd>${esc(active()?.name || '未连接')}</dd></div><div><dt>本次浏览</dt><dd>${current.length} 个服务</dd></div><div><dt>本机记住</dt><dd>${saved.length} 个服务</dd></div></dl><p class="help">“断开连接”只会清除当前标签页的连接，不会影响媒体服务本身。已记住的入口可以随时重新连接；忘记入口会同时删除本机保存的地址和密钥。</p><div class="form-actions">${active()?btn('断开当前连接','disconnect','','danger'):''}${btn('忘记已保存的连接','forget-saved','','')} <a class="button" href="#connections">管理连接</a></div></div></section>`;
}
function field(f, value){
  const required=f.required?'required':'';const full=f.full?' full':'';
  if(f.type==='tags'){
    const id=`tag-${f.name}`;
    const fallback=Array.isArray(value)?value.join(','):String(value ?? '');
    const tagValues=Array.isArray(value)?` data-tag-values="${esc(JSON.stringify(value))}"`:'';
    return `<div class="field tag-field${full}"><label for="${esc(id)}">${esc(f.label)}</label><input id="${esc(id)}" name="${f.name}" type="text" value="${esc(fallback)}" data-tag-input${tagValues} maxlength="1024" ${required} ${f.placeholder?`placeholder="${esc(f.placeholder)}"`:''}><small>用逗号或分号分隔，每个标签最多 80 字。</small></div>`;
  }
  if(f.type==='entity'){
    const id=nextEntityPickerId(), helpId=f.help?`${id}-help`:'';
    return `<div class="field entity-field${full}"><label for="${esc(id)}">${esc(f.label)}</label>${entityPickerMarkup({id,name:f.name,value,entity:f.entity||'cover',galleryId:f.galleryId ?? '',placeholder:f.placeholder||'输入名称搜索',clearLabel:`清除${f.label}`,listLabel:`${f.label}搜索结果`,emptyLabel:f.emptyLabel||'',describedBy:helpId})}${f.help?`<small id="${esc(helpId)}">${esc(f.help)}</small>`:''}</div>`;
  }
  if(f.type==='check')return `<label class="check${full}"><input type="checkbox" name="${f.name}" ${value?'checked':''}>${esc(f.label)}</label>`;
  let input;
  if(f.options)input=`<select name="${f.name}" ${required}>${f.options.map(([v,l])=>`<option value="${esc(v)}" ${String(value ?? '')===String(v)?'selected':''}>${esc(l)}</option>`).join('')}</select>`;
  else if(f.type==='textarea')input=`<textarea name="${f.name}" maxlength="${f.max || 2000}">${esc(value)}</textarea>`;
  else input=`<input name="${f.name}" type="${f.type || 'text'}" value="${f.type==='password'?'':esc(value)}" ${required} ${f.max?`maxlength="${f.max}"`:''} ${f.type==='number'?'min="0" max="100000"':''} ${f.placeholder?`placeholder="${esc(f.placeholder)}"`:''} ${f.type==='password'?'autocomplete="new-password"':''}>`;
  return `<label class="field${full}">${esc(f.label)}${input}${f.help?`<small>${esc(f.help)}</small>`:''}</label>`;
}
function modal(title, description, fields, values, submit, extra=''){
  const dialog=$('#dialog');resetDialog(dialog);dialog.innerHTML=`<header class="dialog-head"><h2 id="dialog-title">${esc(title)}</h2><button class="icon-btn" data-action="close" type="button" aria-label="关闭">${icon('close')}</button></header><form class="dialog-body" id="edit-form"><p class="dialog-subtitle">${esc(description)}</p><div class="form-grid">${fields.map(f=>field(f,values[f.name] ?? f.default ?? '')).join('')}</div><div id="form-message" role="status"></div><div class="form-actions">${extra}<button type="button" class="button" data-action="close">取消</button><button class="button primary" type="submit">保存</button></div></form>`;
  enhanceTagInputs(dialog);
  mountEntityPickers(dialog);
  openDialog(dialog);
  $('#edit-form').onsubmit=async event=>{
    event.preventDefault();const form=event.target;const unmatched=form.querySelector('[data-entity-picker] [role="combobox"][aria-invalid="true"]');if(unmatched){unmatched.reportValidity();return;}const button=form.querySelector('[type=submit]');button.disabled=true;
    const formData=new FormData(form);const data=Object.fromEntries(formData);for(const f of fields){if(f.type==='tags'){data[f.name]=formData.getAll(`${f.name}[]`);delete data[`${f.name}[]`];}if(f.type==='check')data[f.name]=form.elements[f.name].checked;if(f.type==='number')data[f.name]=Number(data[f.name]);if(f.type==='password' && !data[f.name])delete data[f.name];if(f.name.endsWith('_id') && !data[f.name])data[f.name]=null;}
    try{const close=await submit(data);if(close!==false)closeDialog();}catch(error){formMessage(error.message,true);}finally{button.disabled=false;}
  };
}
function formMessage(text,error=false){const node=$('#form-message');if(node){node.className=`inline-message${error?' error':''}`;node.textContent=text;}}
async function connectDialog(id){
  const record=connectionList().find(c=>c.id===id);
  const fields=[{name:'name',label:'连接名称（可选）',full:true,max:80,placeholder:'例如：校园媒体服务器'},{name:'url',label:'服务地址',required:true,type:'url',full:true,placeholder:'http://192.168.110.5:8000',help:'例如 http://192.168.110.5:8000。只填写以 http:// 或 https:// 开头的服务地址，不要带路径、问号内容或账号密码。'},{name:'token',label:record?'管理密钥（留空保留当前密钥）':'管理密钥',type:'password',full:true,required:!record,help:'地址没有改变时可以留空；地址一旦修改，必须重新填写密钥。保存后不会显示。'},{name:'remember',label:'在这台设备上记住（密钥以明文保存）',type:'check',full:true}];
  modal(record?'编辑媒体服务连接':'连接媒体服务','填写服务地址和管理密钥，可先测试，确认服务可用后再保存并进入。共用设备请勿勾选“记住”。',fields,record ? {...record,remember:Boolean(record.remember)} : {remember:false},async data=>{
    await api('/api/connections','POST',{...data,id:record?.id});await loadConnections();state.info=null;state.online=false;toast('连接配置已保存。');await route(true);
  },'<button type="button" class="button" id="probe">测试连接</button>');
  $('#probe').onclick=async event=>{const button=event.currentTarget;button.disabled=true;try{const data=Object.fromEntries(new FormData($('#edit-form')));const info=await api('/api/connections/test','POST',{...data,id:record?.id});formMessage(`连接成功 · ${info.name} · v${info.version} · ${info.latency_ms} ms`);}catch(error){formMessage(error.message,true);}finally{button.disabled=false;}};
}
async function editEntity(id){
  const kind=state.page;const row=state.rows.find(r=>String(r.id)===String(id));let fields=[],values=row || {};
  if(kind==='users'){
    const groups=await remote('groups');state.groups=groups.data;
    fields=[{name:'display_name',label:'显示名',required:true,max:50},{name:'real_name',label:'真实姓名',max:50},{name:'email',label:'邮箱',type:'email',required:true,full:true,max:255},{name:'role',label:'角色',options:['normal_user','propaganda_member','wechat_editor_teacher','system_admin'].map(r=>[r,labels[r]]),default:'normal_user'},{name:'status',label:'账号状态',options:['active','disabled','pending_activation','pending_email_verification'].map(r=>[r,labels[r]]),default:'active'},{name:'user_group_id',label:'所属用户组',options:[['','角色默认权限'],...groups.data.map(g=>[g.id,g.name])],full:true},{name:'password',label:row?'新密码（留空不修改）':'初始密码',type:'password',required:!row,full:true,help:'至少 8 个字符，最多 72 个 UTF-8 字节。'}];
  }
  if(kind==='groups')fields=[{name:'name',label:'用户组名称',required:true,full:true,max:60},{name:'description',label:'说明',full:true,max:255},{name:'download_limit_per_day',label:'每日下载限额',type:'number',default:0,help:'0 表示不限额。'},{name:'ip_restriction',label:'允许访问的 IP / CIDR',placeholder:'留空不限制',max:255},{name:'is_registration_default',label:'设为新注册用户默认组',type:'check',full:true},...Object.entries({can_browse:'浏览与检索',can_preview:'查看水印预览',can_download_watermarked:'下载水印图',can_download_original:'下载原图',can_upload:'上传素材',can_manage_media:'管理全部素材'}).map(([name,label])=>({name,label,type:'check'}))];
  if(kind==='sources'){values={...values,is_writable:row?!row.is_read_only:true};fields=[{name:'name',label:'媒体目录名称',required:true,full:true,max:120},{name:'root_path',label:'媒体服务所在服务器上的目录路径',required:true,full:true,placeholder:'/data/visionsy/managed',max:1024,help:'NAS 需先在媒体服务所在主机完成挂载。此处不使用本控制台主机的路径。'},{name:'is_enabled',label:'启用媒体目录',type:'check',default:true},{name:'is_writable',label:'允许上传与写入',type:'check',default:true},{name:'scan_recursive',label:'递归扫描子目录',type:'check',default:true}];}
  if(kind==='galleries'){
    if(!state.sources.length)state.sources=(await remote('sources')).data;
    fields=[...(!row?[{name:'storage_source_id',label:'媒体目录',required:true,full:true,options:state.sources.filter(s=>!s.is_read_only).map(s=>[s.id,s.name])},{name:'folder_name',label:'目录名称',required:true,full:true,max:255,help:'在媒体目录下创建新文件夹，不支持 preview、_visionsy 等保留名称。'}]:[]),{name:'name',label:'图库显示名称',required:true,full:true,max:255},{name:'description',label:'说明',type:'textarea',full:true},{name:'tags',label:'标签',type:'tags',full:true},{name:'event_started_at',label:'活动开始日期',type:'date'},{name:'event_ended_at',label:'活动结束日期',type:'date'},...(row?[{name:'cover_media_resource_id',label:'封面素材',type:'entity',entity:'cover',galleryId:row.id,emptyLabel:'不设置封面',full:true,placeholder:'搜索当前图库中的素材',help:'仅可选用当前图库中状态正常且已有预览的素材；留空表示不设置封面。'}]:[]),{name:'is_visible',label:'向普通用户展示图库',type:'check',default:true,full:true}];
    for(const name of ['event_started_at','event_ended_at'])if(values[name])values[name]=values[name].slice(0,10);
  }
  if(kind==='resources'){
    values={...values,shot_date:dateOnly(values.shot_date)};
    fields=[{name:'title',label:'标题',required:true,full:true,max:120},{name:'credit',label:'署名',max:60,placeholder:'实际拍摄者，例如：摄影社 李明',help:'上传账号不一定是摄影师，请填写实际拍摄者。'},{name:'venue',label:'活动地点',max:80,placeholder:'例如：东操场',help:'请填写活动或拍摄地点，勿填写私人住址。'},{name:'shot_date',label:'校正拍摄日期',type:'date',help:'留空则使用文件中的拍摄时间。'},{name:'description',label:'说明',type:'textarea',full:true},{name:'tags',label:'标签',type:'tags',full:true},{name:'status',label:'素材状态',options:[['active','正常'],['archived','已归档']]}];
  }
  const title={users:'用户',groups:'用户组',sources:'媒体目录',galleries:'图库',resources:'素材'}[kind];
  modal(`${row?'编辑':'创建'}${title}`,'修改将由当前连接的媒体服务校验并执行。',fields,values,async data=>{
    const daemon=state.active;
    const saved=await remote(kind+(row?`/${row.id}`:''),row?'PUT':'POST',data);
    if(kind==='galleries')rememberSavedGallery(daemon,saved?.data,row?.id);
    toast(`${title}已保存。`);await route();
  });
}
function coverFormMessage(text,error=false){const node=$('#cover-message');if(node){node.className=`inline-message${error?' error':''}`;node.textContent=text;}}
// The latest gallery record is read immediately before every cover write, and
// only the two fields the daemon documents for this action are sent. That keeps
// a long-open cover dialog from overwriting concurrently edited metadata.
async function saveGalleryCover(daemon,galleryId,coverId){
  const latest=(await client.remote(daemon,`galleries/${encodeURIComponent(galleryId)}`,'GET'))?.data;
  if(!latest)throw new Error('无法读取图库最新信息，请关闭后重试。');
  const name=latest.name;
  if(name===undefined || name===null || String(name).trim()==='')throw new Error('图库当前名称为空，无法保存封面。');
  return client.remote(daemon,`galleries/${encodeURIComponent(galleryId)}`,'PUT',{name,cover_media_resource_id:coverId===null?null:String(coverId)});
}
function galleryCoverDialog(gallery,context={}){
  const dialog=$('#dialog'),daemon=context.daemon || state.active,galleryId=gallery?.id;
  const name=gallery?.name || gallery?.relative_path || '未命名图库';
  const mode=galleryCoverMode(gallery),items=galleryCoverItems(gallery);
  const currentManualId=(()=>{
    if(mode==='auto' || mode==='empty' || mode==='fallback')return '';
    const value=gallery?.cover_media_resource_id;
    if(value!==undefined && value!==null && String(value)!=='')return String(value);
    if(mode==='manual' && items.length===1 && items[0].id!==undefined)return String(items[0].id);
    return '';
  })();
  const pickerId=nextEntityPickerId();
  const note=mode==='fallback'?'当前手选封面已不可用，系统正在显示自动代用封面。请重新选择素材，或恢复自动封面。':mode==='auto'?'当前封面由系统自动生成；选择素材并保存后会切换为手选封面。':mode==='empty'?'当前图库还没有可用封面。你可以选择一个手选素材，或继续使用自动模式。':'';
  resetDialog(dialog);
  dialog.dataset.cover='1';
  dialog.innerHTML=`<header class="dialog-head"><h2 id="dialog-title">管理封面</h2><button class="icon-btn" data-action="close" type="button" aria-label="关闭">${icon('close')}</button></header><form class="dialog-body" id="cover-form"><p class="dialog-subtitle">为「${esc(name)}」查看当前封面、搜索并预览本图库可用的照片或视频海报，或一键恢复自动封面。</p><section class="cover-dialog-section"><h3>当前封面</h3><div class="cover-dialog-current">${galleryCoverMarkup(gallery,{large:true})}</div>${note?`<div class="cover-dialog-note">${esc(note)}</div>`:''}</section><section class="cover-dialog-section"><h3>选择手选封面</h3><label class="cover-dialog-label" for="${esc(pickerId)}">封面素材</label>${entityPickerMarkup({id:pickerId,name:'cover_media_resource_id',value:currentManualId,entity:'cover',galleryId,placeholder:'搜索本图库中的照片或视频海报',clearLabel:'清除封面素材',listLabel:'封面素材搜索结果',emptyLabel:''})}<p class="help">仅可选用当前图库中状态正常、文件未丢失且已有缩略图的素材；视频使用海报预览。已归档、文件丢失或没有预览的素材不会入选。</p></section><div id="cover-message" role="status"></div><div class="form-actions cover-dialog-actions"><button type="button" class="button" id="cover-auto" title="使用系统自动生成的封面">${icon('refresh')}恢复自动封面</button><button type="button" class="button" data-action="close">取消</button><button type="submit" class="button primary">保存手选封面</button></div></form>`;
  dialog.addEventListener('close',()=>{delete dialog.dataset.cover;},{once:true});
  mountEntityPickers(dialog);
  const form=$('#cover-form'),submitButton=form.querySelector('[type=submit]'),autoButton=$('#cover-auto');
  form.onsubmit=async event=>{
    event.preventDefault();
    const unmatched=form.querySelector('[data-entity-picker] [role="combobox"][aria-invalid="true"]');
    if(unmatched){unmatched.reportValidity();return;}
    const hidden=form.querySelector('[name=cover_media_resource_id]');
    const value=String(hidden?.value || '').trim();
    if(!value){coverFormMessage('请从搜索结果中选择一张素材，或使用“恢复自动封面”。',true);return;}
    const notice=form.querySelector('[data-picker-notice]'),noticeText=notice?.textContent || '';
    if(notice && !notice.hidden && notice.dataset.tone==='warn' && (noticeText.includes('当前选择不可用') || noticeText.includes('当前选择已不存在或不可用'))){coverFormMessage('当前手选素材已不可用，请重新选择或恢复自动封面。',true);return;}
    submitButton.disabled=true;autoButton.disabled=true;
    coverFormMessage('正在保存手选封面…');
    try{
      const result=await saveGalleryCover(daemon,galleryId,value);
      if(result?.data)rememberSavedGallery(daemon,result.data,galleryId);
      toast('手选封面已保存。');closeDialog();await route();
    }catch(error){coverFormMessage(error.message,true);}
    finally{submitButton.disabled=false;autoButton.disabled=false;}
  };
  autoButton.onclick=async()=>{
    submitButton.disabled=true;autoButton.disabled=true;
    coverFormMessage('正在恢复自动封面…');
    try{
      const result=await saveGalleryCover(daemon,galleryId,null);
      if(result?.data)rememberSavedGallery(daemon,result.data,galleryId);
      toast('已恢复自动封面。');closeDialog();await route();
    }catch(error){coverFormMessage(error.message,true);}
    finally{submitButton.disabled=false;autoButton.disabled=false;}
  };
  openDialog(dialog);
}
async function manageGalleryCover(id){
  const row=state.rows.find(item=>String(item.id)===String(id));
  if(!row)throw new Error('未找到图库记录，请刷新后重试。');
  const daemon=state.active;
  let gallery=row;
  try{
    const result=await client.remote(daemon,`galleries/${encodeURIComponent(id)}`,'GET');
    if(result?.data)gallery={...row,...result.data};
  }catch{}
  if(daemon!==state.active)throw new Error('当前媒体服务已切换，请重新打开封面管理。');
  if(state.page!=='galleries')return;
  galleryCoverDialog(gallery,{daemon,fallback:row});
}
function confirmAction(title, description, action){
  modal(title,description,[],{},async()=>{await action();await route();});const button=$('#edit-form [type=submit]');button.textContent='确认';button.className='button danger';
}
async function route(rebuild=false,poll=false){
  if(!state.session?.authenticated){if(!$('#connect-form'))showConnect();return;}
  if(location.hash.slice(1).split('?')[0]==='keys'){location.replace('#connections');return;}
  const parsed=parseHash(location.hash),canonical=serializeHash(parsed.page,parsed.filters);
  if(location.hash && location.hash!==canonical)history.replaceState(null,'',canonical);
  if(parsed.page!==state.page)rebuild=true;
  state.page=parsed.page;state.q=parsed.filters.q || '';state.index=parsed.filters.page || 1;
  const filters={...parsed.filters};delete filters.q;delete filters.page;state.filters=filters;
  if(rebuild && $('.layout')?.classList.contains('nav-open'))closeMobileNav(false);
  if(rebuild || !$('#view'))shell();
  const ticket=++state.ticket;
  if(poll){const view=$('#view');view.classList.remove('view-enter');view.classList.add('no-enter');}
  else $('#view').innerHTML='<div class="loading-line"></div><div class="skeleton">正在加载工作空间…</div>';
  try{
    const content=await pageContent();if(ticket!==state.ticket)return;
    const view=$('#view');view.innerHTML=content;bindSearch();mountEntityPickers(view);if(state.page==='mail')bindMail();
    if(poll){view.classList.remove('view-enter');view.classList.add('no-enter');}
    else{view.classList.remove('no-enter','view-enter');void view.offsetWidth;view.classList.add('view-enter');}
  }catch(error){
    if(ticket!==state.ticket)return;state.info=null;state.online=false;
    $('#view').innerHTML=pageHead('暂时无法读取媒体服务','控制台仍然可用，你可以检查连接或切换到其他媒体服务。')+`<div class="error-panel"><h2>连接或请求未完成</h2><p>${esc(error.message)}</p><div class="head-buttons">${btn('重新连接','refresh','','primary','refresh')}${btn('编辑连接','edit-connection',state.active,'','edit')}<a class="button" href="#connections">管理连接</a></div></div>`;
  }
}
function loadConnections(){
  const data=client.connections();
  state.connections=data.data;state.saved=client.savedConnections().data;state.active=data.active_id;state.session=client.session();
}
async function start(){
  loadConnections();
  if(!state.session?.authenticated){showConnect();return;}
  await route(true);
}
function initialize(){
  try{
    if(!client)client=new BrowserClient();
    state.session=client.session();
    if(state.session.authenticated)start();else showConnect();
  }catch(error){
    $('#app').innerHTML=`<div class="initial"><h1>无法打开控制台</h1><p>${esc(error.message)}</p></div>`;
  }
}
document.addEventListener('click',async event=>{
  const navLink=event.target.closest('.nav-link');
  if(navLink && $('.layout')?.classList.contains('nav-open'))closeMobileNav(false);
  const button=event.target.closest('[data-action]');if(!button)return;
  const action=button.dataset.action,id=button.dataset.id;
  if(action==='toggle-mobile-nav'){setMobileNav(!$('.layout')?.classList.contains('nav-open'),false);return;}
  if(action==='close-mobile-nav'){closeMobileNav(true);return;}
  button.disabled=true;
  try{
    if(action==='toggle-sidebar')return toggleSidebar(button);
    if(action==='close')return closeDialog();
    if(action==='logout' || action==='disconnect'){
      client.disconnect();state.session=client.session();state.info=null;state.connections=[];state.active=null;state.saved=client.savedConnections().data;state.ticket++;
      saveSessionUi();
      return showConnect();
    }
    if(action==='use-saved'){const result=await client.useSaved(id);state.session=client.session();toast(`已连接到 ${result.info.name}。`);return start();}
    if(action==='edit-saved')return editSavedConnection(id);
    if(action==='forget-saved-one'){client.deleteSaved(id);state.saved=client.savedConnections().data;if(state.session?.authenticated){loadConnections();return route(true);}return showConnect();}
    if(action==='forget-saved'){
      client.forgetSaved();toast('已忘记保存在本机的连接入口。');
      if(state.session?.authenticated){loadConnections();return route(true);}
      return showConnect();
    }
    if(action==='connect' || action==='edit-connection')return await connectDialog(id);
    if(action==='refresh'){state.info=null;clearGalleryCacheForActive();return await route();}
    if(action==='page-prev'){state.index=Math.max(1,state.index-1);return navigate();}
    if(action==='page-next'){state.index++;return navigate();}
    if(action==='filter-tag'){state.filters={...state.filters,tag:id};state.index=1;return navigate();}
    if(action==='remove-filter'){const key=button.dataset.key;if(key==='q')state.q='';else{const filters={...state.filters};delete filters[key];state.filters=filters;}state.index=1;return navigate();}
    if(action==='clear-filters'){state.q='';state.filters={};state.index=1;return navigate();}
    if(action==='open-site'){if(active())window.open(active().baseUrl+'/media','_blank','noopener,noreferrer');return;}
    if(action==='activate'){await client.activate(id);loadConnections();state.info=null;return route(true);}
    if(action==='test-connection'){const info=await api(`/api/connections/${id}/test`,'POST',{});toast(`连接成功 · ${info.name} · v${info.version} · ${info.latency_ms} ms`);return;}
    if(action==='delete-connection')return confirmAction('移除连接','只删除本控制台保存的连接配置，不修改媒体服务或媒体文件。',async()=>{await api(`/api/connections/${id}`,'DELETE',{});loadConnections();state.info=null;if(state.session.authenticated)shell();else showConnect();});
    if(action==='new' || action==='edit')return await editEntity(id);
    if(action==='manage-cover')return await manageGalleryCover(id);
    if(action==='browse'){return navigate('resources',{gallery_id:id});}
    if(action==='scan' || action==='verify'){const result=await remote(`${state.page}/${id}/${action}`,'POST',{});toast(result.message);return await route();}
    if(action==='retry'){toast((await remote(`${state.page}/${id}/retry-derivatives`,'POST',{})).message);return await route();}
    if(action==='retry-failed' || action==='forget-failed'){const suffix=action==='retry-failed'?'retry':'forget';return confirmAction(suffix==='retry'?'重新执行任务':'删除失败记录',suffix==='retry'?'任务将重新加入媒体服务队列。':'只删除失败记录，不撤销任务已产生的结果。',async()=>{toast((await remote(`tasks/${id}/${suffix}`,'POST',{})).message);});}
    if(action==='restart-worker')return confirmAction('重启队列进程','正在运行的任务完成后，队列进程会退出并由媒体服务重新启动。',async()=>{toast((await remote('worker/restart','POST',{})).message);});
    if(action==='download-backup'){await client.download(state.active,id);return;}
    if(action==='backup'){toast((await remote('backups','POST',{})).message);return await route();}
    if(action==='reset')return modal('重置媒体网站用户密码','新密码由媒体服务保存，密码不会写入审计日志。',[{name:'password',label:'新密码',type:'password',required:true,full:true}],{},async data=>{toast((await remote(`users/${id}/reset-password`,'POST',data)).message);});
    if(action==='delete'){
      const descriptions={users:'删除账号后无法登录。当前连接管理员及最后一名管理员受到保护。',groups:'组内用户将回退到角色默认权限。',sources:'仅移除空目录的登记记录，不删除磁盘文件；有图库或素材的目录无法移除。',galleries:'仅删除空图库记录，不删除磁盘目录。扫描仍启用时，目录可能再次被发现。',resources:'将删除素材及其文件。此操作不可撤销，请确认已经备份。',backups:'永久删除此备份文件，不影响正在运行的数据库。'};
      const deletePage=state.page;
      return confirmAction('确认删除',descriptions[deletePage],async()=>{const daemon=state.active;const result=await remote(`${deletePage}/${id}`,'DELETE',{});if(deletePage==='galleries')invalidateGalleryEntity(daemon,id);toast(result.message);});
    }
  }catch(error){toast(error.message,true);}finally{button.disabled=false;}
});
// A signed thumbnail can expire or the daemon can go offline after the page
// rendered. Drop the broken image so the gallery tile or media card shows its
// local placeholder instead of a browser broken-image icon.
document.addEventListener('error',event=>{
  const image=event.target;
  if(!(image instanceof HTMLImageElement))return;
  if(image.matches('[data-gallery-cover-image]')){
    const tile=image.closest('[data-cover-tile]');
    if(tile){tile.dataset.coverBroken='1';tile.title='封面预览加载失败';}
    image.remove();
    return;
  }
  if(image.matches('.media-card .media-image img')){
    const frame=image.closest('.media-image');
    if(!frame)return;
    frame.innerHTML=`${icon('image')}<span>预览暂不可用</span>`;
    frame.title='预览暂不可用';
  }
},true);
const syncMobileNavViewport=()=>{if(matchMedia('(min-width:761px)').matches)closeMobileNav(false);fitSidebar();};
window.addEventListener('resize',syncMobileNavViewport);
window.addEventListener('orientationchange',()=>{closeMobileNav(false);fitSidebar();});
if(matchMedia('(min-width:761px)').addEventListener)matchMedia('(min-width:761px)').addEventListener('change',syncMobileNavViewport);
const mobileGalleryQuery=matchMedia('(max-width:760px)');
if(mobileGalleryQuery.addEventListener)mobileGalleryQuery.addEventListener('change',()=>{const mobile=mobileGalleryQuery.matches;document.querySelectorAll('.gallery-more').forEach(details=>{details.open=!mobile;});});
window.addEventListener('hashchange',()=>{if(location.hash==='#main')return;route();});
document.addEventListener('keydown',event=>{
  const openLayout=$('.layout.nav-open');
  if(event.key==='Tab' && openLayout){
    const sidebar=openLayout.querySelector('.sidebar');
    const items=mobileNavItems(openLayout);
    if(!items.length){event.preventDefault();return;}
    const first=items[0],last=items[items.length-1],current=document.activeElement;
    if(event.shiftKey){
      if(current===first || !sidebar?.contains(current)){event.preventDefault();last.focus();}
    }else if(current===last || !sidebar?.contains(current)){event.preventDefault();first.focus();}
    return;
  }
  if(event.key!=='Escape' || event.defaultPrevented)return;
  if($('#dialog')?.open)return;
  if($('.layout')?.classList.contains('nav-open')){event.preventDefault();closeMobileNav(true);}
});
const appDialog=$('#dialog');
appDialog?.addEventListener('cancel',event=>{if(appDialog.querySelector('.entity-picker.is-open'))return;event.preventDefault();closeDialog();});
appDialog?.addEventListener('close',()=>{resetDialog(appDialog);});
setInterval(()=>{if(document.visibilityState==='visible' && !$('#dialog').open && state.session?.authenticated && active() && ['overview','tasks','backups'].includes(state.page))route(false,true);},8000);
initialize();
