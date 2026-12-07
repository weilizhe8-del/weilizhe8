(() => {
  const clocks = [...document.querySelectorAll('[data-focus-clock]')];
  if (!clocks.length) return;

  const mobile = document.getElementById('focus');
  const key = 'kejian.focus-clock.v1';
  const minute = 60000;
  const validMinutes = (value, max, fallback) => Number.isInteger(value) && value >= 1 && value <= max ? value : fallback;
  const duration = mode => state.durations[mode] * minute;
  function freshRound() {
    state.length = duration(state.mode);
    state.remaining = state.length;
  }
  const shanghaiDay = stamp => new Date(stamp + 8 * 60 * minute).toISOString().slice(0, 10);
  const find = selector => mobile?.querySelector(selector);
  const text = (el, value) => { if (el && el.textContent !== String(value)) el.textContent = value; };
  let lastRaw;
  let state;
  let timer;
  let tasks = [];
  let activityKey = '';
  let taskDay;

  // Keep the original remaining/end fields readable across versions.
  function read() {
    let raw;
    try { raw = localStorage.getItem(key); } catch { if (state) return; }
    if (state && raw === lastRaw) return;
    lastRaw = raw;
    let data;
    try { data = JSON.parse(raw); } catch { /* An empty or invalid record starts a new clock. */ }
    const mode = data?.mode === 'break' ? 'break' : 'focus';
    const durations = {focus:validMinutes(data?.durations?.focus, 180, 25), break:validMinutes(data?.durations?.break, 60, 5)};
    const length = validMinutes(data?.length / minute, mode === 'break' ? 60 : 180, durations[mode]) * minute;
    const remaining = Number.isFinite(data?.remaining) ? Math.max(0, Math.min(data.remaining, length)) : length;
    const end = Number.isSafeInteger(data?.end) && data.end > 0 && data.end <= Date.now() + length ? data.end : 0;
    state = { mode, durations, length, remaining, end, history: data?.history || {}, taskId: data?.taskId || '', strict: data?.strict === true };
  }
  function save() {
    try {
      const raw = JSON.stringify(state);
      localStorage.setItem(key, raw);
      lastRaw = raw;
    } catch { /* Continue on this device in memory when storage is unavailable. */ }
  }
  const left = now => state.end ? Math.max(0, Math.min(state.remaining, state.end - now)) : state.remaining;

  // A live segment starts when this clock was resumed. Split it at Shanghai midnight.
  function spentOn(day, now) {
    if (!state.end || state.mode !== 'focus') return 0;
    const midnight = Date.parse(day + 'T00:00:00+08:00');
    const from = Math.max(midnight, state.end - state.remaining);
    const until = Math.min(midnight + 86400000, state.end, now);
    return Math.max(0, until - from);
  }
  function stats(day, now = Date.now()) {
    const record = state.history[day];
    const finished = state.mode === 'focus' && state.end && now >= state.end && shanghaiDay(state.end) === day;
    return { minutes: Math.floor(((record?.ms || 0) + spentOn(day, now)) / minute), rounds: (record?.rounds || 0) + Number(Boolean(finished)) };
  }
  window.deskFocusStats = stats;

  function stop(now) {
    if (!state.end) return;
    if (state.mode === 'focus') {
      const until = Math.min(now, state.end);
      const finishDay = shanghaiDay(until);
      const days = new Set([shanghaiDay(state.end - state.remaining), finishDay]);
      for (const day of days) {
        const ms = spentOn(day, now);
        const round = now >= state.end && day === finishDay;
        if (!ms && !round) continue;
        const old = state.history[day];
        state.history[day] = { ms: (old?.ms || 0) + ms, rounds: (old?.rounds || 0) + Number(round) };
      }
    }
    state.remaining = left(now);
    state.end = 0;
  }
  function sync() {
    read();
    const now = Date.now();
    if (state.end && now >= state.end) { stop(now); save(); }
  }
  function change(action) {
    sync();
    action(Date.now());
    save();
    draw();
  }
  function canInterrupt() {
    return !state.strict || !state.end || window.confirm('严格模式已开启。要中断本轮计时吗？');
  }

  function updateTaskOptions(day) {
    if (!mobile) return;
    taskDay = day;
    const select = find('#mf-task-select');
    const onDay = task => task.date === day || task.openDate === day;
    const today = tasks.filter(onDay);
    const other = tasks.filter(task => !onDay(task) && (task.id === state.taskId ||
      ((!task.date || task.date > day) && !done.has(task.id))));
    const choices = [...today, ...other];
    select.replaceChildren(new Option('自由专注', ''));
    for (const [label, groupTasks] of [['今日安排', today], ['其他待办', other]]) {
      if (!groupTasks.length) continue;
      const group = document.createElement('optgroup');
      group.label = label;
      for (const task of groupTasks) group.append(new Option(task.title, task.id));
      select.append(group);
    }
    const task = choices.find(item => item.id === state.taskId);
    select.value = task?.id || '';
    text(find('#mf-task-title'), task?.title || '自由专注');
    const time = task?.time ? [task.time, task.endTime].filter(Boolean).join('–') : '';
    text(find('#mf-task-time'), task ? [task.date && task.date !== day ? task.date : '', time].filter(Boolean).join(' ') : '');
    const switcher = find('.mf-switch');
    switcher.style.visibility = choices.length ? '' : 'hidden';
    select.disabled = !choices.length;
  }
  window.renderMobileFocus = function (items) {
    tasks = Array.isArray(items) ? items : [];
    if (mobile) {
      updateTaskOptions(shanghaiDay(Date.now()));
      draw();
    }
  };

  function hint(value) {
    const el = find('#mf-hint');
    if (!el) return;
    el.hidden = !value;
    text(el, value);
  }
  function draw() {
    clearTimeout(timer);
    sync();
    const now = Date.now();
    const day = shanghaiDay(now);
    const ms = left(now);
    const length = state.length;
    const rest = state.mode === 'break';
    const mode = rest ? '短休' : '专注';
    const seconds = Math.ceil(ms / 1000);
    const countdown = [Math.floor(seconds / 60), seconds % 60].map(part => String(part).padStart(2, '0')).join(':');
    const status = state.end ? mode + '中' : !ms ? '本轮已完成' : ms === length ? '准备' + mode : '已暂停';
    for (const clock of clocks) {
      clock.style.setProperty('--focus-arc', ms / length * 360 + 'deg');
      text(clock.querySelector('.focus-time'), countdown);
      text(clock.querySelector('.focus-status'), status);
      text(clock.querySelector('[data-focus-toggle]'), state.end ? '暂停' : !ms ? '再来一轮' : ms === length ? '开始' + mode : '继续');
      clock.querySelector('[data-focus-reset]').disabled = !state.end && ms === length;
      for (const button of clock.querySelectorAll('[data-focus-mode]')) button.setAttribute('aria-pressed', String(button.dataset.focusMode === state.mode));
    }
    const totals = stats(day, now);
    if (mobile) {
      if (day !== taskDay) updateTaskOptions(day);
      const rounds = totals.rounds;
      const session = rest ? '短暂休息' : '第 ' + String(Math.max(1, rounds + (ms ? 1 : 0))).padStart(2, '0') + ' 轮';
      text(find('#mf-session'), (rest ? 'BREAK' : 'FOCUS') + ' · ' + session);
      text(find('#mf-length'), length / minute + ' 分钟');
      text(find('#mf-rounds'), rounds);
      text(find('#mf-minutes'), totals.minutes >= 60 ? (totals.minutes / 60).toFixed(1) : totals.minutes);
      text(find('#mf-unit'), totals.minutes >= 60 ? ' 小时' : ' 分钟');
      const percent = window.deskDayProgress?.(tasks, day)?.percent || 0;
      text(find('#mf-percent'), percent + '%');
      find('#mf-meter').value = percent;
      find('#mf-strict').setAttribute('aria-pressed', String(state.strict));
      text(find('#mf-strict'), '严格模式 · ' + (state.strict ? '开' : '关'));
    }
    const current = [day, totals.minutes, totals.rounds].join('/');
    if (current !== activityKey) {
      activityKey = current;
      window.dispatchEvent(new Event('desk-focus-updated'));
    }
    if (state.end) {
      if (!document.hidden) timer = setTimeout(draw, (ms % 1000 || 1000) + 10);
    } else if (!document.hidden) {
      const nextDay = Date.parse(day + 'T00:00:00+08:00') + 86400000;
      timer = setTimeout(draw, nextDay - now + 10);
    }
  }

  for (const clock of clocks) {
    const settings = clock.querySelector('.focus-duration');
    const form = settings.querySelector('form');
    settings.ontoggle = () => {
      if (!settings.open) return;
      sync();
      for (const mode of ['focus','break']) form.elements.namedItem(mode).value = state.durations[mode];
      text(form.querySelector('[role=status]'), '');
    };
    form.onsubmit = event => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      change(() => {
        const idle = !state.end && state.remaining === state.length;
        state.durations = {focus:form.elements.namedItem('focus').valueAsNumber, break:form.elements.namedItem('break').valueAsNumber};
        if (idle) freshRound();
        text(form.querySelector('[role=status]'), idle ? '已保存。' : '已保存，下轮或重置后生效。');
      });
    };
    clock.querySelector('[data-focus-toggle]').onclick = () => change(now => {
      if (state.end) { if (canInterrupt()) stop(now); }
      else {
        if (!state.remaining) freshRound();
        state.end = now + state.remaining;
      }
    });
    clock.querySelector('[data-focus-reset]').onclick = () => change(now => {
      if (!canInterrupt()) return;
      stop(now);
      freshRound();
    });
    for (const button of clock.querySelectorAll('[data-focus-mode]')) {
      button.onclick = () => change(now => {
        if (state.mode === button.dataset.focusMode || !canInterrupt()) return;
        stop(now);
        state.mode = button.dataset.focusMode;
        freshRound();
      });
    }
  }
  if (mobile) {
    find('#mf-strict').onclick = () => change(() => {
      state.strict = !state.strict;
      hint(state.strict ? '中断本轮计时前会请你确认。' : '');
    });
    find('#mf-task-select').onchange = event => change(() => {
      state.taskId = event.target.value;
      updateTaskOptions(shanghaiDay(Date.now()));
    });
  }
  window.addEventListener('storage', event => {
    if (event.key !== key && event.key !== null) return;
    taskDay = undefined;
    draw();
  });
  document.addEventListener('visibilitychange', draw);
  window.addEventListener('pageshow', draw);
  read();
  if (typeof list === 'function') tasks = list();
  draw();
})();
