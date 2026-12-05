(function readReviewTasks(alreadySynced) {
    if (location.origin !== 'https://weilizhe8.com' || location.pathname !== '/') return null;
    const status = document.getElementById('cloud-status');
    if (!status) return null;
    const syncMessage = status.textContent || '';
    if (syncMessage.includes('登录已过期')) return 'sign-in';
    if (!alreadySynced && !syncMessage.startsWith('账号已同步')) return null;
    if (typeof personalPlans === 'undefined' || !Array.isArray(personalPlans) ||
            typeof done === 'undefined' || !(done instanceof Set)) return null;

    function localDate(date) {
        const twoDigits = number => ('0' + number).slice(-2);
        return date.getFullYear() + '-' + twoDigits(date.getMonth() + 1) + '-' + twoDigits(date.getDate());
    }
    const today = new Date();
    const last = new Date(today);
    last.setDate(last.getDate() + 45);
    const from = localDate(today);
    const through = localDate(last);
    const tasks = [];
    for (const item of personalPlans) {
        if (!item || item.type !== 'plan' || typeof item.title !== 'string' ||
                typeof item.date !== 'string' || item.date < from || item.date > through) continue;
        if (!/^final-review-/.test(item.id || '') && !/期末复习计划$/.test(item.source || '')) continue;
        tasks.push({date: item.date, title: item.title.slice(0, 160), done: done.has(item.id)});
        if (tasks.length === 1500) break;
    }
    return {from, through, tasks};
})
