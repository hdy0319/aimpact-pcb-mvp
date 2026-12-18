import {Badge, Button, Icon, Select, Switch, confirmAction, escape, setButtonLoading, showToast} from '../components/ui/index.js';
import {api, config, loadItems, percent, prefs, savePrefs, state} from '../store.js';

// 설정: one surface with a section list on the left and name · control rows on the right.
// 판정 기준 and 데이터 apply to everyone (server); 검토 화면 and 화면 표시 are this browser's preferences.

const $ = selector => document.querySelector(selector);
let model = null;
let mounted = false;
let observer = null;

const groups = [
  {id: 'judgement', title: '판정 기준', icon: 'target', scope: '모든 사용자'},
  {id: 'review', title: '검토 화면', icon: 'scan', scope: '이 브라우저'},
  {id: 'display', title: '화면 표시', icon: 'dashboard', scope: '이 브라우저'},
  {id: 'data', title: '데이터', icon: 'database', scope: '모든 사용자'},
  {id: 'about', title: '시스템 정보', icon: 'cpu'},
];

const row = (key, label, control, {hint = '', nested = false} = {}) => `<div class="setting-row${nested ? ' setting-row--nested' : ''}" data-row="${key}">
    <div class="setting-row__text"><span class="setting-row__label">${escape(label)}</span>${hint ? `<span class="setting-row__hint">${hint}</span>` : ''}</div>
    <div class="setting-row__control"><span class="setting-saved" aria-live="polite"></span>${control}</div></div>`;

function group(id, body, className = '') {
  const meta = groups.find(entry => entry.id === id);
  return `<section class="setting-group ${className}" id="settings-${id}" aria-labelledby="settings-${id}-title">
    <header><h2 id="settings-${id}-title">${escape(meta.title)}</h2>${meta.scope ? Badge({label: meta.scope, variant: meta.scope === '모든 사용자' ? 'info' : 'neutral', size: 'sm'}) : ''}</header>
    ${body}</section>`;
}

/** What the cutoff would do right now: open records that stay for people, and those auto-confirmed on save. */
function cutoffImpact(cutoff) {
  const open = state.items.filter(item => !item.final_result);
  const confirmable = open.filter(item => item.ai_result !== 'WAIT' && item.score !== null && item.score >= cutoff).length;
  const clean = state.autoConfirmClean ? open.filter(item => item.ai_result === 'OK' && item.score === null).length : 0;
  const willConfirm = state.autoConfirm ? confirmable + clean : 0;
  return `재검토 대기 <b>${open.length - willConfirm}건</b>${willConfirm ? ` · 저장하면 <b>${willConfirm}건</b> 자동 확정` : ''}`;
}

function render() {
  const auto = state.autoConfirm;
  const judgement = group('judgement', [
    row('cutoff', 'AI 신뢰도 기준', `<div class="setting-range"><input type="range" id="cutoff" min="30" max="95" step="5" value="${Math.round(state.cutoff * 100)}" aria-label="AI 신뢰도 기준" style="--fill:${(state.cutoff * 100 - 30) / 65 * 100}%"><output id="cutoff-value" for="cutoff">${percent(state.cutoff)}</output></div>`,
      {hint: `<span id="cutoff-impact">${cutoffImpact(state.cutoff)}</span>`}),
    row('auto_confirm', 'AI 판정 자동 확정', Switch({id: 'auto_confirm', checked: auto, label: 'AI 판정 자동 확정'}), {hint: '기준 이상인 판정은 검토 없이 확정'}),
    row('auto_confirm_clean', '결함이 없는 이미지도 확정', Switch({id: 'auto_confirm_clean', checked: state.autoConfirmClean, disabled: !auto, label: '결함이 없는 이미지도 자동 확정'}),
      {hint: 'AI가 결함을 하나도 찾지 못하면 정상으로 확정', nested: true}),
    row('require_note_ng', '불량 판정 시 메모 필수', Switch({id: 'require_note_ng', checked: state.requireNoteNg, label: '불량 판정 시 메모 필수'})),
  ].join(''));
  const reviewer = prefs.reviewerName
    ? `<span class="setting-chip">${Icon('check', {size: 14})}${escape(prefs.reviewerName)}<button type="button" id="forget-reviewer" aria-label="저장된 담당자 이름 지우기">${Icon('close', {size: 14})}</button></span>` : '';
  const review = group('review', [
    row('pref-remember', '담당자 이름 기억', `${reviewer}${Switch({id: 'pref-remember', checked: prefs.rememberReviewer, label: '담당자 이름 기억'})}`,
      {hint: prefs.reviewerName ? '' : '판정을 저장하면 다음부터 자동 입력'}),
    row('pref-boxes', '탐지 박스 기본 표시', Switch({id: 'pref-boxes', checked: prefs.showBoxes, label: '탐지 박스 기본 표시'})),
  ].join(''));
  const display = group('display', [
    row('pref-scale', '큰 화면에서 글자 자동 확대', Switch({id: 'pref-scale', checked: prefs.fluidScale, label: '큰 화면에서 글자 자동 확대'}), {hint: '1920px보다 넓으면 비율에 맞춰 확대'}),
    row('pref-trend', '대시보드 추이 기본 기간', Select({id: 'pref-trend', size: 'sm', value: prefs.trendDays, 'aria-label': '대시보드 추이 기본 기간',
      options: [{value: 7, label: '최근 7일'}, {value: 14, label: '최근 14일'}, {value: 30, label: '최근 30일'}]})),
  ].join(''));
  const data = group('data', `${row('backup', '전체 DB 백업', Button({label: '백업 받기', icon: 'download', variant: 'secondary', size: 'sm', href: '/api/backup.sqlite3', download: ''}), {hint: '이미지 · 판정 이력 · 설정 포함'})}
    <div class="setting-danger">
      <div class="setting-danger__text"><span class="setting-row__label">데모 데이터로 초기화</span><span class="setting-row__hint">모든 검사 기록을 지우고 예제 12건으로 되돌립니다</span></div>
      ${Button({label: '초기화', variant: 'danger', size: 'sm', attrs: {id: 'reset-demo'}})}
    </div>`);
  const info = [
    ['앱 버전', config.appVersion || '—'], ['AI 모델', model?.version || config.modelVersion || '—'], ['방식', model?.method || '—'],
    ['탐지 기준값', model?.threshold === null || model?.threshold === undefined ? '—' : model.threshold.toFixed(2)], ['실행 장치', model?.device || '—'],
  ];
  const about = group('about', `<dl class="setting-info">${info.map(([label, value]) => `<div><dt>${label}</dt><dd>${escape(value)}</dd></div>`).join('')}</dl>`);
  $('#settings-content').innerHTML = judgement + review + display + data + about;
}

/** Show a short "저장됨" next to the control that changed. */
function flash(key) {
  const slot = document.querySelector(`[data-row="${key}"] .setting-saved`);
  if (!slot) return;
  slot.innerHTML = `${Icon('check', {size: 14})}저장됨`;
  slot.classList.add('is-visible');
  setTimeout(() => slot.classList.remove('is-visible'), 1600);
}

async function saveServer(key, changes) {
  try {
    const result = await api('/api/settings', {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(changes)});
    await loadItems();
    flash(key);
    if (result.confirmed) showToast(`${result.confirmed}건을 AI 판정으로 확정했습니다.`);
  } catch (error) { showToast(error.message, {tone: 'danger'}); render(); }
}

function savePref(key, changes) {
  savePrefs(changes);
  if ('showBoxes' in changes) state.showBoxes = changes.showBoxes;
  if ('trendDays' in changes) state.trendDays = changes.trendDays;
  if ('fluidScale' in changes) document.documentElement.classList.toggle('fixed-scale', !changes.fluidScale);
  render();
  flash(key);
}

async function resetDemo(button) {
  if (!await confirmAction({title: '데모 데이터로 초기화', message: '모든 검사 기록과 판정 이력을 지우고 DeepPCB 예제 12건으로 되돌립니다. 되돌릴 수 없습니다.', confirmLabel: '초기화'})) return;
  setButtonLoading(button, true, '초기화 중…');
  try {
    const {records} = await api('/api/reset-demo', {method: 'POST'});
    state.selected = null; state.item = null;
    await loadItems();
    showToast(`예제 ${records}건으로 초기화했습니다.`);
  } catch (error) { showToast(error.message, {tone: 'danger'}); }
  finally { if (button.isConnected) setButtonLoading(button, false, '초기화'); }
}

/** Highlight the section list entry for the group in view. */
function watchSections() {
  observer?.disconnect();
  observer = new IntersectionObserver(entries => {
    const visible = entries.filter(entry => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
    if (!visible) return;
    document.querySelectorAll('.settings-nav a').forEach(link => link.setAttribute('aria-current', String(link.dataset.jump === visible.target.id)));
  }, {rootMargin: '-15% 0px -70% 0px'});
  document.querySelectorAll('.setting-group').forEach(section => observer.observe(section));
}

function mount() {
  $('#view-settings').innerHTML = `<div class="settings-panel">
    <nav class="settings-nav" aria-label="설정 분류">${groups.map((entry, index) =>
      `<a href="#settings" data-jump="settings-${entry.id}" aria-current="${index === 0}">${Icon(entry.icon, {size: 18})}<span>${escape(entry.title)}</span></a>`).join('')}</nav>
    <div class="settings-content" id="settings-content"></div></div>`;
  const root = $('#view-settings');
  root.addEventListener('input', event => {
    if (event.target.id !== 'cutoff') return;
    const value = Number(event.target.value) / 100;
    $('#cutoff-value').textContent = percent(value);
    $('#cutoff-impact').innerHTML = cutoffImpact(value);
    event.target.style.setProperty('--fill', `${(value * 100 - 30) / 65 * 100}%`);
  });
  root.addEventListener('change', event => {
    const {id, checked, value} = event.target;
    if (id === 'cutoff') saveServer('cutoff', {review_cutoff: Number(value) / 100});
    if (['auto_confirm', 'auto_confirm_clean', 'require_note_ng'].includes(id)) saveServer(id, {[id]: checked});
    if (id === 'pref-remember') savePref(id, checked ? {rememberReviewer: true} : {rememberReviewer: false, reviewerName: ''});
    if (id === 'pref-boxes') savePref(id, {showBoxes: checked});
    if (id === 'pref-scale') savePref(id, {fluidScale: checked});
    if (id === 'pref-trend') savePref(id, {trendDays: Number(value)});
  });
  root.addEventListener('click', event => {
    const jump = event.target.closest('[data-jump]');
    if (jump) { event.preventDefault(); document.getElementById(jump.dataset.jump).scrollIntoView({behavior: 'smooth', block: 'start'}); }
    const target = event.target.closest('button');
    if (target?.id === 'forget-reviewer') savePref('pref-remember', {reviewerName: ''});
    if (target?.id === 'reset-demo') resetDemo(target);
  });
  mounted = true;
}

export async function renderSettings() {
  if (!mounted) mount();
  render();
  watchSections();
  if (!model) {
    try { model = await api('/api/model'); render(); watchSections(); } catch (_) { /* 시스템 정보 shows — */ }
  }
}
