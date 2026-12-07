'use strict';

// Share the main calendar's Shanghai date keys and the planner's selected day.
(() => {
  const toggle = $('rail-toggle');
  const preference = 'kejian.sidebar.collapsed';
  function setCollapsed(collapsed) {
    document.documentElement.classList.toggle('rail-collapsed', collapsed);
    toggle.setAttribute('aria-expanded', String(!collapsed));
    toggle.title = collapsed ? '展开侧边栏' : '收起侧边栏';
    toggle.setAttribute('aria-label', toggle.title);
  }
  for (const link of document.querySelectorAll('.top nav a')) link.title = link.textContent.trim();
  try { setCollapsed(localStorage.getItem(preference) === '1'); } catch { setCollapsed(false); }
  toggle.onclick = () => {
    const collapsed = toggle.getAttribute('aria-expanded') === 'true';
    setCollapsed(collapsed);
    try { localStorage.setItem(preference, collapsed ? '1' : '0'); } catch {}
  };
  const grid = $('rail-days');
  const dayLabel = new Intl.DateTimeFormat('zh-CN', {dateStyle:'full', timeZone:'UTC'});
  let month = selectedDay.slice(0, 7);
  let lastSelection = selectedDay;
  let marked = new Map();
  let nextMidnight;

  function changeMonth(offset) {
    const date = calendarDate(month + '-01');
    date.setUTCMonth(date.getUTCMonth() + offset);
    if (date.getUTCFullYear() < 1 || date.getUTCFullYear() > 9999) return;
    month = dateKey(date).slice(0, 7);
    renderMonth();
  }

  function renderMonth(target = '') {
    const first = calendarDate(month + '-01');
    const last = new Date(first);
    last.setUTCMonth(last.getUTCMonth() + 1, 0);
    const today = todayKey();
    const previousFocus = grid.contains(document.activeElement) ? document.activeElement.dataset.date : '';
    const tabDate = [target, previousFocus, selectedDay, today].find(key => key?.startsWith(month + '-')) || month + '-01';
    const days = document.createDocumentFragment();

    $('rail-month-label').textContent = month.replace('-', '.');
    $('rail-prev').disabled = month === '0001-01';
    $('rail-next').disabled = month === '9999-12';
    for (let n = 1; n <= last.getUTCDate(); n++) {
      const key = month + '-' + String(n).padStart(2, '0');
      const count = marked.get(key)?.size || 0;
      const day = document.createElement('button');
      day.type = 'button';
      day.dataset.date = key;
      day.textContent = String(n);
      day.tabIndex = key === tabDate ? 0 : -1;
      if (n === 1) day.style.gridColumnStart = String((first.getUTCDay() + 6) % 7 + 1);
      if (count) day.classList.add('has-entries');
      if (key === today) day.setAttribute('aria-current', 'date');
      day.setAttribute('aria-pressed', String(key === selectedDay));
      const label = dayLabel.format(calendarDate(key)) + '，' + count + ' 项安排';
      day.setAttribute('aria-label', label);
      day.title = label;
      days.append(day);
    }
    grid.replaceChildren(days);
    if (target || previousFocus) grid.querySelector('[tabindex="0"]').focus({preventScroll:true});
  }

  function renderRail(tasks) {
    if (selectedDay !== lastSelection) {
      month = selectedDay.slice(0, 7);
      lastSelection = selectedDay;
    }
    marked = new Map();
    for (const task of tasks) {
      for (const day of [task.openDate, task.date]) {
        if (!day) continue;
        if (!marked.has(day)) marked.set(day, new Set());
        marked.get(day).add(task.id);
      }
    }
    renderMonth();

    const {total,completed,percent} = deskDayProgress(tasks,todayKey());
    $('rail-percent').textContent = percent + '%';
    $('rail-fraction').textContent = total ? '已完成 ' + completed + ' / ' + total : '今日暂无安排';
    $('rail-meter').value = percent;
    $('rail-meter').setAttribute('aria-valuetext', percent+'%，'+$('rail-fraction').textContent);
  }

  $('rail-prev').onclick = () => changeMonth(-1);
  $('rail-next').onclick = () => changeMonth(1);
  grid.onclick = event => {
    const day = event.target.closest('button[data-date]');
    if (!day) return;
    moveBoard(day.dataset.date);
    if (location.hash !== '#desk') location.hash = 'desk';
  };
  grid.onkeydown = event => {
    const key = event.target.dataset.date;
    if (!key) return;
    const weekday = (calendarDate(key).getUTCDay() + 6) % 7;
    const offsets = {ArrowLeft:-1, ArrowRight:1, ArrowUp:-7, ArrowDown:7, Home:-weekday, End:6-weekday};
    if (!Object.hasOwn(offsets, event.key)) return;
    event.preventDefault();
    const date = calendarDate(key);
    date.setUTCDate(date.getUTCDate() + offsets[event.key]);
    if (date.getUTCFullYear() < 1 || date.getUTCFullYear() > 9999) return;
    const target = dateKey(date);
    month = target.slice(0, 7);
    renderMonth(target);
  };
  function refreshToday() {
    clearTimeout(nextMidnight);
    renderRail(list());
    const tomorrow = addDays(todayKey(), 1);
    nextMidnight = setTimeout(refreshToday, Date.parse(tomorrow + 'T00:00:00+08:00') - Date.now() + 100);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshToday(); });
  window.renderDeskRail = renderRail;
  refreshToday();
})();
