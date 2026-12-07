'use strict';

const platforms=[
  ['Canvas','https://canvas.tongji.edu.cn/','同济课程与作业'],
  ['学习通','https://e-learning.tongji.edu.cn/entry/','同济超星平台'],
  ['智慧树','https://www.zhihuishu.com/','在线课程与测验'],
  ['同济云课堂','https://courses.tongji.edu.cn/','课程视频与回看']
];
const colabUrl='https://colab.research.google.com/';
const initialPlatforms=[colabUrl,...deskProfile.home,...platforms.map(([,url])=>url)];
const shelfLinks=[
  ...platforms.map(([name,url,description])=>({name,url,description,category:'课程平台'})),
  ...deskProfile.courseLinks.map(([name,url])=>({name,url,category:'课程作业'})),
  ...projectCatalog.filter(p=>p.group==='课程项目').flatMap(p=>p.resources.filter(([,url])=>httpUrl(url))
    .map(([name,url])=>({name:p.name+' · '+name,url,category:'课程作业'}))),
  ...[
    ['Google Colab',colabUrl],
    ['Google Flow','https://flow.google.com/'],
    ['NotebookLM','https://notebooklm.google.com/']
  ].map(([name,url])=>({name,url,category:'AI 与实验'})),
  ...tools
];
const shelfCategories=['AI 与实验','课程平台','课程作业','我的收藏','旧站课程工具','学习资源','实用工具','其他资源'];
function assignmentSites() {
  const sites=[];
  for(const t of list()) {
    for(const [map,label] of [[taskLinks,'提交'],[requirementLinks,'要求']]) {
      const url=httpUrl(map.get(t.id));
      if(url) sites.push({name:t.title+' · '+label,url,category:'课程作业'});
    }
  }
  return sites;
}
function shelfSites() {
  const sites=new Map();
  const hidden=new Set(hiddenSites);
  for(const site of [...bookmarks,...shelfLinks,...assignmentSites()]) {
    const url=httpUrl(site.url);
    if(url && !hidden.has(url) && !sites.has(url)) sites.set(url,{...site,url});
  }
  const ordered=new Map();
  for(const url of shelfOrder) if(sites.has(url)) ordered.set(url,sites.get(url));
  for(const [url,site] of sites) if(!ordered.has(url)) ordered.set(url,site);
  return ordered;
}
let shelfEditing=false;
const shelfGrid=$('tool-grid');
$('edit-shelf').onclick=()=>{
  shelfEditing=!shelfEditing;
  $('edit-shelf').setAttribute('aria-pressed',String(shelfEditing));
  $('edit-shelf').textContent=shelfEditing?'完成编辑':'编辑工具架';
  renderBookmarks();
};
function siteChip(site) {
  const chip=node('span',null,'shelf-chip');
  chip.dataset.url=site.url;
  const grip=button('⠿',null,'shelf-grip');
  grip.setAttribute('aria-label','移动 '+site.name+'，左右方向键调整顺序');
  grip.title='拖动调整顺序，或使用左右方向键';
  grip.onkeydown=event=>{
    if(!['ArrowLeft','ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const before=event.key==='ArrowLeft';
    const neighbor=before?chip.previousElementSibling:chip.nextElementSibling;
    if(!neighbor?.dataset.url) return;
    moveSite(site.url,site.category,neighbor.dataset.url,before);
    Array.from(shelfGrid.querySelectorAll('.shelf-chip')).find(el=>el.dataset.url===site.url)?.querySelector('button').focus();
  };
  const edit=button(site.name,()=>openBookmark(site),'shelf-name');
  edit.setAttribute('aria-label','编辑 '+site.name);
  const remove=button('×',()=>{
    if(confirm('从工具架移除「'+site.name+'」？')) changeSite(site,null);
  },'shelf-remove');
  remove.setAttribute('aria-label','移除 '+site.name);
  chip.append(grip,edit,remove);
  return chip;
}
function renderBookmarks() {
  const groups=new Map();
  for(const site of shelfSites().values()) {
    if(!groups.has(site.category)) groups.set(site.category,[]);
    groups.get(site.category).push(site);
  }
  const categories=new Set([...shelfCategories,...groups.keys()]);
  $('bookmark-categories').replaceChildren(...Array.from(categories,c=>new Option(c)));
  shelfGrid.replaceChildren();
  for(const category of categories) {
    if(!groups.has(category) && !shelfEditing) continue;
    const section=node('section',null,'tool-group');
    section.dataset.category=category;
    const group=node('div',null,'tools-list');
    for(const site of groups.get(category) || []) {
      group.append(shelfEditing?siteChip(site):link(site.name,site.url));
    }
    if(shelfEditing) {
      const add=button('＋',()=>openBookmark(null,category),'shelf-add');
      add.setAttribute('aria-label','向'+category+'添加网站');
      group.append(add);
    }
    section.append(node('h2',category),group);shelfGrid.append(section);
  }
}
function moveSite(url,category,neighbor,before) {
  const sites=shelfSites();
  const site=sites.get(url);
  if(!site || neighbor===url) return;
  const order=[...sites.keys()].filter(key=>key!==url);
  const index=order.indexOf(neighbor);
  order.splice(index<0?order.length:index+(before?0:1),0,url);
  const data=personalData();
  data.shelfOrder=order;
  if(site.category!==category) {
    data.bookmarks=[...bookmarks.filter(b=>b.url!==url),{name:site.name,url,category}];
  }
  saveShelf(data);
}

// Pointer capture keeps a second drag working after a chip changes rows or groups.
let shelfDrag=null;
shelfGrid.onpointerdown=event=>{
  const chip=event.target.closest('.shelf-chip');
  if(!chip || !event.isPrimary || event.button!==0 || event.target.closest('.shelf-remove')) return;
  if(event.pointerType!=='mouse' && !event.target.closest('.shelf-grip')) return;
  shelfDrag={chip,id:event.pointerId,x:event.clientX,y:event.clientY,active:false};
};
function dropLocation(event) {
  const el=document.elementFromPoint(event.clientX,event.clientY);
  const group=el?.closest('#tool-grid .tool-group');
  if(!group) return null;
  const chip=el.closest('.shelf-chip');
  const rect=chip?.getBoundingClientRect();
  return {group,chip,before:rect && event.clientX < rect.left+rect.width/2};
}
function clearDropMark() {
  shelfGrid.querySelectorAll('.drop-before,.drop-after,.drop-group').forEach(el=>el.classList.remove('drop-before','drop-after','drop-group'));
}
shelfGrid.onpointermove=event=>{
  const drag=shelfDrag;
  if(!drag || event.pointerId!==drag.id || !event.buttons) return;
  if(!drag.active) {
    if(Math.hypot(event.clientX-drag.x,event.clientY-drag.y)<5) return;
    drag.active=true;
    shelfGrid.setPointerCapture(event.pointerId);
    drag.chip.classList.add('shelf-dragging');
  }
  if(event.clientY<55) window.scrollBy(0,-18);
  if(event.clientY>window.innerHeight-55) window.scrollBy(0,18);
  clearDropMark();
  const target=dropLocation(event);
  if(target?.chip && target.chip!==drag.chip) target.chip.classList.add(target.before?'drop-before':'drop-after');
  else if(target && !target.chip) target.group.classList.add('drop-group');
};
function finishShelfDrag(event) {
  const drag=shelfDrag;
  if(!drag || drag.id!==event.pointerId) return;
  shelfDrag=null;
  if(!drag.active) return;
  drag.chip.classList.remove('shelf-dragging');
  clearDropMark();
  if(shelfGrid.hasPointerCapture(drag.id)) shelfGrid.releasePointerCapture(drag.id);
  if(event.type!=='pointerup') return;
  const target=dropLocation(event);
  if(target) moveSite(drag.chip.dataset.url,target.group.dataset.category,target.chip?.dataset.url,target.before);
}
shelfGrid.onpointerup=finishShelfDrag;
shelfGrid.onpointercancel=finishShelfDrag;
shelfGrid.onlostpointercapture=finishShelfDrag;
const phoneOverview=matchMedia('(max-width:660px)');
let showAllPlatforms=false;
function updatePlatformList() {
  const links=$('platform-links').querySelectorAll('a');
  const compact=phoneOverview.matches && links.length>2;
  links.forEach((a,i)=>{a.hidden=compact && !showAllPlatforms && i>=2;});
  const toggle=$('more-platforms');
  toggle.hidden=!compact;
  toggle.setAttribute('aria-expanded',String(!compact || showAllPlatforms));
  toggle.textContent=showAllPlatforms?'收起其余平台':'展开其余 '+Math.max(0,links.length-2)+' 个平台';
}
phoneOverview.addEventListener('change',updatePlatformList);
$('more-platforms').onclick=()=>{showAllPlatforms=!showAllPlatforms;updatePlatformList();};
function renderHomePlatforms() {
  const sites=shelfSites();
  const cards=[];
  for(const url of homePlatforms ?? initialPlatforms) {
    const site=sites.get(url);
    if(!site) continue;
    const a=link(site.name,url);
    a.className='';
    a.replaceChildren(node('strong',site.name),node('span',site.description || site.category));
    cards.push(a);
  }
  $('platform-links').replaceChildren(...(cards.length?cards:[node('p','点「自定义」添加常用网站。','empty')]));
  updatePlatformList();
}
let pendingPlatforms=[];
function openPlatformSettings() {
  const sites=shelfSites();
  pendingPlatforms=(homePlatforms ?? initialPlatforms).filter(url=>sites.has(url));
  $('platform-error').textContent='';
  renderPlatformSettings(sites);
  $('platform-dialog').showModal();
}
function renderPlatformSettings(sites=shelfSites()) {
  const picker=$('platform-picker');
  const groups=new Map();
  for(const [url,site] of sites) {
    if(pendingPlatforms.includes(url)) continue;
    if(!groups.has(site.category)) {
      const group=node('optgroup');group.label=site.category;groups.set(site.category,group);
    }
    groups.get(site.category).append(new Option(site.name,url));
  }
  picker.replaceChildren(new Option(groups.size?'选择网站…':'网站均已加入首页',''),...groups.values());
  $('pin-platform').disabled=true;
  picker.disabled=!groups.size;
  const order=$('platform-order');
  order.replaceChildren();
  for(const [i,url] of pendingPlatforms.entries()) {
    const name=sites.get(url).name;
    const row=node('li');
    row.append(node('span',name));
    for(const [action,offset] of [['上移',-1],['下移',1],['移除',0]]) {
      const control=button(action,()=>{
        pendingPlatforms.splice(i,1);
        if(offset) pendingPlatforms.splice(i+offset,0,url);
        renderPlatformSettings(sites);
        const index=Math.min(i+offset,pendingPlatforms.length-1);
        const next=$('platform-order').children[index];
        (next?.querySelector('button[data-action="'+action+'"]:not(:disabled)') || next?.querySelector('button:not(:disabled)') || picker).focus();
      },'text-button');
      control.dataset.action=action;
      control.setAttribute('aria-label',action+' '+name);
      control.disabled=i+offset<0 || i+offset>=pendingPlatforms.length;
      row.append(control);
    }
    order.append(row);
  }
}
$('manage-home-platforms').onclick=openPlatformSettings;
$('manage-tool-platforms').onclick=openPlatformSettings;
$('platform-picker').onchange=e=>{$('pin-platform').disabled=!e.target.value;};
$('pin-platform').onclick=()=>{
  const url=$('platform-picker').value;
  if(!url || pendingPlatforms.includes(url)) return;
  pendingPlatforms.push(url);renderPlatformSettings();$('platform-picker').focus();
};
$('save-platforms').onclick=()=>{
  try {installPersonalData({...personalData(),homePlatforms:[...pendingPlatforms]});}
  catch(error) {$('platform-error').textContent='保存失败：'+error.message;return;}
  $('platform-dialog').close();renderHomePlatforms();
};
let editingBookmark=null;
function openBookmark(site=null,category='我的收藏') {
  editingBookmark=site;
  $('bookmark-heading').textContent=site?'编辑网站':'添加网站';
  $('bookmark-name').value=site?.name || '';
  $('bookmark-url').value=site?.url || '';
  $('bookmark-category').value=site?.category || category;
  $('bookmark-error').textContent='';
  $('bookmark-dialog').showModal();
  $('bookmark-name').focus();
}
function saveShelf(data) {
  try {installPersonalData(data);}
  catch(error) {
    const status=$('bookmark-dialog').open?$('bookmark-error'):$('shelf-error');
    status.hidden=false;status.textContent='保存失败：'+error.message;return false;
  }
  $('shelf-error').hidden=true;
  renderBookmarks();
  renderHomePlatforms();
  return true;
}
function changeSite(original,replacement) {
  const data=personalData();
  const old=original?.url;
  data.bookmarks=bookmarks.filter(site=>site.url!==old && site.url!==replacement?.url);
  if(replacement) data.bookmarks.push(replacement);
  const hidden=new Set(hiddenSites);
  if(old && old!==replacement?.url) hidden.add(old);
  if(replacement) hidden.delete(replacement.url);
  data.hiddenSites=[...hidden];
  const order=[...shelfSites().keys()];
  if(old) order.splice(order.indexOf(old),1,...(replacement?[replacement.url]:[]));
  else order.push(replacement.url);
  data.shelfOrder=order;
  const pins=homePlatforms ?? initialPlatforms;
  if(old && old!==replacement?.url && pins.includes(old)) {
    data.homePlatforms=[...new Set(pins.flatMap(url=>url===old?(replacement?[replacement.url]:[]):[url]))];
  }
  return saveShelf(data);
}
$('bookmark-form').onsubmit=e=>{
  e.preventDefault();
  const name=$('bookmark-name').value.trim();
  const url=httpUrl($('bookmark-url').value.trim());
  const category=$('bookmark-category').value.trim();
  if(!name || !url || !category) {
    $('bookmark-error').textContent='请填写名称、分类和有效的 HTTP 或 HTTPS 网址。';return;
  }
  if(url!==editingBookmark?.url && shelfSites().has(url)) {
    $('bookmark-error').textContent='工具架已经收录了这个网址。';return;
  }
  const site={name,url,category};
  if(changeSite(editingBookmark,site)) $('bookmark-dialog').close();
};
