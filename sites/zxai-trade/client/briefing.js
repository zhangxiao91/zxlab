const byId = id => document.getElementById(id);
const categories = { 'ai-engineering': 'AI Engineering', markets: 'Markets', zxlab: 'zxlab' };
const statusNames = { ready: '已就绪', partial: '部分完成', generating: '生成中', failed: '生成失败' };
const qualityNames = { passed: '质量通过', degraded: '质量降级', unknown: '质量状态未知' };
const modeNames = { model: '模型综合', 'deterministic-fallback': '确定性降级', 'legacy-unknown': '生成方式未知' };

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function appendValue(root, label, value, terms) {
  const group = el('div');
  if (terms) group.append(el('dt', label), el('dd', value ?? '—'));
  else group.append(el('strong', value ?? '—'), el('p', label));
  root.append(group);
}

function story(item, index) {
  const lead = item.itemType === 'lead' || (index === 0 && !item.itemType);
  const card = el('article', null, 'signal-item signal-item--' + (lead ? 'lead' : 'brief'));
  card.dataset.category = item.category;
  const header = el('header', null, 'signal-item__header');
  const heading = el('div');
  heading.append(el('p', (lead ? '主报道' : '短讯') + ' · ' + (categories[item.category] || item.category)), el('h3', item.title));
  const score = el('div', null, 'signal-item__score');
  score.append(el('span', '重要 ' + (item.importance ?? '—')), el('span', '置信 ' + (item.confidence ?? '—')));
  header.append(heading, score);
  const body = el('div', null, 'signal-item__body');
  const lede = item.lede || item.summary;
  const nut = item.nutGraf || item.whatChanged;
  body.append(el('p', lede, 'signal-item__summary'));
  if (nut && nut !== lede) body.append(el('p', nut, 'signal-item__nutgraf'));
  if (item.keyFacts?.length) {
    const facts = el('ul', null, 'signal-item__facts');
    item.keyFacts.forEach(text => facts.append(el('li', text)));
    body.append(facts);
  }
  const analysis = el('div', null, 'signal-item__analysis');
  for (const [label, text] of [['背景', item.broaderContext], ['影响', item.implications || item.whyItMatters], ['另一面', item.counterpoint], ['接下来', item.watchNext || item.suggestedAction], ['对 zxlab', item.zxlabRelevance]]) {
    if (!text) continue;
    const part = el('div');
    part.append(el('h4', label), el('p', text));
    analysis.append(part);
  }
  analysis.hidden = !lead;
  body.append(analysis);
  const footer = el('footer', null, 'signal-item__footer');
  const sources = el('div', null, 'signal-sources');
  const links = el('div');
  links.setAttribute('data-source-track', '');
  for (const source of item.sources || []) {
    let url;
    try { url = new URL(source.url); } catch { continue; }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') continue;
    const anchor = el('a', (source.publisher || source.title || url.hostname) + ' ↗');
    anchor.href = url.href;
    anchor.target = '_blank';
    anchor.rel = 'noreferrer';
    links.append(anchor);
  }
  if (links.childElementCount) sources.append(el('span', '来源'), links);
  footer.append(sources);
  if (!lead && analysis.childElementCount) {
    const button = el('button', '展开分析', 'signal-analysis-toggle');
    button.type = 'button';
    button.setAttribute('aria-expanded', 'false');
    button.onclick = () => {
      analysis.hidden = !analysis.hidden;
      button.setAttribute('aria-expanded', String(!analysis.hidden));
      button.textContent = analysis.hidden ? '展开分析' : '收起分析';
    };
    footer.append(button);
  }
  card.append(header, body, footer);
  return card;
}

const filters = [...document.querySelectorAll('.signal-category-filter button')];
function filter(category) {
  let count = 0;
  for (const card of byId('stories').children) {
    card.hidden = category !== 'all' && card.dataset.category !== category;
    if (!card.hidden) count++;
  }
  filters.forEach(button => button.setAttribute('aria-pressed', String(button.value === category)));
  byId('visible').textContent = count ? count + ' 条可见' : '当前分类没有报道。';
}
filters.forEach(button => button.onclick = () => filter(button.value));

function render(issue) {
  byId('issue-title').textContent = issue.title;
  document.querySelector('.signal-kicker').lastChild.textContent = ' ZX Signal · ' + issue.date;
  byId('summary').textContent = issue.summary;
  const meta = byId('meta');
  meta.replaceChildren();
  const generated = new Date(issue.generatedAt);
  appendValue(meta, '生成', Number.isFinite(+generated) ? generated.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : null, true);
  appendValue(meta, '版本', issue.promptVersion, true);
  appendValue(meta, '状态', [statusNames[issue.status], qualityNames[issue.qualityStatus]].filter(Boolean).join(' · '), true);
  appendValue(meta, '数据', '真实候选 · ' + (modeNames[issue.generationMode] || '生成方式未知'), true);
  const counts = byId('counts');
  counts.replaceChildren();
  byId('counts-title').textContent = '本期收录 ' + issue.items.length + ' 条。';
  for (const [key, label] of [['fetched', '原始扫描'], ['deduplicated', '语义去重'], ['balanced', '均衡输入'], ['selected', '总编收录']]) appendValue(counts, label, issue.stats?.[key]);
  const stories = byId('stories');
  stories.replaceChildren(...issue.items.map(story));
  const lead = stories.querySelector('.signal-item--lead') || stories.firstElementChild;
  const brief = stories.querySelector('.signal-item--brief');
  if (lead) lead.id = 'lead-story';
  if (brief && brief !== lead) brief.id = 'briefs-start';
  const actions = document.querySelector('.signal-hero__actions');
  actions.hidden = !lead;
  actions.lastElementChild.hidden = !brief || brief === lead;
  actions.querySelectorAll('a').forEach(a => a.onclick = () => filter('all'));
  filter('all');
  const threads = byId('thread-list');
  threads.replaceChildren();
  for (const thread of issue.longTermThreads || []) {
    const section = el('div');
    section.append(el('h3', thread.title), el('p', thread.description));
    threads.append(section);
  }
  byId('threads').hidden = threads.childElementCount === 0;
  byId('reading').hidden = false;
}

async function load() {
  byId('retry').hidden = true;
  byId('issue-title').textContent = '正在读取最新一期…';
  try {
    const response = await fetch('/api/briefings/latest', { credentials: 'omit' });
    if (!response.ok) throw new Error();
    const issue = await response.json();
    if (issue.dataOrigin !== 'real' || !Array.isArray(issue.items)) throw new Error();
    render(issue);
  } catch {
    byId('issue-title').textContent = '公开日报暂时无法读取。';
    byId('retry').hidden = false;
  }
}
byId('retry').onclick = load;
load();
