import {Button, DateRange, Footer, Header, Select, Sidebar, Toast, showToast} from './components/ui/index.js';
import {bindMarkTooltip} from './components/charts/tooltip.js';
import {config, dataRange, filterBounds, loadItems, onItemsChanged, prefs, state} from './store.js';
import {renderAnalytics} from './views/analytics.js';
import {renderDashboard, resizeDashboard} from './views/dashboard.js';
import {bindHistory, renderHistory} from './views/history.js';
import {renderData} from './views/data.js';
import {renderSettings} from './views/settings.js';
import {renderUpload} from './views/upload.js';
import {renderTypes} from './views/types.js';
import {renderModel, resizeModel} from './views/model.js';
import {bindWorkbench, openItem, renderQueue, renderWorkbench, selectItem} from './views/workbench.js';

const $ = selector => document.querySelector(selector);

const views = {
  dashboard: {title: 'AI 기반 반도체·전자부품 외관불량 판정 대시보드', description: 'AI 기반 비전검사 및 검사데이터 정형화 MVP', filters: true, render: renderDashboard},
  workbench: {title: '검사 관리', description: 'PCB 검사 이미지에서 결함 위치와 유형을 검토하고 최종판정을 기록합니다.', render: renderWorkbench},
  upload: {title: '이미지 업로드', description: 'PCB 검사 이미지를 올려 바로 검사하거나, 협력사 검사 기록을 이미지와 함께 일괄로 가져옵니다.', render: renderUpload, hideActions: true},
  history: {title: '검사 결과', description: '제품, 기간, 불량유형으로 검색하고 조회 결과를 엑셀로 내려받습니다.', render: renderHistory},
  analytics: {title: '통계 분석', description: '최종판정을 기준으로 유형별 발생 건수와 반복되는 불량을 확인합니다.', filters: true, render: renderAnalytics},
  types: {title: '불량 유형 관리', description: '모델이 구분하는 결함 유형의 정의와 발생 현황을 보고, 화면에 표시할 이름을 관리합니다.', render: renderTypes},
  model: {title: '모델 관리', description: '지금 쓰는 AI 모델의 정보, 테스트 성능, 이 서버에서의 운영 현황을 확인합니다.', render: renderModel},
  data: {title: '데이터 관리', description: '저장된 검사 기록을 찾아보고 정리하며, 협력사별 현황과 백업을 관리합니다.', render: renderData},
  settings: {title: '설정', description: '판정 기준과 화면 표시 방식을 정하고, 데이터를 백업하거나 초기화합니다.', render: renderSettings, hideActions: true},
};

const navItems = () => [
  {id: 'dashboard', label: '대시보드', icon: 'dashboard', href: '#dashboard'},
  {id: 'workbench', label: '검사 관리', icon: 'scan', href: '#workbench'},
  {id: 'upload', label: '이미지 업로드', icon: 'upload', href: '#upload'},
  {id: 'history', label: '검사 결과', icon: 'results', href: '#history'},
  {id: 'types', label: '불량 유형 관리', icon: 'tag', href: '#types'},
  {id: 'data', label: '데이터 관리', icon: 'database', href: '#data'},
  {id: 'model', label: '모델 관리', icon: 'cpu', href: '#model'},
  {id: 'analytics', label: '통계 분석', icon: 'chart', href: '#analytics'},
  {id: 'settings', label: '설정', icon: 'settings', href: '#settings'},
];

const healthRow = (label, value) => ({label, state: value === null ? 'warn' : value ? 'ok' : 'error', text: value === null ? '확인 중' : value ? '정상' : '오류'});

function renderSidebar() {
  $('#sidebar').innerHTML = Sidebar({
    brand: 'AIMPACT', subtitle: 'PCB 품질검사 시스템', items: navItems(), active: state.view,
    status: [healthRow('AI 모델 상태', state.health.server === false ? false : Boolean(config.modelVersion)), healthRow('데이터베이스', state.health.database), healthRow('저장소', state.health.database), healthRow('서버 상태', state.health.server)],
    note: '<strong>로컬 PoC</strong>AOI 후 최종판정 보조 · 기록은 이 PC에 저장',
  });
}

function renderHeader() {
  const view = views[state.view];
  const range = dataRange();
  const {start, end} = filterBounds();
  const products = [...new Set(state.items.map(item => item.product))].sort();
  const filters = view.filters ? `${DateRange({name: 'period', start, end, min: range.min, max: range.max})}
    ${Select({value: state.filters.product, placeholder: '전체 제품', 'data-filter': 'product', 'aria-label': '제품', options: products.map(product => ({value: product, label: product}))})}` : '';
  const actions = view.hideActions ? '' : `${config.singleImage ? Button({label: 'PCB 이미지 검사', icon: 'scan', variant: 'secondary', href: '#upload', attrs: {'data-upload-tab': 'images'}}) : ''}
    ${Button({label: '검사 데이터 업로드', icon: 'upload', variant: 'primary', href: '#upload', attrs: {'data-upload-tab': 'import'}})}`;
  $('#page-header').innerHTML = Header({title: view.title, description: view.description, filters, actions, variant: state.view === 'dashboard' ? 'default' : 'compact'});
}

function renderFooter() {
  $('#app-footer').innerHTML = Footer({
    start: '© 2026 AIMPACT Quality Inspection System. All rights reserved.',
    end: `버전 ${config.appVersion || '—'}`,
  });
}

function renderView() {
  views[state.view].render();
}

function showPage() {
  const key = location.hash.slice(1);
  state.view = Object.hasOwn(views, key) ? key : 'dashboard';
  for (const name of Object.keys(views)) $(`#view-${name}`).hidden = name !== state.view;
  document.title = `${views[state.view].title} · AIMPACT`;
  // Sub pages fit the window (panels scroll inside); the dashboard keeps scrolling as a long page.
  document.body.dataset.view = state.view;
  document.body.toggleAttribute('data-fit', state.view !== 'dashboard');
  renderSidebar(); renderHeader(); renderView();
}

function bindShell() {
  document.addEventListener('click', event => {
    const tabLink = event.target.closest('[data-upload-tab]');
    if (tabLink) state.uploadTab = tabLink.dataset.uploadTab;
    const target = event.target.closest('[data-action]');
    if (!target) return;
    if (target.dataset.action === 'open-item' && target.dataset.id) openItem(Number(target.dataset.id));
  });
  $('#page-header').addEventListener('change', event => {
    const {range, filter} = event.target.dataset;
    if (range === 'period-start') state.filters.start = event.target.value;
    else if (range === 'period-end') state.filters.end = event.target.value;
    else if (filter === 'product') state.filters.product = event.target.value;
    else return;
    renderView();
  });
  $('#view-dashboard').addEventListener('click', event => {
    const tab = event.target.closest('[data-tab="recent"]');
    if (tab) { state.recent = tab.dataset.value; renderDashboard(); }
  });
  $('#view-dashboard').addEventListener('change', event => {
    if ('trend' in event.target.dataset) { state.trendDays = Number(event.target.value); renderDashboard(); }
  });
  bindMarkTooltip($('#view-dashboard'));
  bindWorkbench();
  bindHistory();
  window.addEventListener('hashchange', showPage);
  let resizeTimer;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { resizeDashboard(); resizeModel(); }, 120); });
}

onItemsChanged(() => {
  renderSidebar(); renderHeader(); renderQueue();
  if (state.view !== 'workbench') renderView();
});

document.documentElement.classList.toggle('fixed-scale', !prefs.fluidScale);
$('#toast-region').innerHTML = Toast();
renderFooter();
bindShell();
showPage();
loadItems()
  .then(() => selectItem(state.items.find(item => item.ai_result === 'NG' && !item.final_result)?.id || state.items[0]?.id))
  .catch(error => showToast(error.message, {tone: 'danger'}));
