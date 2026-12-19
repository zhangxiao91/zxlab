const byId = key => document.getElementById(key);
const labels = { operational: 'Operational', degraded: 'Degraded', offline: 'Offline', unknown: 'Unknown' };
const text = (id, value) => { byId(id).textContent = value ?? '—'; };
const timestamp = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' });

function time(id, value) {
  const tag = byId(id);
  if (!value || !Number.isFinite(Date.parse(value))) {
    tag.removeAttribute('datetime');
    tag.textContent = '—';
    return;
  }
  tag.dateTime = value;
  tag.textContent = timestamp.format(new Date(value));
}

function render(data) {
  byId('indicator').dataset.state = data.status;
  text('state', labels[data.status]);
  text('headline', data.stale ? 'Observations are stale.' : 'Latest public report.');
  text('freshness', data.stale ? 'These figures describe the last observations. Current service health is unknown.' : 'Service health reflects the most recent observations.');
  time('generated', data.generatedAt);
  time('runtime-time', data.runtime.observedAt);
  time('memory-time', data.memory.observedAt);
  text('runtime-state', labels[data.runtime.status]);
  text('memory-state', labels[data.memory.status]);
  text('runtime-count', data.runtime.operational != null && data.runtime.total != null ? data.runtime.operational + ' / ' + data.runtime.total : null);
  text('active', data.memory.active);
  text('proposed', data.memory.proposed);
}

async function refresh() {
  const button = byId('refresh');
  button.disabled = true;
  try {
    const response = await fetch('/api/public/status', { credentials: 'omit', cache: 'no-cache' });
    if (!response.ok) throw new Error();
    render(await response.json());
  } catch {
    byId('indicator').dataset.state = 'unknown';
    text('state', 'Unknown');
    text('headline', 'Source unavailable.');
    text('freshness', 'The latest report could not be read. Refresh to try again.');
    for (const id of ['runtime-state','memory-state','runtime-count','active','proposed']) text(id, null);
    for (const id of ['generated','runtime-time','memory-time']) time(id, null);
  } finally {
    button.disabled = false;
  }
}
byId('refresh').addEventListener('click', refresh);
refresh();
