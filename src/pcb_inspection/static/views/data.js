import {
  Badge, Button, Dialog, EmptyState, Icon, Input, Section, Select, StatCard, Table, bindDialog, escape, setButtonLoading, showToast,
} from '../components/ui/index.js';
import {api, badgeVariant, dayOf, displayDate, labels, loadItems, shiftDay, state} from '../store.js';

// 데이터 관리: everything already stored — find and clean up records, check data quality, back up.
// (Bringing data in lives on 이미지 업로드.)

const $ = selector => document.querySelector(selector);
const selected = new Set();
const view = {query: '', supplier: '', review: '', check: ''};
const PAGE = 200;
let storage = null;
let catalog = {templates: [], fields: {}};
let mounted = false;

const megabytes = bytes => `${(bytes / 1024 / 1024).toFixed(1)}`;
const today = () => new Date().toISOString().slice(0, 10);

/** Data quality checks: each one is a filter the record table can apply. */
const checks = [
  {key: 'reported', label: '협력사 판정과 AI 판정이 다름', hint: '협력사 AOI 결과를 다시 확인할 후보',
    test: item => ['OK', 'NG'].includes(item.reported_result) && ['OK', 'NG'].includes(item.ai_result) && item.reported_result !== item.ai_result},
  {key: 'overruled', label: '담당자가 AI 판정을 뒤집음', hint: '모델 개선에 쓸 오판정 사례',
    test: item => item.final_result && item.ai_result !== 'WAIT' && item.final_result !== item.ai_result},
  {key: 'stale', label: '7일 넘게 검토되지 않음', hint: '검사일 기준 7일이 지난 미검토 기록',
    test: item => !item.final_result && dayOf(item) < shiftDay(today(), -7)},
  {key: 'batch', label: '로트 정보 없음', hint: '추적이 어려운 기록',
    test: item => !item.batch},
  {key: 'reference', label: '기준 이미지 없음', hint: '나란히 비교·차이 보기를 쓸 수 없음',
    test: item => !item.reference_file},
];

function filtered() {
  const query = view.query.trim().toLowerCase();
  const check = checks.find(entry => entry.key === view.check);
  return state.items.filter(item =>
    (!query || [item.external_id, item.image_file, item.product, item.supplier].some(value => String(value).toLowerCase().includes(query)))
    && (!view.supplier || item.supplier === view.supplier)
    && (!view.review || (view.review === 'done') === Boolean(item.final_result))
    && (!check || check.test(item)));
}

function renderStats() {
  const done = state.items.filter(item => item.final_result).length;
  $('#data-stats').innerHTML = [
    StatCard({label: '저장된 검사 기록', value: (storage?.records ?? state.items.length).toLocaleString(), unit: '건', icon: 'database', tone: 'blue',
      sub: `협력사 ${new Set(state.items.map(item => item.supplier)).size}곳`}),
    StatCard({label: '이미지 저장 용량', value: storage ? megabytes(storage.image_bytes) : '—', unit: 'MB', icon: 'image', tone: 'violet',
      sub: storage ? `DB 파일 ${megabytes(storage.db_bytes)} MB` : '', state: storage ? 'ready' : 'loading'}),
    StatCard({label: '판정 이력', value: (storage?.reviews ?? 0).toLocaleString(), unit: '건', icon: 'clipboard', tone: 'green',
      sub: `최종판정 완료 ${done}건 · 미검토 ${state.items.length - done}건`, state: storage ? 'ready' : 'loading'}),
    StatCard({label: '저장된 열 매핑', value: catalog.templates.length, unit: '개', icon: 'file', tone: 'amber', sub: '협력사별 CSV 열 연결'}),
  ].join('');
}

function renderRecords() {
  const rows = filtered();
  const visible = rows.slice(0, PAGE);
  for (const id of [...selected]) if (!state.items.some(item => item.id === id)) selected.delete(id);
  const allChecked = visible.length > 0 && visible.every(item => selected.has(item.id));
  const check = checks.find(entry => entry.key === view.check);
  $('#data-count').innerHTML = `${rows.length.toLocaleString()}건${rows.length > PAGE ? ` 중 ${PAGE}건 표시` : ''}
    ${check ? `<span class="filter-chip">점검: ${escape(check.label)}<button type="button" data-clear-check aria-label="점검 필터 해제">${Icon('close', {size: 14})}</button></span>` : ''}`;
  $('#data-bulk').hidden = !selected.size;
  $('#data-bulk-count').textContent = `${selected.size}건 선택됨`;
  $('#data-records').innerHTML = Table({variant: 'compact', minWidth: 940, caption: '저장된 검사 기록', empty: '조건에 맞는 검사 기록이 없습니다.',
    columns: [{label: ''}, {label: '검사 ID · 제품'}, {label: '협력사 · 출처'}, {label: '검사일시'}, {label: 'AI 판정'}, {label: '최종판정'}, {label: '판정 이력', align: 'end'}, {label: ''}],
    rows: visible.map(item => `<tr class="${selected.has(item.id) ? 'is-selected' : ''}">
      <td class="cell-check"><input type="checkbox" data-select="${item.id}" ${selected.has(item.id) ? 'checked' : ''} aria-label="${escape(item.external_id)} 선택"></td>
      <td><button type="button" class="record-link" data-action="open-item" data-id="${item.id}">${escape(item.external_id)}</button><small>${escape(item.product)} · ${escape(item.image_file)}</small></td>
      <td>${escape(item.supplier)}<small>${escape(item.data_source)}</small></td>
      <td>${displayDate(item.inspected_at)}</td>
      <td>${Badge({label: labels[item.ai_result], variant: badgeVariant(item.ai_result), size: 'sm'})}</td>
      <td>${item.final_result ? Badge({label: labels[item.final_result], variant: badgeVariant(item.final_result), size: 'sm'}) : Badge({label: '미검토', variant: 'neutral', size: 'sm'})}</td>
      <td class="is-end">${item.revision ? `${item.revision}차` : '—'}</td>
      <td class="is-end">${Button({label: '삭제', icon: 'trash', iconOnly: true, variant: 'ghost', size: 'sm', attrs: {'data-delete': item.id}})}</td></tr>`)});
  const head = $('#data-records thead th');
  if (head) head.innerHTML = `<input type="checkbox" data-select-all ${allChecked ? 'checked' : ''} aria-label="보이는 기록 모두 선택">`;
}

function renderQuality() {
  $('#data-quality').innerHTML = Section({title: '데이터 품질 점검', subtitle: '정리하거나 다시 확인할 기록을 찾아 줍니다. 보기를 누르면 위 목록이 걸러집니다.',
    body: `<ul class="check-list">${checks.map(entry => {
      const count = state.items.filter(entry.test).length;
      return `<li class="${count ? '' : 'is-clear'}"><span class="check-list__icon">${Icon(count ? 'alert' : 'check-circle', {size: 18})}</span>
        <span class="check-list__text"><b>${escape(entry.label)}</b><small>${escape(entry.hint)}</small></span>
        <b class="check-list__count">${count}건</b>
        ${Button({label: '보기', variant: 'secondary', size: 'sm', disabled: !count, attrs: {'data-check': entry.key}})}</li>`;
    }).join('')}</ul>`});
}

function renderSuppliers() {
  const groups = new Map();
  state.items.forEach(item => groups.set(item.supplier, [...(groups.get(item.supplier) || []), item]));
  const rows = [...groups.entries()].sort((a, b) => b[1].length - a[1].length).map(([supplier, items]) => {
    const days = items.map(dayOf).sort();
    const done = items.filter(item => item.final_result).length;
    const share = Math.round(done / items.length * 100);
    return `<tr><td><button type="button" class="record-link" data-supplier="${escape(supplier)}">${escape(supplier)}</button></td><td class="is-end">${items.length}</td>
      <td>${escape(days[0].slice(5))}${days[0] === days[days.length - 1] ? '' : ` ~ ${escape(days[days.length - 1].slice(5))}`}</td>
      <td><span class="progress" title="${done}/${items.length}건"><i style="width:${share}%"></i></span><small>${share}% 검토</small></td>
      <td class="is-end">${Button({label: '엑셀', icon: 'download', variant: 'ghost', size: 'sm', href: `/api/export.xlsx?ids=${items.map(item => item.id).join(',')}`, download: ''})}</td></tr>`;
  });
  $('#data-suppliers').innerHTML = Section({title: '협력사별 현황', subtitle: '이름을 누르면 위 목록이 그 협력사로 걸러집니다.', variant: 'flush',
    body: Table({variant: 'compact', rows, empty: '저장된 기록이 없습니다.', caption: '협력사별 현황',
      columns: [{label: '협력사'}, {label: '건수', align: 'end'}, {label: '검사 기간'}, {label: '검토 진행'}, {label: '', align: 'end'}]})});
}

function renderTemplates() {
  const body = catalog.templates.length ? `<ul class="template-list">${catalog.templates.map(template => {
    const pairs = Object.entries(template.mapping).filter(([, column]) => column);
    return `<li><div class="template-list__head"><b>${escape(template.supplier)}</b><span>
        ${Button({label: '가져오기에 사용', variant: 'link', size: 'sm', iconAfter: 'chevron-right', attrs: {'data-use-template': template.supplier}})}
        ${Button({label: '매핑 삭제', icon: 'trash', iconOnly: true, variant: 'ghost', size: 'sm', attrs: {'data-delete-template': template.supplier}})}</span></div>
      <dl>${pairs.map(([key, column]) => `<div><dt>${escape(catalog.fields[key] || key)}</dt><dd>${escape(column)}</dd></div>`).join('')}</dl></li>`;
  }).join('')}</ul>` : EmptyState({message: '저장된 매핑이 없습니다. 이미지 업로드 → 검사 기록 일괄 가져오기에서 "이 협력사의 매핑 저장"을 켜면 여기에 쌓입니다.', icon: 'file'});
  $('#data-templates').innerHTML = Section({title: '저장된 열 매핑', subtitle: '협력사마다 다른 CSV 열 이름을 기억해 다음 가져오기에 자동 적용합니다.', meta: `${catalog.templates.length}개`, body});
}

function renderBackup() {
  $('#data-backup').innerHTML = Section({title: '백업과 내보내기', body: `
    <div class="export-row">${Icon('file', {size: 28})}<div><b>검사 기록 엑셀</b><small>${state.items.length}건 · 협력사·AI·최종판정, 담당자, 검토 차수 등 19개 열</small></div>
      ${Button({label: '내려받기', icon: 'download', variant: 'secondary', href: '/api/export.xlsx', download: ''})}</div>
    <div class="export-row">${Icon('database', {size: 28})}<div><b>전체 DB 백업</b><small>이미지·판정 이력·매핑을 포함한 SQLite 파일${storage ? ` · ${megabytes(storage.db_bytes)} MB` : ''}</small></div>
      ${Button({label: '백업 받기', icon: 'download', variant: 'secondary', href: '/api/backup.sqlite3', download: ''})}</div>
    <p class="guide-note">백업 파일은 <code>run.py --database 파일경로</code>로 실행하면 그대로 열립니다. 선택한 기록만 내보내려면 위 목록에서 고른 뒤 엑셀로 내보내세요.</p>`});
}

async function refreshMeta() {
  try { [storage, catalog] = await Promise.all([api('/api/storage'), api('/api/templates')]); } catch (_) { /* keep last values */ }
  renderStats(); renderTemplates(); renderBackup();
}

/** Confirm with a dialog, resolve true on 삭제. */
function confirmDelete(text) {
  $('#confirm-text').textContent = text;
  const dialog = $('#confirm-dialog');
  dialog.showModal();
  return new Promise(resolve => {
    const done = value => { dialog.removeEventListener('close', onClose); resolve(value); };
    const onClose = () => done(dialog.returnValue === 'delete');
    dialog.returnValue = '';
    dialog.addEventListener('close', onClose);
  });
}

async function deleteRecords(ids) {
  if (!ids.length || !await confirmDelete(`검사 기록 ${ids.length}건과 판정 이력을 삭제합니다. 삭제한 기록은 되돌릴 수 없습니다.`)) return;
  try {
    const {deleted} = await api('/api/inspections/delete', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ids})});
    ids.forEach(id => selected.delete(id));
    if (ids.includes(state.selected)) { state.selected = null; state.item = null; }
    await loadItems();
    await refreshMeta();
    showToast(`${deleted}건을 삭제했습니다.`);
  } catch (error) { showToast(error.message, {tone: 'danger'}); }
}

function mount() {
  $('#view-data').innerHTML = `<div class="data-stats" id="data-stats"></div>
    ${Section({title: '검사 기록 관리', subtitle: '저장된 모든 검사 기록을 찾아보고, 골라서 내보내거나 삭제합니다.', variant: 'flush', className: 'ui-section--divided', body: `
      <div class="data-toolbar">
        <label class="search-field">${Icon('zoom', {size: 18})}${Input({id: 'data-query', type: 'search', placeholder: '검사 ID, 파일명, 제품, 협력사 검색', 'aria-label': '검색'})}</label>
        <span id="data-supplier-filter"></span>
        ${Select({id: 'data-review', 'aria-label': '검토 상태', placeholder: '전체 검토 상태', options: [{value: 'pending', label: '미검토'}, {value: 'done', label: '검토 완료'}]})}
      </div>
      <div class="data-listbar"><span class="table-count" id="data-count"></span>
        <span class="data-bulk" id="data-bulk" hidden><b id="data-bulk-count"></b>
          ${Button({label: '엑셀로 내보내기', icon: 'download', variant: 'secondary', size: 'sm', href: '#', attrs: {id: 'data-export-selected', download: ''}})}
          ${Button({label: '선택 삭제', icon: 'trash', variant: 'danger', size: 'sm', attrs: {id: 'data-delete-selected'}})}
          ${Button({label: '선택 해제', variant: 'ghost', size: 'sm', attrs: {id: 'data-clear-selection'}})}</span></div>
      <div id="data-records" class="data-records"></div>`})}
    <div class="page-grid page-grid--half"><div id="data-quality"></div><div id="data-backup"></div></div>
    <div class="page-grid page-grid--half"><div id="data-suppliers"></div><div id="data-templates"></div></div>`;
  document.body.insertAdjacentHTML('beforeend', Dialog({id: 'confirm-dialog', title: '기록 삭제', formId: 'confirm-form',
    body: '<p id="confirm-text" class="dialog-lead"></p>',
    footer: `<span class="dialog-buttons">${Button({label: '취소', variant: 'ghost', attrs: {'data-dialog-close': ''}})}${Button({label: '삭제', variant: 'danger', type: 'submit', attrs: {value: 'delete'}})}</span>`}));
  bindDialog($('#confirm-dialog'));
  $('#confirm-form').method = 'dialog';

  const root = $('#view-data');
  root.addEventListener('input', event => {
    if (event.target.id === 'data-query') { view.query = event.target.value; renderRecords(); }
  });
  root.addEventListener('change', event => {
    const target = event.target;
    if (target.id === 'data-review') view.review = target.value;
    else if (target.id === 'data-supplier') view.supplier = target.value;
    else if (target.dataset.select) target.checked ? selected.add(Number(target.dataset.select)) : selected.delete(Number(target.dataset.select));
    else if ('selectAll' in target.dataset) filtered().slice(0, PAGE).forEach(item => target.checked ? selected.add(item.id) : selected.delete(item.id));
    else return;
    renderRecords();
  });
  root.addEventListener('click', event => {
    const target = event.target.closest('button, a');
    if (!target) return;
    if (target.dataset.check) { view.check = target.dataset.check; renderRecords(); $('#data-records').scrollIntoView({behavior: 'smooth', block: 'center'}); }
    if ('clearCheck' in target.dataset) { view.check = ''; renderRecords(); }
    if (target.dataset.supplier) { view.supplier = target.dataset.supplier; renderSupplierFilter(); renderRecords(); }
    if (target.dataset.delete) deleteRecords([Number(target.dataset.delete)]);
    if (target.id === 'data-delete-selected') deleteRecords([...selected]);
    if (target.id === 'data-clear-selection') { selected.clear(); renderRecords(); }
    if (target.id === 'data-export-selected') target.href = `/api/export.xlsx?ids=${[...selected].join(',')}`;
    if (target.dataset.useTemplate) { state.uploadTab = 'import'; state.pendingSupplier = target.dataset.useTemplate; location.hash = 'upload'; }
    if (target.dataset.deleteTemplate) removeTemplate(target.dataset.deleteTemplate, target);
  });
  mounted = true;
}

async function removeTemplate(supplier, button) {
  setButtonLoading(button, true);
  try {
    catalog = await api(`/api/templates/${encodeURIComponent(supplier)}`, {method: 'DELETE'});
    renderTemplates(); renderStats();
    showToast(`${supplier} 매핑을 삭제했습니다.`);
  } catch (error) { showToast(error.message, {tone: 'danger'}); setButtonLoading(button, false); }
}

function renderSupplierFilter() {
  const suppliers = [...new Set(state.items.map(item => item.supplier))].sort();
  $('#data-supplier-filter').innerHTML = Select({id: 'data-supplier', value: view.supplier, 'aria-label': '협력사', placeholder: '전체 협력사', options: suppliers.map(name => ({value: name, label: name}))});
}

export function renderData() {
  if (!mounted) mount();
  renderSupplierFilter();
  renderStats(); renderRecords(); renderQuality(); renderSuppliers(); renderTemplates(); renderBackup();
  refreshMeta();
}
