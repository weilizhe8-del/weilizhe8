'use strict';

(() => {
  const todoPage = $('todos');
  const reviewPage = $('review');
  if (!todoPage || !reviewPage) return;

  const labels = ['一', '二', '三', '四', '五', '六', '日'];
  const habitPrefix = 'student-desk:habit:';
  let inbox = false;
  let reviewDay;
  let reviewAnchor;

  function entriesForDay(tasks, day) {
    return [...new Map(entriesOn(tasks, day).map(entry => [entry.t.id, entry])).values()];
  }

  function writeProgress(scope, { total, completed, percent }) {
    $('phone-' + scope + '-percent').textContent = percent + '%';
    $('phone-' + scope + '-progress').value = percent;
    $('phone-' + scope + '-fraction').textContent = total ? '已完成 ' + completed + ' / ' + total : '暂无安排';
  }

  function rowFor({ t, time, label }, readOnly = false) {
    const finished = done.has(t.id);
    const row = node('li', null, 'ht-row' + (finished ? ' is-done' : ''));
    if (readOnly) {
      const mark = node('span', finished ? '✓' : '○', 'ht-mark');
      mark.setAttribute('aria-label', finished ? '已完成' : '未完成');
      row.append(mark);
    } else if (t.submissionChecks) {
      const open = button(finished ? '✓' : '↗', () => showTask(t), 'ht-inspect');
      open.setAttribute('aria-label', '打开作业核查，' + submissionProgress(t));
      row.append(open);
    } else {
      const check = node('input', null, 'ht-check');
      check.type = 'checkbox';
      check.checked = finished;
      check.dataset.taskId = t.id;
      check.setAttribute('aria-label', (t.type === 'deadline' ? '手动标记已提交：' : '标记已完成：') + t.title);
      check.onchange = () => {
        const saved = toggleTaskDone(t);
        $('phone-todos-list').querySelector('[data-task-id="' + CSS.escape(t.id) + '"]')?.focus({ preventScroll:true });
        $('phone-todos-status').textContent = saved ? '' : '未能写入存储，此次修改仅在当前页面有效。';
      };
      row.append(check);
    }
    const title = button('', () => showTask(t), 'ht-item');
    title.append(node('span', t.title, 'ht-item-name'));
    const meta = t.submissionChecks ? submissionProgress(t) : [t.kind || label || kind[t.type], owner(t)].filter(Boolean).join(' · ');
    title.append(node('small', meta, 'ht-item-meta'));
    row.append(title);
    if (time) row.append(node('time', time, 'ht-time'));
    return row;
  }

  function renderList(target, entries, emptyText, readOnly = false) {
    target.replaceChildren(...entries.map(entry => rowFor(entry, readOnly)));
    if (!entries.length) target.append(node('li', emptyText, 'ht-empty'));
  }

  function updateHabits(day) {
    for (const control of $('phone-habits').querySelectorAll('[data-habit]')) {
      try {
        const stored = localStorage.getItem(habitPrefix + day + ':' + control.dataset.habit);
        control.setAttribute('aria-pressed', String(stored === '1'));
      } catch {
        control.setAttribute('aria-pressed', 'false');
      }
    }
  }

  function renderTodos(tasks) {
    const day = selectedDay;
    const dayWord = day === todayKey() ? '今日' : '当日';
    const entries = inbox
      ? tasks.filter(t => !t.date).map(t => ({ t }))
      : entriesForDay(tasks, day);
    const progress = inbox ? null : window.deskDayProgress(tasks, day);
    const finished = inbox ? entries.filter(({ t }) => done.has(t.id)).length : progress.completed;
    const inboxProgress = { total:entries.length, completed:finished, percent:entries.length ? Math.round(100 * finished / entries.length) : 0 };
    $('phone-todos-date').textContent = inbox ? '尚未定日期的事项' : day.replaceAll('-', '.') + ' · ' + weekday.format(calendarDate(day));
    $('phone-todos-day').textContent = dayWord;
    $('phone-todos-day').setAttribute('aria-pressed', String(!inbox));
    $('phone-todos-inbox').setAttribute('aria-pressed', String(inbox));
    $('phone-todos-progress-title').textContent = inbox ? '收集箱进度' : dayWord + '进度';
    writeProgress('todos', progress || inboxProgress);
    $('phone-habits').hidden = inbox;
    if (!inbox) updateHabits(day);
    $('phone-todos-list-title').textContent = inbox ? '收集箱' : dayWord + '待办';
    $('phone-todos-list-meta').textContent = entries.length ? '剩余 ' + (entries.length - finished) + ' 项' : '';
    $('phone-todos-input').placeholder = inbox ? '记下待安排的事…' : '快速添加待办…';
    renderList($('phone-todos-list'), entries, inbox ? '收集箱是空的。' : '这天还没有待办。');
  }

  function chooseInbox(value) {
    inbox = value;
    $('phone-todos-status').textContent = '';
    renderTodos(list());
  }
  $('phone-todos-day').onclick = () => chooseInbox(false);
  $('phone-todos-inbox').onclick = () => chooseInbox(true);
  $('phone-todos-input').oninput = event => event.target.setCustomValidity('');
  $('phone-todos-add').onsubmit = event => {
    event.preventDefault();
    const input = $('phone-todos-input');
    const title = input.value.trim();
    if (!title) {
      input.setCustomValidity('请填写待办名称。');
      input.reportValidity();
      return;
    }
    const item = {
      id:'plan-' + (crypto.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2)),
      title, type:'plan', date:inbox ? null : selectedDay, time:'', courses:[], project:'', source:'', brief:''
    };
    const data = personalData();
    data.plans = [...data.plans, item];
    try {
      installPersonalData(data);
    } catch (error) {
      $('phone-todos-status').textContent = '添加失败。' + error.message;
      return;
    }
    input.value = '';
    render();
    $('phone-todos-status').textContent = inbox ? '已添加到收集箱。' : '已添加到 ' + shortDate(item.date) + ' 的待办。';
  };
  $('phone-habits').onclick = event => {
    const control = event.target.closest('[data-habit]');
    if (!control) return;
    const key = habitPrefix + selectedDay + ':' + control.dataset.habit;
    try {
      if (control.getAttribute('aria-pressed') === 'true') localStorage.removeItem(key);
      else localStorage.setItem(key, '1');
      updateHabits(selectedDay);
    } catch {
      $('phone-todos-status').textContent = '浏览器未能保存这次习惯打卡。';
    }
  };
  window.addEventListener('storage', event => {
    if (!todoPage.hidden && (!event.key || event.key.startsWith(habitPrefix))) updateHabits(selectedDay);
  });

  function focusStats(day) {
    return window.deskFocusStats?.(day) || { minutes:0, rounds:0 };
  }

  function focusTime(minutes) {
    if (minutes < 60) return minutes + ' 分钟';
    return Math.floor(minutes / 60) + ' 小时' + (minutes % 60 ? ' ' + minutes % 60 + ' 分钟' : '');
  }

  function renderReview(tasks) {
    if (reviewAnchor !== selectedDay) {
      reviewDay = selectedDay;
      reviewAnchor = selectedDay;
    }
    const monday = addDays(reviewDay, -((calendarDate(reviewDay).getUTCDay() + 6) % 7));
    const sunday = addDays(monday, 6);
    const today = todayKey();
    $('phone-review-date').textContent = monday.replaceAll('-', '.') + ' — ' + sunday.replaceAll('-', '.');
    $('phone-review-this-week').disabled = reviewDay === today;
    const weekIds = new Set();
    let minutes = 0;
    let rounds = 0;
    const week = $('phone-review-week');
    week.replaceChildren();
    for (let i = 0; i < 7; i++) {
      const day = addDays(monday, i);
      const progress = window.deskDayProgress(tasks, day);
      for (const { t } of entriesForDay(tasks, day)) weekIds.add(t.id);
      const stats = focusStats(day);
      minutes += stats.minutes;
      rounds += stats.rounds;
      const b = button('', () => {
        reviewDay = day;
        renderReview(list());
        week.querySelector('[aria-pressed="true"]')?.focus({ preventScroll:true });
      }, 'ht-week-day');
      b.setAttribute('aria-pressed', String(day === reviewDay));
      if (day === today) b.setAttribute('aria-current', 'date');
      b.setAttribute('aria-label', day + '，' + (progress.total ? '完成 ' + progress.percent + '%' : '无安排'));
      b.append(node('small', labels[i]), node('strong', day.slice(-2)), node('span', progress.total ? progress.percent + '%' : '—'));
      week.append(b);
    }
    const total = weekIds.size;
    const completed = [...weekIds].filter(id => done.has(id)).length;
    writeProgress('review', { total, completed, percent: total ? Math.round(100 * completed / total) : 0 });
    $('phone-review-focus').textContent = focusTime(minutes);
    $('phone-review-rounds').textContent = rounds + ' 轮';
    const entries = entriesForDay(tasks, reviewDay);
    const stats = focusStats(reviewDay);
    $('phone-review-detail-title').textContent = shortDate(reviewDay) + ' · ' + weekday.format(calendarDate(reviewDay));
    $('phone-review-schedule').href = '#desk/' + reviewDay;
    $('phone-review-detail-stats').textContent = '专注 ' + focusTime(stats.minutes) + ' · 完成 ' + stats.rounds + ' 轮番茄';
    renderList($('phone-review-list'), entries, '当天暂无安排记录。', true);
  }
  $('phone-review-prev').onclick = () => { reviewDay = addDays(reviewDay, -7); renderReview(list()); };
  $('phone-review-next').onclick = () => { reviewDay = addDays(reviewDay, 7); renderReview(list()); };
  $('phone-review-this-week').onclick = () => { reviewDay = todayKey(); renderReview(list()); };
  window.addEventListener('desk-focus-updated', () => { if (!reviewPage.hidden) renderReview(list()); });
  window.renderMobileTasks = tasks => {
    if (!todoPage.hidden) renderTodos(tasks);
    if (!reviewPage.hidden) renderReview(tasks);
  };
  if (window.deskDayProgress) window.renderMobileTasks(list());
})();
