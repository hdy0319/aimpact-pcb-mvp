import {
  Badge, Button, Card, Checkbox, Dropzone, EmptyState, Field, Icon, Input, Section, Select, Stepper, Table,
  bindDropzone, escape, setButtonLoading, setDropzoneSummary, showToast,
} from '../components/ui/index.js';
import {api, dayOf, loadItems, state} from '../store.js';

// 데이터 관리: 3-step import (파일 선택 → 열 매핑 → 검증), supplier overview, saved mappings, export.

const $ = selector => document.querySelector(selector);
const steps = [
  {label: '파일 선택', description: '협력사 · 검사 기록 · 영상'},
  {label: '열 매핑', description: '공통 항목에 연결'},
  {label: '검증 후 가져오기', description: '행마다 확인'},
];
const hints = {metadata: 'CSV 또는 XLSX · 첫 행은 열 이름', images: '검사 영상과 기준 영상을 함께 선택'};
const wizard = {step: 0, preview: null, done: false};
let catalog = {templates: [], fields: {}, required: []};
let mounted = false;

function setStep(step, {done = false} = {}) {
  wizard.step = step;
  wizard.done = done;
  $('#wizard-steps').innerHTML = Stepper({steps, current: Math.min(step, 2), done});
  document.querySelectorAll('#import-form [data-panel]').forEach(panel => { panel.hidden = Number(panel.dataset.panel) !== step; });
}

function message(text = '') {
  $('#import-message').textContent = text;
}

function resetLaterSteps() {
  wizard.preview = null;
  if (wizard.step > 0) setStep(0);
  message();
}

function currentMapping() {
  return Object.fromEntries([...document.querySelectorAll('#mapping [data-map]')].map(select => [select.dataset.map, select.value]));
}

function renderMapping(preview) {
  $('#mapping-note').innerHTML = `${Badge({label: preview.template ? '저장된 매핑 불러옴' : '열 이름으로 자동 추천', variant: preview.template ? 'info' : 'neutral'})}
    <span>${preview.count}행을 읽었습니다. 각 공통 항목에 맞는 원본 열을 고르세요. 아래 회색 글씨는 첫 행의 값입니다.</span>`;
  $('#mapping').innerHTML = Object.entries(preview.fields).map(([name, label]) => {
    const required = preview.required.includes(name);
    return Field({label, required, hintHtml: `<small class="ui-field__hint" data-sample="${name}">${escape(preview.first[preview.mapping[name]] || '—')}</small>`,
      control: Select({size: 'sm', 'data-map': name, required, value: preview.mapping[name] || '', placeholder: '미지정', options: preview.headers.map(header => ({value: header, label: header}))})});
  }).join('');
}

const DATE = /^(\d{8}|\d{4}[-/]\d{2}[-/]\d{2}([ T]\d{2}:\d{2}(:\d{2})?)?)$/;

/** Check every row against the mapping and the attached images before anything is written. */
function validate() {
  const {preview} = wizard;
  const mapping = currentMapping();
  const form = $('#import-form');
  const supplier = form.elements.supplier.value.trim();
  const images = new Set([...form.elements.images.files].map(file => file.name));
  const existing = new Set(state.items.filter(item => item.supplier === supplier).map(item => item.external_id));
  const used = new Set();
  const rows = preview.rows.map(({line, values}) => {
    const value = key => (mapping[key] ? values[mapping[key]] || '' : '');
    const problems = [], warnings = [];
    preview.required.forEach(key => { if (!value(key)) problems.push(`${preview.fields[key]} 비어 있음`); });
    if (value('image_file')) {
      used.add(value('image_file'));
      if (!images.has(value('image_file'))) problems.push('검사 영상 파일 없음');
    }
    if (value('reference_file')) {
      used.add(value('reference_file'));
      if (!images.has(value('reference_file'))) problems.push('기준 영상 파일 없음');
    }
    if (value('inspected_at') && !DATE.test(value('inspected_at').trim())) warnings.push('검사일시 형식 확인');
    if (value('external_id') && existing.has(value('external_id'))) warnings.push('이미 등록됨 · 건너뜀');
    return {line, product: value('product'), date: value('inspected_at'), image: value('image_file'), reference: value('reference_file'), problems, warnings};
  });
  const blocked = rows.filter(row => row.problems.length).length;
  const warned = rows.filter(row => !row.problems.length && row.warnings.length).length;
  const unused = [...images].filter(name => !used.has(name)).length;
  const stat = (label, value, tone = '') => `<div class="mini-stat ${tone}"><span>${label}</span><b>${value}</b></div>`;
  $('#validation-summary').innerHTML = `<div class="mini-stats">${stat('전체 행', rows.length)}${stat('준비됨', rows.length - blocked - warned, 'is-ok')}
    ${stat('확인 권장', warned, warned ? 'is-wait' : '')}${stat('수정 필요', blocked, blocked ? 'is-ng' : '')}${stat('쓰이지 않는 영상', unused)}</div>
    ${blocked ? `<p class="callout callout--ng">${Icon('alert', {size: 18})}수정 필요 행이 있으면 가져올 수 없습니다. 빠진 영상 파일을 1단계에서 추가하거나 CSV를 고친 뒤 다시 불러오세요.</p>` : ''}`;
  $('#validation-table').innerHTML = Table({variant: 'compact', caption: '행별 검증 결과', className: 'validation-table',
    columns: [{label: '행'}, {label: '제품코드'}, {label: '검사일시'}, {label: '검사 영상'}, {label: '기준 영상'}, {label: '상태'}],
    rows: rows.map(row => `<tr><td>${row.line}</td><td>${escape(row.product || '—')}</td><td>${escape(row.date || '—')}</td><td>${escape(row.image || '—')}</td><td>${escape(row.reference || '—')}</td>
      <td>${row.problems.length ? Badge({label: '수정 필요', variant: 'ng', size: 'sm', dot: true}) : row.warnings.length ? Badge({label: '확인 권장', variant: 'wait', size: 'sm', dot: true}) : Badge({label: '준비됨', variant: 'ok', size: 'sm', dot: true})}
        ${[...row.problems, ...row.warnings].length ? `<small>${escape([...row.problems, ...row.warnings].join(' · '))}</small>` : ''}</td></tr>`)});
  const submit = $('#submit-import');
  submit.disabled = blocked > 0;
  submit.querySelector('.ui-button__label').textContent = `가져오기 및 분석 (${rows.length - blocked}행)`;
}

async function loadPreview(button) {
  const form = $('#import-form');
  const supplier = form.elements.supplier.value.trim();
  const file = form.elements.metadata.files[0];
  if (!supplier) return message('협력사 이름을 입력하세요.');
  if (!file) return message('검사 기록 CSV 또는 XLSX 파일을 선택하세요.');
  if (!form.elements.images.files.length) return message('검사 영상 파일을 선택하세요.');
  message();
  setButtonLoading(button, true, '불러오는 중…');
  try {
    const data = new FormData();
    data.set('metadata', file);
    data.set('supplier', supplier);
    const preview = await api('/api/import/preview', {method: 'POST', body: data});
    if (form.elements.metadata.files[0] !== file || form.elements.supplier.value.trim() !== supplier) return;
    wizard.preview = preview;
    renderMapping(preview);
    setStep(1);
  } catch (error) { message(error.message); }
  finally { setButtonLoading(button, false, '다음: 열 매핑'); }
}

async function submitImport(event) {
  event.preventDefault();
  const form = event.target;
  const submit = $('#submit-import');
  const data = new FormData(form);
  data.set('supplier', String(data.get('supplier')).trim());
  data.set('mapping', JSON.stringify(currentMapping()));
  const roi = String(data.get('roi') || '').trim();
  data.set('roi', roi ? JSON.stringify(roi.split(',').map(value => value.trim() ? Number(value.trim()) : null)) : 'null');
  setButtonLoading(submit, true, '영상 분석 중…');
  message('영상을 분석하고 검사 기록을 저장하고 있습니다. 행이 많으면 몇 분 걸릴 수 있습니다.');
  try {
    const result = await api('/api/import', {method: 'POST', body: data});
    message();
    $('#import-result').innerHTML = Card({variant: 'muted', padding: 'lg', className: 'import-result', body: `
      <span class="import-result__icon">${Icon('check-circle', {size: 32})}</span>
      <h3>가져오기 완료</h3>
      <p>${result.imported}건을 추가했습니다${result.duplicates ? ` · 이미 있던 ${result.duplicates}건은 건너뛰었습니다` : ''}.</p>
      <div class="form-actions form-actions--center">
        ${Button({label: '새로 가져오기', variant: 'secondary', attrs: {'data-wizard-reset': ''}})}
        ${Button({label: '검사 관리에서 보기', variant: 'primary', iconAfter: 'chevron-right', disabled: !result.ids.length, attrs: {'data-action': 'open-item', 'data-id': result.ids[0] || ''}})}
      </div>`});
    setStep(3, {done: true});
    await Promise.all([loadItems(), loadCatalog()]);
    showToast(`${result.imported}건 가져오기 완료${result.duplicates ? ` · 중복 ${result.duplicates}건 건너뜀` : ''}`);
  } catch (error) { message(error.message); }
  finally { setButtonLoading(submit, false, '가져오기 및 분석'); if (wizard.step === 2) validate(); }
}

function resetWizard() {
  const form = $('#import-form');
  form.reset();
  form.querySelectorAll('.ui-dropzone').forEach(zone => setDropzoneSummary(zone, [], hints[zone.querySelector('input').name]));
  wizard.preview = null;
  message();
  setStep(0);
}

function guide() {
  const required = (catalog.required || []).map(key => catalog.fields[key] || key).join(', ');
  return `<dl class="guide-list">
      <div><dt>필수 열</dt><dd>${escape(required)}</dd></div>
      <div><dt>파일</dt><dd>CSV(UTF-8, CP949) 또는 XLSX · 첫 행은 열 이름 · 최대 500행, 80열</dd></div>
      <div><dt>검사일시</dt><dd>YYYY-MM-DD, YYYY-MM-DD HH:MM:SS, YYYYMMDD</dd></div>
      <div><dt>영상</dt><dd>CSV에 적힌 파일명과 같은 이름의 PNG·JPG·BMP·TIFF · 한 번에 48 MB 이하</dd></div>
      <div><dt>중복</dt><dd>같은 협력사의 같은 검사 ID는 다시 저장하지 않습니다.</dd></div>
    </dl>
    ${Button({label: '업로드 예제 ZIP 받기', icon: 'download', variant: 'secondary', href: '/api/demo-package.zip', block: true})}`;
}

function renderSuppliers() {
  const groups = new Map();
  state.items.forEach(item => {
    if (!groups.has(item.supplier)) groups.set(item.supplier, []);
    groups.get(item.supplier).push(item);
  });
  const saved = new Set(catalog.templates.map(template => template.supplier));
  const rows = [...groups.entries()].sort((a, b) => b[1].length - a[1].length).map(([supplier, items]) => {
    const days = items.map(dayOf).sort();
    const done = items.filter(item => item.final_result).length;
    const share = Math.round(done / items.length * 100);
    return `<tr><td><b>${escape(supplier)}</b></td><td>${escape([...new Set(items.map(item => item.data_source))].join(', '))}</td>
      <td class="is-end">${items.length}</td><td>${escape(days[0])}${days[0] === days[days.length - 1] ? '' : ` ~ ${escape(days[days.length - 1])}`}</td>
      <td><span class="progress" title="${done}/${items.length}건"><i style="width:${share}%"></i></span><small>${done}/${items.length}건 · ${share}%</small></td>
      <td class="is-end">${items.filter(item => item.final_result === 'NG').length}</td>
      <td>${saved.has(supplier) ? Badge({label: '저장됨', variant: 'info', size: 'sm'}) : '<span class="muted">—</span>'}</td>
      <td class="is-end">${Button({label: '엑셀', icon: 'download', variant: 'ghost', size: 'sm', href: `/api/export.xlsx?ids=${items.map(item => item.id).join(',')}`, download: ''})}</td></tr>`;
  });
  $('#data-suppliers').innerHTML = Section({title: '협력사별 데이터 현황', subtitle: '가져온 검사 기록을 출처별로 묶어 보여줍니다.', variant: 'flush', meta: `${groups.size}곳 · ${state.items.length}건`,
    body: Table({variant: 'compact', rows, minWidth: 860, empty: '아직 가져온 검사 기록이 없습니다.', caption: '협력사별 데이터 현황',
      columns: [{label: '협력사'}, {label: '데이터 출처'}, {label: '검사 건수', align: 'end'}, {label: '검사 기간'}, {label: '검토 진행'}, {label: '불량 확정', align: 'end'}, {label: '열 매핑'}, {label: '내보내기', align: 'end'}]})});
}

function renderTemplates() {
  const body = catalog.templates.length ? `<ul class="template-list">${catalog.templates.map(template => {
    const pairs = Object.entries(template.mapping).filter(([, column]) => column);
    return `<li><div class="template-list__head"><b>${escape(template.supplier)}</b>
        ${Button({label: '이 매핑으로 가져오기', variant: 'link', size: 'sm', iconAfter: 'chevron-right', attrs: {'data-use-template': template.supplier}})}</div>
      <dl>${pairs.map(([key, column]) => `<div><dt>${escape(catalog.fields[key] || key)}</dt><dd>${escape(column)}</dd></div>`).join('')}</dl></li>`;
  }).join('')}</ul>` : EmptyState({message: '저장된 매핑이 없습니다. 가져오기 마지막 단계에서 "이 협력사의 매핑 저장"을 켜면 여기에 쌓입니다.', icon: 'file'});
  $('#data-templates').innerHTML = Section({title: '저장된 열 매핑', subtitle: '협력사마다 다른 열 이름을 기억해 다음 가져오기에 자동 적용합니다.', meta: `${catalog.templates.length}개`, body});
  $('#supplier-options').innerHTML = [...new Set([...catalog.templates.map(template => template.supplier), ...state.items.map(item => item.supplier)])]
    .filter(name => name !== '직접 검사').map(name => `<option value="${escape(name)}"></option>`).join('');
}

function renderExport() {
  $('#data-export').innerHTML = Section({title: '데이터 내보내기', body: `
    <p class="guide-note">검사 기록 전체를 엑셀로 내려받습니다. 협력사 판정, AI 판정·점수, 최종판정, 담당자, 검토 차수까지 19개 열이 들어갑니다.</p>
    <div class="export-row">${Icon('file', {size: 28})}<div><b>AIMPACT-inspections.xlsx</b><small>검사 기록 ${state.items.length}건</small></div>
      ${Button({label: '전체 내려받기', icon: 'download', variant: 'primary', href: '/api/export.xlsx', download: ''})}</div>
    <p class="guide-note">제품·기간·불량유형으로 골라서 내보내려면 ${Button({label: '검사 결과', variant: 'link', href: '#history'})}에서 조회한 뒤 내려받으세요.</p>`});
}

async function loadCatalog() {
  try {
    catalog = await api('/api/templates');
  } catch (_) { return; }
  $('#data-guide').innerHTML = guide();
  renderTemplates();
  renderSuppliers();
}

function mount() {
  $('#view-data').innerHTML = `<div class="page-grid page-grid--aside">
      ${Section({title: '검사 데이터 가져오기', subtitle: '협력사가 보낸 검사 기록(CSV·XLSX)과 영상을 공통 형식으로 맞춰 저장하고 AI 검사를 실행합니다.', body: `
        <div id="wizard-steps"></div>
        <form id="import-form" class="wizard">
          <div data-panel="0" class="wizard-panel">
            ${Field({label: '협력사 이름', required: true, hint: '저장된 매핑이 있는 협력사를 고르면 열 연결이 자동으로 채워집니다.',
              control: Input({name: 'supplier', placeholder: '예: 파트너 A', required: true, maxlength: 60, list: 'supplier-options', autocomplete: 'off'})})}
            <datalist id="supplier-options"></datalist>
            <div class="upload-grid">
              ${Dropzone({name: 'metadata', label: '검사 기록 파일', hint: hints.metadata, accept: '.csv,.xlsx', required: true, icon: 'file', size: 'lg'})}
              ${Dropzone({name: 'images', label: '검사 영상 · 기준 영상', hint: hints.images, accept: 'image/png,image/jpeg,image/bmp,image/tiff,.bmp,.tif,.tiff', multiple: true, required: true, icon: 'image', size: 'lg'})}
            </div>
            <div class="form-actions">${Button({label: '다음: 열 매핑', variant: 'primary', iconAfter: 'chevron-right', attrs: {id: 'wizard-preview'}})}</div>
          </div>
          <div data-panel="1" class="wizard-panel" hidden>
            <p class="wizard-note" id="mapping-note"></p>
            <div class="mapping-grid" id="mapping"></div>
            <div class="form-actions">${Button({label: '이전', variant: 'ghost', attrs: {'data-goto': '0'}})}${Button({label: '다음: 검증', variant: 'primary', iconAfter: 'chevron-right', attrs: {'data-goto': '2'}})}</div>
          </div>
          <div data-panel="2" class="wizard-panel" hidden>
            <div id="validation-summary"></div>
            <div id="validation-table"></div>
            <div class="wizard-options">
              ${Checkbox({label: '이 협력사의 매핑 저장', name: 'save_template', value: '1', checked: true})}
              ${Field({label: '검사 영역(ROI)', optional: true, hint: '0~1 사이의 x, y, 너비, 높이. 비우면 영상 전체를 검사합니다.', control: Input({name: 'roi', placeholder: '예: 0.1, 0.1, 0.8, 0.8', autocomplete: 'off'})})}
            </div>
            <div class="form-actions">${Button({label: '이전', variant: 'ghost', attrs: {'data-goto': '1'}})}${Button({label: '가져오기 및 분석', variant: 'primary', type: 'submit', attrs: {id: 'submit-import'}})}</div>
          </div>
          <div data-panel="3" class="wizard-panel" id="import-result" hidden></div>
          <p id="import-message" class="form-message" role="status"></p>
        </form>`})}
      ${Section({title: '가져오기 전에 확인하세요', body: '<div id="data-guide"></div>'})}
    </div>
    <div id="data-suppliers"></div>
    <div class="page-grid page-grid--half"><div id="data-templates"></div><div id="data-export"></div></div>`;

  const form = $('#import-form');
  form.querySelectorAll('.ui-dropzone').forEach(bindDropzone);
  form.addEventListener('change', event => {
    const {name} = event.target;
    if (name === 'metadata' || name === 'images') setDropzoneSummary(event.target.closest('.ui-dropzone'), event.target.files, hints[name]);
    if (['metadata', 'supplier', 'images'].includes(name) && wizard.step > 0 && !wizard.done) resetLaterSteps();
    if (event.target.matches('#mapping select')) {
      const sample = form.querySelector(`[data-sample="${event.target.dataset.map}"]`);
      sample.textContent = wizard.preview.first[event.target.value] || '—';
    }
  });
  form.addEventListener('click', event => {
    const target = event.target.closest('button');
    if (!target) return;
    if (target.id === 'wizard-preview') loadPreview(target);
    if (target.dataset.goto) {
      const step = Number(target.dataset.goto);
      if (step === 2) {
        const missing = wizard.preview.required.filter(key => !currentMapping()[key]);
        if (missing.length) return message(`필수 항목을 연결하세요: ${missing.map(key => wizard.preview.fields[key]).join(', ')}`);
        validate();
      }
      message();
      setStep(step);
    }
    if ('wizardReset' in target.dataset) resetWizard();
  });
  form.addEventListener('submit', submitImport);
  $('#view-data').addEventListener('click', event => {
    const target = event.target.closest('[data-use-template]');
    if (!target) return;
    if (wizard.done) resetWizard();
    form.elements.supplier.value = target.dataset.useTemplate;
    resetLaterSteps();
    form.scrollIntoView({behavior: 'smooth', block: 'start'});
    form.elements.supplier.focus({preventScroll: true});
  });
  setStep(0);
  mounted = true;
  loadCatalog();
}

export function renderData() {
  if (!mounted) mount();
  renderSuppliers();
  renderExport();
}
