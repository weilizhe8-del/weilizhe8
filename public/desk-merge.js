export const emptyDesk = { plans: [], done: [], notes: [], links: [], requirements: [], projectNotes: [], synced: false };

// Keep a task and its dependent notes, completion flag and links together, including on deletion.
function entries(data) {
  const records = new Map();
  const task = id => {
    const key = 'task:' + id;
    if (!records.has(key)) records.set(key, {});
    return records.get(key);
  };
  for (const plan of data.plans) {
    if (!plan.submissionChecks) { task(plan.id).plan = plan; continue; }
    task(plan.id).plan = {...plan, submissionChecks: {mips:false, oop:false}};
    for (const course of ['mips','oop']) {
      if (plan.submissionChecks[course]) records.set(course + ':' + plan.id, true);
    }
  }
  for (const id of data.done) if (!task(id).plan?.submissionChecks) task(id).done = true;
  for (const field of ['notes', 'links', 'requirements']) {
    for (const [id, value] of data[field]) task(id)[field] = value;
  }
  for (const [id, value] of Object.entries(data.timeChanges || {})) task(id).slot = value;
  for (const [id, note] of data.projectNotes) records.set('project:' + id, note);
  for (const id of data.endedCourses || []) records.set('ended:' + id, true);
  for (const site of data.bookmarks || []) records.set('site:' + site.url, site);
  for (const url of data.hiddenSites || []) records.set('hidden:' + url, true);
  if (data.shelfOrder?.length) records.set('shelfOrder', data.shelfOrder);
  if (data.homePlatforms) records.set('home', data.homePlatforms);
  if (data.synced) records.set('examples', true);
  return records;
}

export function sameValue(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function mergeDesk(base, local, remote, preference) {
  const original = entries(base), mine = entries(local), theirs = entries(remote);
  const result = structuredClone(emptyDesk);
  const checked = new Set();
  const conflicts = [];
  for (const key of new Set([...theirs.keys(), ...mine.keys(), ...original.keys()])) {
    const old = original.get(key), here = mine.get(key), there = theirs.get(key);
    let value = there;
    if (!sameValue(here, old) && !sameValue(here, there)) {
      if (!sameValue(there, old)) conflicts.push(key);
      if (sameValue(there, old) || preference === 'local') value = here;
    }
    if (value === undefined) continue;
    if (key.startsWith('task:')) {
      const id = key.slice(5);
      if (value.plan) result.plans.push(value.plan);
      if (value.done) result.done.push(id);
      for (const field of ['notes', 'links', 'requirements']) {
        if (value[field] !== undefined) result[field].push([id, value[field]]);
      }
      if (value.slot) (result.timeChanges ??= {})[id] = value.slot;
    } else if (key.startsWith('mips:') || key.startsWith('oop:')) checked.add(key);
    else if (key.startsWith('project:')) result.projectNotes.push([key.slice(8), value]);
    else if (key.startsWith('ended:')) (result.endedCourses ??= []).push(key.slice(6));
    else if (key.startsWith('site:')) (result.bookmarks ??= []).push(value);
    else if (key.startsWith('hidden:')) (result.hiddenSites ??= []).push(key.slice(7));
    else if (key === 'shelfOrder') result.shelfOrder = value;
    else if (key === 'home') result.homePlatforms = value;
    else if (key === 'examples') result.synced = true;
  }
  for (const plan of result.plans) if (plan.submissionChecks) {
    plan.submissionChecks = {mips: checked.has('mips:' + plan.id), oop: checked.has('oop:' + plan.id)};
    if (plan.submissionChecks.mips && plan.submissionChecks.oop) result.done.push(plan.id);
  }
  return { data: result, conflicts };
}
