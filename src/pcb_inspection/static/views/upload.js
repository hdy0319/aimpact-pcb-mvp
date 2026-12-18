import {
  Badge, Button, Card, Dropzone, EmptyState, Section, Table, Tabs, bindDropzone, escape, setDropzoneSummary, showToast,
} from '../components/ui/index.js';
import {mountImporter, refreshImporter, useSupplier} from './importer.js';
import {api, badgeVariant, confidence, config, displayDate, labels, loadItems, route, state, typeNames} from '../store.js';

// 이미지 업로드: every way data comes in. Tab 1 runs the model on images picked here;
// tab 2 is the CSV·XLSX batch import (importer.js).
// YOLO mode takes many single images; 기준 이미지 비교 mode takes one 검사 이미지 + 기준 이미지 pair at a time.

const $ = selector => document.querySelector(selector);
const ACCEPT = 'image/png,image/jpeg,image/bmp,image/tiff,.png,.jpg,.jpeg,.bmp,.tif,.tiff';
const EXTENSIONS = /\.(png|jpe?g|bmp|tiff?)$/i;
const LIMIT = 48 * 1024 * 1024;
const queue = [];
let running = false;
let mounted = false;
let sequence = 0;

const size = bytes => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

function enqueue(test, ref = null) {
  const problem = !EXTENSIONS.test(test.name) || (ref && !EXTENSIONS.test(ref.name)) ? 'PNG·JPG·BMP·TIFF 파일만 검사할 수 있습니다.'
    : test.size + (ref?.size || 0) > LIMIT ? '한 건의 이미지 크기는 48 MB 이하여야 합니다.' : '';
  queue.push({key: ++sequence, test, ref, preview: URL.createObjectURL(test), status: problem ? 'error' : 'ready', error: problem, result: null});
}

function statusBadge(entry) {
  if (entry.status === 'ready') return Badge({label: '대기', variant: 'neutral', dot: true});
  if (entry.status === 'running') return Badge({label: '검사 중', variant: 'info', dot: true});
  if (entry.status === 'error') return Badge({label: '실패', variant: 'ng', dot: true});
  return Badge({label: '완료', variant: 'ok', dot: true});
}

function renderQueue() {
  const counts = {ready: 0, running: 0, done: 0, error: 0};
  queue.forEach(entry => { counts[entry.status] += 1; });
  $('#upload-summary').textContent = queue.length ? `${queue.length}건 · 대기 ${counts.ready} · 완료 ${counts.done} · 실패 ${counts.error}` : '';
  $('#upload-queue').innerHTML = queue.length ? `<ul class="upload-list">${queue.map(entry => {
    const result = entry.result;
    const detail = entry.status === 'error' ? `<span class="upload-item__error">${escape(entry.error)}</span>`
      : result ? `<span class="upload-item__result">${Badge({label: labels[result.ai_result], variant: badgeVariant(result.ai_result), size: 'sm'})}
          <span>${typeNames(result.ai_types)}</span><small>신뢰도 ${confidence(result.score)}${result.ms === null ? '' : ` · ${result.ms.toFixed(0)} ms`}</small></span>`
      : `<span class="upload-item__result muted small">${entry.status === 'running' ? '모델이 이미지를 분석하고 있습니다.' : '검사 시작을 누르면 분석합니다.'}</span>`;
    const action = result ? Button({label: '열기', variant: 'secondary', size: 'sm', iconAfter: 'chevron-right', attrs: {'data-action': 'open-item', 'data-id': result.id}})
      : Button({label: '목록에서 빼기', icon: 'trash', iconOnly: true, variant: 'ghost', size: 'sm', disabled: entry.status === 'running', attrs: {'data-remove': entry.key}});
    return `<li class="upload-item is-${entry.status}">
      <span class="thumb thumb--lg"><img src="${entry.preview}" alt="" onerror="this.hidden=true"></span>
      <span class="upload-item__name"><b>${escape(entry.test.name)}</b><small>${size(entry.test.size + (entry.ref?.size || 0))}${entry.ref ? ` · 기준 ${escape(entry.ref.name)}` : ''}</small></span>
      ${statusBadge(entry)}${detail}<span class="upload-item__action">${action}</span></li>`;
  }).join('')}</ul>` : EmptyState({message: config.singleImage ? '검사할 이미지를 위 영역에 끌어다 놓거나 선택하세요.' : '검사 이미지와 기준 이미지를 고른 뒤 목록에 추가하세요.', icon: 'image'});
  const start = $('#upload-start');
  start.disabled = running || !counts.ready;
  start.querySelector('.ui-button__label').textContent = running ? '검사 중…' : `검사 시작${counts.ready ? ` (${counts.ready}건)` : ''}`;
  $('#upload-clear').disabled = running || !queue.length;
}

async function runQueue() {
  running = true;
  renderQueue();
  let done = 0, failed = 0;
  for (const entry of queue.filter(item => item.status === 'ready')) {
    entry.status = 'running';
    renderQueue();
    try {
      const data = new FormData();
      data.set('image', entry.test);
      if (entry.ref) data.set('reference', entry.ref);
      const {id} = await api('/api/inspect-image', {method: 'POST', body: data});
      entry.result = await api(route(id));
      entry.status = 'done';
      done += 1;
    } catch (error) {
      entry.status = 'error';
      entry.error = error.message;
      failed += 1;
    }
    renderQueue();
  }
  running = false;
  renderQueue();
  if (done) await loadItems().catch(() => {});
  showToast(`${done}건 검사 완료${failed ? ` · 실패 ${failed}건` : ''}`, {tone: failed && !done ? 'danger' : 'default'});
}

function intake() {
  if (config.singleImage) {
    return Dropzone({id: 'upload-images', label: '검사 이미지를 끌어다 놓거나 클릭해서 선택', hint: 'PNG · JPG · BMP · TIFF, 여러 장 선택 가능', accept: ACCEPT, multiple: true, size: 'lg', icon: 'image'});
  }
  return `<div class="pair-intake">
    ${Dropzone({id: 'upload-test', label: '검사 이미지', hint: 'AOI가 촬영한 검사 대상 이미지', accept: ACCEPT, icon: 'image'})}
    ${Dropzone({id: 'upload-ref', label: '기준 이미지 (골든 보드)', hint: '같은 해상도의 정상 보드 이미지', accept: ACCEPT, icon: 'image'})}
    ${Button({label: '검사 목록에 추가', icon: 'plus', variant: 'secondary', disabled: true, attrs: {id: 'upload-add'}})}
  </div>`;
}

function guide() {
  const method = config.singleImage
    ? ['YOLO 단일 이미지 탐지', '이미지 한 장에서 결함 위치, 유형, 점수를 함께 찾습니다. 기준 이미지는 필요 없습니다.']
    : ['기준 이미지 비교', '검사 이미지와 기준(골든) 이미지의 차이에서 결함 후보를 찾고 유형을 분류합니다.'];
  return `<dl class="guide-list">
      <div><dt>검사 방식</dt><dd><b>${method[0]}</b>${method[1]}</dd></div>
      <div><dt>지원 형식</dt><dd>PNG · JPG · BMP · TIFF</dd></div>
      <div><dt>파일 크기</dt><dd>한 건(검사 이미지${config.singleImage ? '' : ' + 기준 이미지'}) 48 MB 이하</dd></div>
      ${config.singleImage ? '' : '<div><dt>해상도</dt><dd>기준 이미지는 검사 이미지와 가로·세로 픽셀 수가 같아야 합니다.</dd></div>'}
      <div><dt>저장</dt><dd>결과는 이 PC의 로컬 DB에 저장됩니다. 같은 이미지는 다시 검사하지 않고 기존 기록을 엽니다.</dd></div>
      <div><dt>모델</dt><dd>${escape(config.modelVersion)}</dd></div>
    </dl>
    ${Card({variant: 'muted', padding: 'sm', className: 'guide-tips', body: `<h3>정확한 결과를 위해</h3><ul>
      <li>박스나 마킹을 그리지 않은 원본 이미지를 올리세요.</li>
      <li>보드 전체가 보이고 기울어지지 않은 이미지가 좋습니다.</li>
      <li>제품코드·로트 같은 정보와 함께 여러 건을 등록하려면 데이터 관리를 이용하세요.</li></ul>`})}
    <div class="guide-actions">${Button({label: '데이터 관리로 이동', variant: 'secondary', href: '#data', iconAfter: 'chevron-right'})}
      ${Button({label: '예제 이미지 받기 (ZIP)', variant: 'link', icon: 'download', href: '/api/demo-package.zip'})}</div>`;
}

function renderRecent() {
  const rows = state.items.filter(item => item.supplier === '직접 검사').slice(0, 8).map(item => `<tr>
    <td><button type="button" class="record-link" data-action="open-item" data-id="${item.id}">${escape(item.image_file)}</button><small>${escape(item.external_id)}</small></td>
    <td>${displayDate(item.inspected_at)}</td>
    <td>${Badge({label: labels[item.ai_result], variant: badgeVariant(item.ai_result), size: 'sm'})}</td>
    <td>${typeNames(item.ai_types)}</td><td class="is-end">${confidence(item.score)}</td>
    <td>${item.final_result ? Badge({label: `최종 ${labels[item.final_result]}`, variant: badgeVariant(item.final_result), size: 'sm'}) : Badge({label: '검토 대기', variant: 'neutral', size: 'sm'})}</td></tr>`);
  $('#upload-recent').innerHTML = Section({title: '최근 업로드 검사', subtitle: '이 화면에서 직접 올린 이미지', more: {href: '#history', label: '검사 결과 전체'}, variant: 'flush',
    body: Table({variant: 'compact', rows, empty: '아직 직접 올린 검사 이미지가 없습니다.', caption: '최근 업로드 검사',
      columns: [{label: '파일 · 검사 ID'}, {label: '검사 일시'}, {label: 'AI 판정'}, {label: '불량 유형'}, {label: 'AI 신뢰도', align: 'end'}, {label: '담당자 판정'}]})});
}

function renderTabs() {
  $('#upload-tabs').innerHTML = Tabs({name: 'upload', value: state.uploadTab, label: '업로드 방식', items: [
    {value: 'images', label: '이미지 검사'}, {value: 'import', label: '검사 기록 일괄 가져오기 (CSV·XLSX)'}]});
  $('#upload-images-panel').hidden = state.uploadTab !== 'images';
  $('#upload-import-panel').hidden = state.uploadTab !== 'import';
}

function mount() {
  $('#view-upload').innerHTML = `<div id="upload-tabs" class="page-tabs"></div><div id="upload-images-panel" class="view"><div class="page-grid page-grid--aside">
      ${Section({title: '검사 이미지 올리기', subtitle: config.singleImage ? '여러 장을 한 번에 올리면 차례로 검사합니다.' : '검사 이미지와 기준 이미지를 한 쌍씩 추가합니다.',
        actions: '<span class="ui-section__meta" id="upload-summary"></span>',
        body: `${intake()}<div id="upload-queue" class="upload-queue"></div>
          <div class="form-actions">${Button({label: '목록 비우기', variant: 'ghost', attrs: {id: 'upload-clear'}})}${Button({label: '검사 시작', icon: 'scan', variant: 'primary', attrs: {id: 'upload-start'}})}</div>`})}
      ${Section({title: '업로드 안내', body: guide()})}
    </div><div id="upload-recent"></div></div><div id="upload-import-panel" hidden></div>`;
  mountImporter($('#upload-import-panel'));
  document.querySelectorAll('#view-upload .ui-dropzone').forEach(bindDropzone);
  const root = $('#view-upload');
  root.addEventListener('change', event => {
    const input = event.target;
    if (input.id === 'upload-images') {
      [...input.files].forEach(file => enqueue(file));
      input.value = '';
      renderQueue();
    }
    if (input.id === 'upload-test' || input.id === 'upload-ref') {
      setDropzoneSummary(input.closest('.ui-dropzone'), input.files, input.id === 'upload-test' ? 'AOI가 촬영한 검사 대상 이미지' : '같은 해상도의 정상 보드 이미지');
      $('#upload-add').disabled = !($('#upload-test').files.length && $('#upload-ref').files.length);
    }
  });
  root.addEventListener('click', event => {
    const target = event.target.closest('button');
    if (!target) return;
    if (target.dataset.tab === 'upload') { state.uploadTab = target.dataset.value; renderTabs(); return; }
    if (target.id === 'upload-add') {
      enqueue($('#upload-test').files[0], $('#upload-ref').files[0]);
      for (const id of ['upload-test', 'upload-ref']) {
        const input = $(`#${id}`);
        input.value = '';
        setDropzoneSummary(input.closest('.ui-dropzone'), [], id === 'upload-test' ? 'AOI가 촬영한 검사 대상 이미지' : '같은 해상도의 정상 보드 이미지');
      }
      target.disabled = true;
      renderQueue();
    }
    if (target.dataset.remove) {
      const index = queue.findIndex(entry => entry.key === Number(target.dataset.remove));
      if (index >= 0) URL.revokeObjectURL(queue.splice(index, 1)[0].preview);
      renderQueue();
    }
    if (target.id === 'upload-clear') {
      queue.splice(0).forEach(entry => URL.revokeObjectURL(entry.preview));
      renderQueue();
    }
    if (target.id === 'upload-start' && !running) runQueue();
  });
  mounted = true;
}

export function renderUpload() {
  if (!mounted) mount();
  renderTabs();
  renderQueue();
  renderRecent();
  refreshImporter();
  if (state.pendingSupplier) { useSupplier(state.pendingSupplier); state.pendingSupplier = null; }
}
