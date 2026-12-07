'use strict';

let boardStart=selectedDay;
let activeSession=null;
let dragEffect='';
const taskDragType='application/x-student-desk-task';
const weekday=new Intl.DateTimeFormat('zh-CN',{weekday:'long',timeZone:'UTC'});
const displayDay=new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',timeZone:'UTC'});

function canScheduleStudy(t) {
  return ['deadline','quiz'].includes(t.type) && !done.has(t.id);
}
function timeMinutes(time) {
  const [hour,minute]=time.split(':').map(Number);
  return hour*60+minute;
}
function clockTime(value) {
  return [Math.floor(value/60),value%60].map(n=>String(n).padStart(2,'0')).join(':');
}
function bindTaskDrag(element,t,effect) {
  element.draggable=true;
  element.ondragstart=e=>{
    dragEffect=effect;
    element.classList.add('is-dragging');
    $('desk').classList.add('is-dragging-task');
    e.dataTransfer.setData(taskDragType,t.id);
    e.dataTransfer.effectAllowed=effect;
  };
  element.ondragend=()=>{
    dragEffect='';
    element.classList.remove('is-dragging');
    $('desk').classList.remove('is-dragging-task');
    clearDrop();
  };
}
function saveTimeBlock(block,creating=false) {
  const data=personalData();
  if(creating) data.plans=[...personalPlans,block];
  else if(personalPlans.some(t=>t.id===block.id)) data.plans=personalPlans.map(t=>t.id===block.id?block:t);
  else data.timeChanges={...timeChanges,[block.id]:{date:block.date,time:block.time,endTime:block.endTime}};
  installPersonalData(data);
}
function busyIntervals(tasks,day) {
  return tasks.filter(t=>t.date===day && t.time && ['attendance','plan'].includes(t.type)).map(t=>{
    const start=timeMinutes(t.time);
    return {task:t,start,end:t.endTime?timeMinutes(t.endTime):Math.min(1440,start+30)};
  }).sort((a,b)=>a.start-b.start || b.end-a.end);
}
function openSession(task,editing=false,date=selectedDay,time='') {
  activeSession={task,editing};
  $('session-title').textContent=editing?'调整时段':'安排学习时段';
  $('session-task').textContent=task.title+(editing?'':task.date?' · 截止 '+shortDate(task.date)+' '+(task.time || '时刻待定'):' · 截止待定');
  $('study-date').value=editing?task.date:date;
  let start=time;
  if (!start) {
    const busy=busyIntervals(list(),date);
    let minute=9*60;
    for (const block of busy) {
      if (block.start>=minute+45) break;
      if (block.end>minute) minute=block.end;
    }
    start=clockTime(Math.min(minute,23*60));
  }
  $('study-start').value=editing?task.time:start;
  $('study-end').value=editing?(task.endTime || clockTime(Math.min(1439,timeMinutes(task.time)+30))):clockTime(Math.min(1439,timeMinutes(start)+45));
  sessionHint();
  $('session-dialog').showModal();
}
function sessionHint() {
  const start=$('study-start').value,end=$('study-end').value,day=$('study-date').value;
  $('study-end').setCustomValidity(start && end && end<=start?'结束时间应晚于开始时间':'');
  const overlaps=busyIntervals(list(),day).find(b=>b.task.id!==activeSession?.task.id && start && end &&
    b.start<timeMinutes(end) && b.end>timeMinutes(start));
  $('session-conflict').textContent=overlaps?'与「'+overlaps.task.title+'」重叠，可调整或保留此时段。':'';
}
$('session-form').oninput=sessionHint;
$('session-form').onsubmit=e=>{
  e.preventDefault();
  const {task,editing}=activeSession;
  const block=editing?{...task}:{id:'plan-'+(crypto.randomUUID?.() || Date.now().toString(36)+Math.random().toString(36).slice(2)),
    studyFor:task.id,title:task.title,type:'plan',source:'学习时段',brief:'为「'+task.title+'」预留的学习时间。',
    project:task.project || '',courses:task.courses || []};
  Object.assign(block,{date:$('study-date').value,time:$('study-start').value,endTime:$('study-end').value});
  try { saveTimeBlock(block,!editing); } catch(error) { $('session-conflict').textContent='保存失败：'+error.message; return; }
  selectedDay=block.date;
  $('session-dialog').close();
  if ($('detail').open) $('detail').close();
  if ($('project-dialog').open) $('project-dialog').close();
  location.hash='desk'; render();
  $('desk-message').textContent='已安排 '+shortDate(block.date)+' '+block.time+'–'+block.endTime+' · '+block.title;
};
function workCard(t,label,time,compact=false) {
  const item=node('div',null,(compact?'queue-row':'work-card')+(done.has(t.id)?' is-done':''));
  const open=button(t.title,()=>showTask(t),'work-open');
  const schedule=canScheduleStudy(t);
  if (schedule) bindTaskDrag(item,t,'copy');
  else if(t.time && ['attendance','plan'].includes(t.type)) bindTaskDrag(item,t,'move');
  const action=schedule?button('排时段',()=>openSession(t),'slot-action'):null;
  if(compact) {
    item.append(open,node('small',owner(t)+' · '+(t.date?shortDate(t.date):'日期待定')));
    if(action) item.append(action);
    return item;
  }
  const meta=node('div',null,'task-meta');
  meta.append(node('span',[label,time].filter(Boolean).join(' · '),'task-badge '+t.type));
  if(action) meta.append(action);
  const check=node('input',null,'task-check');
  check.type='checkbox';
  check.checked=done.has(t.id);
  check.setAttribute('aria-label',(t.type==='deadline'?'手动标记已提交：':'标记已完成：')+t.title);
  const heading=node('div',null,'task-heading');
  if(t.submissionChecks) {
    heading.append(open);
    meta.append(node('small',submissionProgress(t)));
  } else heading.append(check,open);
  item.append(node('div',[owner(t),source(t)].filter(Boolean).join(' · '),'owner'),heading,meta);
  check.onchange=()=>{
    const checks=[...$('desk-columns').querySelectorAll('.task-check')];
    const index=checks.indexOf(check);
    const saved=toggleTaskDone(t);
    $('desk-columns').querySelectorAll('.task-check')[index]?.focus({preventScroll:true});
    $('desk-message').textContent=saved?'':'本次更改只保留在当前页面，浏览器存储写入失败。';
  };
  return item;
}
function addOnDay(day) {
  selectedDay=day;
  openEntryForm();
  $('entry-course').value=''; $('entry-project').value='';
  renderWorkspace(list());
}
function clearDrop() {
  for (const row of $('hours').querySelectorAll('.drop')) row.classList.remove('drop');
}
let fullDay=false;
let timelineDate='';
$('timeline-range').onclick=()=>{
  fullDay=!fullDay;
  timelineDay(list());
  if(fullDay) {
    const start=$('hours').querySelector('[data-time="08:00"]');
    if(start) $('hour-scroll').scrollTop+=start.getBoundingClientRect().top-$('hour-scroll').getBoundingClientRect().top;
  }
};

// Only simultaneous blocks share width. Keep even short appointments large enough to click.
function timelineColumns(intervals, dayEnd) {
  let group=[], ends=[];
  const placed=[];
  function flush() {
    for(const block of group) placed.push({...block,columns:ends.length});
    group=[];ends=[];
  }
  for(const block of intervals) {
    const visualStart=Math.min(block.start,dayEnd-30);
    if(ends.length && ends.every(end=>end<=visualStart)) flush();
    let column=ends.findIndex(end=>end<=visualStart);
    if(column<0) column=ends.length;
    const visualEnd=Math.min(dayEnd, Math.max(visualStart+30,block.end));
    ends[column]=visualEnd;
    group.push({...block,visualStart,visualEnd,column});
  }
  flush();
  return placed;
}
function updateTimelineClock() {
  const grid=$('hours'),line=$('daily-now');
  if(!line) return;
  const time=nowTime(),minute=timeMinutes(time);
  const onToday=selectedDay===todayKey();
  const first=Number(grid.dataset.first),last=Number(grid.dataset.last);
  line.hidden=!onToday || minute<first || minute>=last;
  if(!line.hidden) {
    line.style.top=((minute-first)/(last-first)*100)+'%';
    line.firstElementChild.textContent=time;
  }
  for(const block of grid.querySelectorAll('.time-block')) {
    block.classList.toggle('is-current',onToday && minute>=Number(block.dataset.start) && minute<Number(block.dataset.end));
  }
}
setInterval(()=>{if(!document.hidden && !$('desk').hidden) updateTimelineClock();},30_000);
function timelineDay(tasks) {
  const scroller=$('hour-scroll');
  const previousScroll=timelineDate===selectedDay ? scroller.scrollTop : 0;
  timelineDate=selectedDay;
  $('timeline-range').textContent=fullDay?'收起全天':'显示全天';
  $('timeline-range').setAttribute('aria-pressed',String(fullDay));
  scroller.classList.toggle('full-day',fullDay);
  const due=$('timeline-due'); due.replaceChildren();
  for(const {t,label,time} of entriesOn(tasks,selectedDay)) {
    if (['deadline','quiz'].includes(t.type)) {
      const action=t.type==='deadline' && label!=='开放'?'截止':label;
      const row=button('',()=>showTask(t),'timeline-notice '+t.type);
      row.append(node('span',action,'notice-kind'),node('strong',t.title),node('small',time || '时间待定'));
      due.append(row);
    }
  }

  const intervals=busyIntervals(tasks,selectedDay);
  $('timeline-empty').hidden=intervals.length>0;
  const first=fullDay?0:Math.min(8,...intervals.map(b=>Math.floor(b.start/60)));
  const last=fullDay?24:Math.min(24,Math.max(20,...intervals.map(b=>Math.ceil(b.end/60))));
  const grid=$('hours');grid.replaceChildren();
  grid.dataset.first=String(first*60); grid.dataset.last=String(last*60);
  for(let hour=first;hour<last;hour++) {
    const row=node('div',null,'hour');
    row.append(node('span',clockTime(hour*60),'hour-label'));
    for(const minute of [hour*60,hour*60+30]) {
      const slot=node('div',null,'half-hour');
      slot.dataset.time=clockTime(minute);
      row.append(slot);
    }
    grid.append(row);
  }
  const layer=node('div',null,'time-events');
  const span=(last-first)*60;
  const blocks=timelineColumns(intervals,last*60);
  grid.classList.toggle('has-short-overlap',blocks.some(b=>b.columns>1 && b.end-b.start<56));
  for(const {task,start,end,visualStart,visualEnd,column,columns} of blocks) {
    const card=button('',()=>showTask(task),'time-block '+task.type);
    card.dataset.start=String(start);card.dataset.end=String(end);
    card.classList.toggle('is-short',end-start<56);
    card.classList.toggle('is-parallel',columns>1);
    card.classList.toggle('is-done',done.has(task.id));
    const range=task.endTime?task.time+'–'+task.endTime:task.time;
    const meta=node('small',range);
    card.append(meta,node('strong',task.title));
    if(end-start>=80) card.append(node('span',task.kind || kind[task.type],'time-kind'));
    card.title=task.title+' · '+when(task);
    card.setAttribute('aria-label',task.title+'，'+range);
    card.style.top=(visualStart-first*60)/span*100+'%';
    card.style.height='calc('+((visualEnd-visualStart)/span*100)+'% - 2px)';
    card.style.left=column/columns*100+'%';
    card.style.width='calc('+100/columns+'% - 3px)';
    bindTaskDrag(card,task,'move');
    layer.append(card);
  }
  const line=node('div',null,'daily-now');line.id='daily-now';line.hidden=true;
  line.setAttribute('aria-hidden','true');line.append(node('span'));
  grid.append(layer,line);
  updateTimelineClock();
  scroller.scrollTop=previousScroll;
}
function dropSlot(e) {
  const grid=$('hours'),bounds=grid.getBoundingClientRect();
  const slots=grid.querySelectorAll('.half-hour');
  return slots[Math.floor((e.clientY-bounds.top)/bounds.height*slots.length)] || null;
}
$('hours').ondragover=e=>{
  const slot=dropSlot(e);
  if(!slot || !dragEffect || !e.dataTransfer.types.includes(taskDragType)) return;
  e.preventDefault();e.dataTransfer.dropEffect=dragEffect;
  clearDrop();slot.classList.add('drop');
};
$('hours').ondragleave=e=>{if(!$('hours').contains(e.relatedTarget)) clearDrop();};
$('hours').ondrop=e=>{
  const t=list().find(item=>item.id===e.dataTransfer.getData(taskDragType));
  const slot=dropSlot(e);
  if(!t || !slot || !dragEffect) return;
  e.preventDefault();clearDrop();
  $('desk').classList.remove('is-dragging-task');
  for(const el of document.querySelectorAll('.is-dragging')) el.classList.remove('is-dragging');
  const time=slot.dataset.time;
  const effect=dragEffect;dragEffect='';
  if(effect==='copy' && canScheduleStudy(t)) {openSession(t,false,selectedDay,time);return;}
  if(effect!=='move' || !['plan','attendance'].includes(t.type) || !t.time) return;
  const duration=t.endTime?timeMinutes(t.endTime)-timeMinutes(t.time):30;
  const start=Math.min(timeMinutes(time),1439-duration);
  const block={...t,date:selectedDay,time:clockTime(start),endTime:clockTime(start+duration)};
  const conflict=busyIntervals(list(),selectedDay).find(b=>b.task.id!==t.id && b.start<start+duration && b.end>start);
  try { saveTimeBlock(block); }
  catch(error) { $('desk-message').textContent='移动失败：'+error.message;return; }
  render();
  $('desk-message').textContent='已移动至 '+block.time+'–'+block.endTime+(conflict?'，与「'+conflict.task.title+'」重叠。':'。');
};
function setDailyView(board) {
  $('daily-board').hidden=!board;
  $('daily-schedule').hidden=board;
  $('desk-board-view').setAttribute('aria-pressed',String(board));
  $('desk-day-view').setAttribute('aria-pressed',String(!board));
  $('daily-view-name').textContent=board?'双日看板':'日程时间轴';
}
$('desk-day-view').onclick=()=>setDailyView(false);
$('desk-board-view').onclick=()=>setDailyView(true);
$('phone-show-timeline').onclick=()=>setDailyView(false);
$('daily-add-task').onclick=()=>{
  addOnDay(selectedDay);
  $('entry-type').value='plan';
};
$('daily-add-block').onclick=()=>{
  addOnDay(selectedDay);
  $('entry-type').value='plan';
  const start=selectedDay===todayKey()?Math.ceil(timeMinutes(nowTime())/30)*30:9*60;
  $('entry-time').value=clockTime(Math.min(start,23*60+30));
};
function renderDailyTasks(tasks) {
  const entries=[...new Map(entriesOn(tasks,selectedDay).map(entry=>[entry.t.id,entry])).values()];
  const {completed,total,percent}=deskDayProgress(tasks,selectedDay);
  $('desk-count').textContent=total+' 项安排 · 已完成 '+percent+'%';
  $('daily-list-title').textContent=selectedDay===todayKey()?'今日待办':'当日待办';
  $('daily-list-count').textContent=percent+'% · '+completed+' / '+total;
  const checklist=$('daily-checklist');
  checklist.replaceChildren();
  for(const {t,time} of entries) {
    const row=node('div',null,'daily-task'+(done.has(t.id)?' is-done':''));
    const open=button(t.title,()=>showTask(t),'daily-task-title');
    if(t.submissionChecks) {
      const check=button('↗',()=>showTask(t),'daily-task-details');
      check.setAttribute('aria-label','核查 '+t.title+'，'+submissionProgress(t));
      row.append(check);
    } else {
      const check=node('input');
      check.type='checkbox';check.checked=done.has(t.id);
      check.dataset.task=t.id;
      check.setAttribute('aria-label',(t.type==='deadline'?'手动标记已提交：':'标记已完成：')+t.title);
      check.onchange=()=>{
        const saved=toggleTaskDone(t);
        checklist.querySelector('input[data-task="'+CSS.escape(t.id)+'"]')?.focus({preventScroll:true});
        if(!saved) $('desk-message').textContent='浏览器存储写入失败，此次修改仅在当前页面有效。';
      };
      row.append(check);
    }
    row.append(open);
    if(t.submissionChecks) row.append(node('small',submissionProgress(t)));
    else if(time) row.append(node('small',time));
    if(canScheduleStudy(t)) bindTaskDrag(row,t,'copy');
    checklist.append(row);
  }
  if(!entries.length) checklist.append(node('p','当天暂无待办。','empty'));
}
function updatePhoneDaySummary() {
  const summary=$('phone-desk-count');
  const focused=window.deskFocusStats?.(selectedDay)?.minutes ?? 0;
  summary.textContent=summary.dataset.count+' 项日程 · 已专注 '+Math.floor(focused)+' 分钟';
}
window.addEventListener('desk-focus-updated',updatePhoneDaySummary);
function renderPhoneWeek(tasks,date) {
  const today=todayKey();
  const first=addDays(selectedDay,-((date.getUTCDay()+6)%7));
  const weekdays='一二三四五六日';
  const scheduleHash=day=>'#desk/'+day;
  $('phone-prev-week').href=scheduleHash(addDays(selectedDay,-7));
  $('phone-next-week').href=scheduleHash(addDays(selectedDay,7));
  $('phone-today').href=scheduleHash(today);
  $('phone-today').hidden=selectedDay===today;
  // Patch an existing week in place so keyboard focus survives a date change.
  const days=$('phone-week-days');
  if(days.dataset.first!==first) {
    days.replaceChildren(...Array.from(weekdays,(name,index)=>{
      const key=addDays(first,index);
      const link=node('a',null,'phone-week-day');
      link.href=scheduleHash(key);
      link.append(node('span',name),node('strong',key.slice(-2)));
      return link;
    }));
    days.dataset.first=first;
  }
  for(const link of days.children) {
    const key=link.hash.slice(6);
    if(key===selectedDay) link.setAttribute('aria-current','date');
    else link.removeAttribute('aria-current');
    link.classList.toggle('is-today',key===today);
    link.setAttribute('aria-label',key+' 星期'+link.firstChild.textContent+(key===today?'，今天':''));
  }
  const entries=entriesOn(tasks,selectedDay);
  $('phone-desk-count').dataset.count=String(new Set(entries.map(entry=>entry.t.id)).size);
  updatePhoneDaySummary();
  const untimed=entries.filter(({t})=>!t.time && ['plan','attendance'].includes(t.type));
  const panel=$('phone-unscheduled');
  if(panel.dataset.day!==selectedDay) panel.open=untimed.length>0 && untimed.length<=3;
  panel.dataset.day=selectedDay;
  panel.hidden=!untimed.length;
  panel.querySelector('summary').textContent='未排时段 · '+untimed.length+' 项';
  panel.querySelector('div').replaceChildren(...untimed.map(({t})=>{
    const row=button('',()=>showTask(t),'phone-untimed-row');
    row.append(node('span',done.has(t.id)?'已完成':kind[t.type]),node('strong',t.title));
    return row;
  }));
}
function renderWorkspace(tasks) {
  if (!$('desk').hidden && location.hash.startsWith('#desk/') && location.hash.slice(6)!==selectedDay)
    history.replaceState(history.state,'','#desk/'+selectedDay);
  if(selectedDay!==boardStart && selectedDay!==addDays(boardStart,1)) boardStart=selectedDay;
  const week=teachingWeek(selectedDay);
  const date=calendarDate(selectedDay);
  $('desk-date').textContent='每日计划'+(week?' / 教学第 '+week+' 周':' / '+date.getUTCFullYear());
  $('desk-day').dateTime=selectedDay;
  $('desk-day').textContent=displayDay.format(date);
  $('desk-weekday').textContent=weekday.format(date);
  const weekdayShort=['SUN','MON','TUE','WED','THU','FRI','SAT'][date.getUTCDay()];
  $('desk-weekday').append(node('span',' / '+weekdayShort,'phone-detail'));
  renderDailyTasks(tasks);
  renderPhoneWeek(tasks,date);
  const columns=$('desk-columns');columns.replaceChildren();
  for(const day of [boardStart,addDays(boardStart,1)]) {
    const col=node('section',null,'board-day'+(day===selectedDay?' is-selected':''));
    const head=node('div',null,'column-heading');
    const title=button(day===todayKey()?'今天':day===addDays(todayKey(),1)?'明天':weekday.format(calendarDate(day)),()=>{
      selectedDay=day;setDailyView(false);render();
    },'');
    title.setAttribute('aria-pressed',String(selectedDay===day));title.title='查看当天时间轴';
    title.append(node('small',shortDate(day)));
    const add=button('＋',()=>addOnDay(day),'add-day');add.setAttribute('aria-label','为 '+day+' 新建安排');
    head.append(title,add);col.append(head);
    const entries=entriesOn(tasks,day);
    const {total,completed,percent}=deskDayProgress(tasks,day);
    if(total) {
      const summary=node('div',null,'day-progress');
      const meter=node('progress');
      meter.max=100;meter.value=percent;meter.setAttribute('aria-label',shortDate(day)+'完成进度');
      summary.append(node('span',percent+'% · 已完成 '+completed+' / '+total),meter);
      col.append(summary);
    }
    for(const {t,label,time} of entries) col.append(workCard(t,t.type==='deadline' && label!=='开放'?'截止':label,time));
    if(!entries.length) col.append(node('p','当天暂无安排','empty'));
    columns.append(col);
  }
  const weekEnd=addDays(selectedDay,7);
  const scope=$('queue-scope').value;
  const queue=tasks.filter(t=>canScheduleStudy(t) && !tasks.some(block=>block.studyFor===t.id && !done.has(block.id)) &&
    (scope==='all' || (scope==='undated'?!t.date:t.date && t.date<=weekEnd)));
  $('desk-queue').replaceChildren(...queue.map(t=>workCard(t,'','',true)));
  if(!queue.length) $('desk-queue').append(node('p','这个范围内没有待安排的任务。','empty'));
  timelineDay(tasks);
}
for (const id of deskProfile.pins) {
  const p=projectsById.get(id);
  const btn=button('',()=>openProject(p),'');
  btn.title=p.name;
  btn.append(node('span',p.name,'pin-label'));
  $('desk-pins').append(btn);
}
for (const name of ['GitHub','Overleaf','Google Scholar']) {
  const tool=tools.find(t=>t.name===name);
  const a=link(tool.name,tool.url);a.className='';a.textContent=name;a.append(node('span','↗'));$('desk-tools').append(a);
}
function renderOverview(tasks) {
  renderHomePlatforms();
  const today=todayKey();
  const week=teachingWeek(today);
  const date=calendarDate(today);
  $('overview-date').textContent=date.getUTCFullYear()+' 年'+(week?' · 教学第 '+week+' 周':'');
  $('overview-day').textContent=(date.getUTCMonth()+1)+'月'+date.getUTCDate()+'日';
  $('overview-weekday').textContent=weekday.format(date);

  const entries=entriesOn(tasks,today);
  const progress=deskDayProgress(tasks,today);
  const current=nowTime();
  const nextEntry=entries.find(({t,time})=>time && time>=current && !done.has(t.id));
  const todayRows=entries.map(({t,label,time})=>{
    const row=button('',()=>showTask(t),'overview-item'+(done.has(t.id)?' is-done':''));
    const body=node('span',null,'overview-item-body');
    const status=done.has(t.id)?'已完成':label==='交付'?'截止':label;
    body.append(node('strong',t.title),node('small',owner(t)+' · '+status));
    if(t===nextEntry?.t && time===nextEntry.time && label===nextEntry.label) {
      row.classList.add('is-next');
      body.lastChild.append(' · 下一项');
    }
    row.append(node('span',time || '待定','overview-time'),body,node('span','›','arrow'));
    return row;
  });
  $('overview-today').replaceChildren(...todayRows);
  if(!entries.length) $('overview-today').append(node('p','今天暂无安排。','empty'));

  const end=addDays(today,6);
  const assignments=tasks.filter(t=>t.type==='deadline' && t.date && !done.has(t.id));
  const upcoming=assignments.filter(t=>t.date>=today && t.date<=end);
  const earlier=assignments.filter(t=>t.date<today);
  $('overview-summary').textContent='今日 '+progress.total+' 项安排 · 已完成 '+progress.percent+'%';
  const due=$('overview-due');
  const expanded=due.querySelector('details')?.open;
  due.replaceChildren(...upcoming.map(taskRow));
  if(!upcoming.length) due.append(node('p','未来 7 天没有待交作业。','empty'));
  if(earlier.length) {
    const past=node('details');
    past.open=Boolean(expanded);
    past.append(node('summary','此前逾期 · '+earlier.length+' 份'),...earlier.reverse().map(taskRow));
    due.append(past);
  }
  const monday=addDays(today,-((date.getUTCDay()+6)%7));
  const days=Array.from({length:7},(_,i)=>{
    const key=addDays(monday,i);
    const count=new Set(entriesOn(tasks,key).map(entry=>entry.t.id)).size;
    const link=node('a',null,'overview-week-day');
    link.href='#desk/'+key;
    if(key===today) link.setAttribute('aria-current','date');
    link.setAttribute('aria-label',key+'，'+count+' 项安排，打开每日计划');
    link.append(node('small','周'+'一二三四五六日'[i]),node('strong',String(calendarDate(key).getUTCDate())),node('span',count?count+' 项':'空闲'));
    return link;
  });
  $('overview-week').replaceChildren(...days);
}
$('overview-new').onclick=()=>addOnDay(todayKey());
$('overview-plan').onclick=()=>moveBoard(todayKey());
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden && !$('overview').hidden) renderOverview(list());
});
$('desk-new').onclick=()=>addOnDay(selectedDay);
function moveBoard(day) {boardStart=day;selectedDay=day;$('desk-message').textContent='';render();}
$('desk-prev').onclick=()=>moveBoard(addDays(selectedDay,-1));
$('desk-next').onclick=()=>moveBoard(addDays(selectedDay,1));
$('desk-today').onclick=()=>moveBoard(todayKey());
$('queue-scope').onchange=()=>renderWorkspace(list());
route();render();
