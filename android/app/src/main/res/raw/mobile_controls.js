(() => {
  'use strict';
  const workbenchPage = document.documentElement.classList.contains('kj-web');
  if ((!workbenchPage && location.origin !== 'https://weilizhe8.com') || location.pathname !== '/' ||
      document.getElementById('kj-app-nav')) return;
  const desk = document.getElementById('desk');
  const columns = document.getElementById('desk-columns');
  const originalNav = document.querySelector('.top nav');
  const toolbar = desk?.querySelector('.board-toolbar');
  if (!toolbar || !columns || !originalNav || !document.getElementById('overview')) return;
  const routes = Array.from(originalNav.querySelectorAll('a[href^="#"]'));
  const daily = routes.find(link => link.hash === '#desk');
  const calendar = routes.find(link => link.hash === '#calendar');
  if (!daily || !calendar || typeof HTMLDialogElement === 'undefined') return;
  // The browser may have already scrolled #desk below the site's original header.
  const enteredAtHeading = location.hash === '#desk' && desk.getBoundingClientRect().top >= -48;

  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const phone = matchMedia('(max-width: 700px)');
  const modern = Boolean(document.getElementById('phone-week'));
  const nav = element('nav', 'kj-nav');
  nav.id = 'kj-app-nav';
  nav.setAttribute('aria-label', '工作台导航');
  const menu = element('dialog', 'kj-menu');
  menu.id = 'kj-sections';
  menu.setAttribute('aria-labelledby', 'kj-sections-title');
  const menuTitle = element('h2', '', '更多栏目');
  menuTitle.id = 'kj-sections-title';
  const close = element('button', '', '关闭');
  close.type = 'button';
  close.onclick = () => menu.close();
  const menuHead = element('div', 'kj-menu-head');
  menuHead.append(menuTitle, close);
  const links = element('nav', 'kj-menu-links');
  links.setAttribute('aria-label', '其他栏目');
  for (const link of routes.filter(link => link !== daily && (modern || link !== calendar))) {
    links.append(link.cloneNode(true));
  }
  if (modern) {
    const board = element('button', '', '双日看板');
    board.type = 'button';
    board.onclick = () => {
      menu.close();
      daily.click();
      document.getElementById('desk-board-view').click();
    };
    links.append(board);
  }
  links.addEventListener('click', event => {
    if (event.target.closest('a')) menu.close();
  });
  menu.append(menuHead, links);
  const more = element('button', 'kj-more');
  more.type = 'button';
  more.setAttribute('aria-controls', menu.id);
  more.setAttribute('aria-haspopup', 'dialog');
  more.setAttribute('aria-expanded', 'false');
  const dots = element('span', 'kj-more-icon');
  dots.setAttribute('aria-hidden', 'true');
  more.append(dots, document.createTextNode('更多'));
  more.onclick = () => {
    menu.showModal();
    more.setAttribute('aria-expanded', 'true');
  };
  menu.addEventListener('close', () => more.setAttribute('aria-expanded', 'false'));
  if (modern) {
    const appHead = element('div', 'kj-app-head');
    const brand = element('a', 'kj-app-brand');
    brand.href = '#overview';
    brand.setAttribute('aria-label', '课间工作台总览');
    brand.append(element('span', 'desk-mark'), document.createTextNode('课间 / DAILY'));
    appHead.append(brand, more);
    document.querySelector('main').before(appHead);
    const tabs = [
      ['desk','日程','M5 3.5h14a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5Zm-1 6h16'],
      ['focus','专注','M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Zm-6 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z'],
      ['todos','待办','M9 5h12M9 12h12M9 19h12M3 5h.5M3 12h.5M3 19h.5'],
      ['review','复盘','M20.6 15.5A9 9 0 1 1 8.5 3.4V15.5Z M12 2.8a9.3 9.3 0 0 1 9.2 9.2H12Z']
    ];
    for (const [id,label,shape] of tabs) {
      const tab = element('a', 'kj-tab');
      tab.href = '#' + id;
      const svgNS = 'http://www.w3.org/2000/svg';
      const icon = document.createElementNS(svgNS, 'svg');
      icon.setAttribute('viewBox','0 0 24 24');
      icon.setAttribute('aria-hidden','true');
      icon.setAttribute('focusable','false');
      const path = document.createElementNS(svgNS, 'path');
      path.setAttribute('d',shape);
      icon.append(path);
      tab.append(icon, element('span','',label));
      if (id === 'desk') tab.onclick = () => document.getElementById('desk-day-view').click();
      nav.append(tab);
    }
    nav.classList.add('kj-four-tabs');
  } else {
    nav.append(daily.cloneNode(true), calendar.cloneNode(true), more);
  }
  document.body.append(nav, menu);

  const date = element('span', 'kj-board-date');
  toolbar.prepend(date);
  const aliases = {
    '面向对象程序设计': 'OOP', '数字逻辑': '数逻', '计算机科学导论': '计导',
    '离散数学': '离散', '概率论与数理统计': '概率', '数据结构': '数据结构'
  };
  function shorterText(node, label) {
    if (node.textContent === label) return;
    const original = element('span', 'kj-original', node.textContent);
    node.replaceChildren(original, element('span', 'kj-short', label));
  }
  function decorateBoard() {
    date.textContent = document.getElementById('timeline-day')?.textContent || '';
    for (const card of columns.querySelectorAll('.work-card:not([data-kj-row])')) {
      const owner = card.querySelector('.owner');
      const title = card.querySelector('.work-open');
      const meta = card.querySelector('.task-meta');
      if (!owner || !title || !meta) continue;
      card.dataset.kjRow = 'true';
      if (!card.querySelector('.task-check')) card.classList.add('kj-no-check');
      const fullOwner = owner.textContent;
      const study = fullOwner.match(/^(.+) · [^·]*期末复习计划$/u);
      if (study) {
        const course = study[1];
        const parts = title.textContent.split(' · ');
        const minutes = parts.length > 1 && /^\d+(?:\s*[-–—~至]\s*\d+)?\s*分钟$/u.test(parts[parts.length - 1])
          ? parts.pop() : '';
        if (parts.length > 1 && (parts[0] === course || parts[0] === aliases[course])) parts.shift();
        shorterText(title, parts.join(' · '));
        shorterText(owner, [course, minutes].filter(Boolean).join(' · '));
      } else if (fullOwner === '个人安排 · 个人安排') {
        shorterText(owner, '个人安排');
      }
      if (meta.children.length === 1 && meta.firstElementChild.matches('.task-badge.plan') &&
          meta.textContent.trim() === '计划') meta.classList.add('kj-plain-plan');
    }
  }
  function fold(selector, text, key) {
    const panel = desk.querySelector(selector);
    if (!panel) return;
    if (!panel.id) panel.id = key;
    const button = element('button', 'kj-fold', text);
    button.type = 'button';
    button.setAttribute('aria-controls', panel.id);
    button.setAttribute('aria-expanded', 'false');
    panel.classList.add('kj-folded');
    button.onclick = () => {
      const collapsed = panel.classList.toggle('kj-folded');
      button.setAttribute('aria-expanded', String(!collapsed));
    };
    panel.before(button);
  }
  fold('.desk-agenda', '日程时间轴', 'kj-timeline');
  fold('.desk-backlog', '待安排', 'kj-backlog');
  function routeChanged() {
    const section = location.hash.split('/')[0];
    const current = modern
      ? '#' + (document.querySelector('main > section:not([hidden])')?.id || 'desk')
      : routes.find(link => link.hash === section)?.hash || '#overview';
    for (const link of [...nav.querySelectorAll('a'), ...links.querySelectorAll('a')]) {
      if (link.hash === current) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    more.classList.toggle('kj-current', modern
      ? !['#desk','#focus','#todos','#review'].includes(current)
      : current !== '#desk' && current !== '#calendar');
    if (menu.open) menu.close();
  }
  function sizeChanged() {
    if (!phone.matches && menu.open) menu.close();
    if (phone.matches) decorateBoard();
    if (modern) routeChanged();
  }
  new MutationObserver(() => { if (phone.matches) decorateBoard(); })
    .observe(columns, {childList: true});
  window.addEventListener('hashchange', routeChanged);
  if (modern) {
    window.addEventListener('hashchange', () => {
      if (phone.matches) window.scrollTo({top:0,behavior:'instant'});
    });
  }
  if (phone.addEventListener) phone.addEventListener('change', sizeChanged);
  else phone.addListener(sizeChanged);
  routeChanged();
  sizeChanged();
  document.documentElement.classList.add('kj-phone');
  if (enteredAtHeading && phone.matches) {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (location.hash === '#desk' && phone.matches && !document.querySelector('dialog[open]')) {
        window.scrollTo(0, 0);
      }
    }));
  }
})();
