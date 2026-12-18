import {Checkbox, Field, Input, Section, showToast} from '../components/ui/index.js';
import {api, loadItems, percent, state} from '../store.js';

// 설정: 재검토 기준 and AI 자동 확정, stored on the server so every screen and viewer agrees.

const $ = selector => document.querySelector(selector);

export function renderSettings() {
  $('#view-settings').innerHTML = `<div class="settings-grid">${Section({title: '재검토 기준', body: `
    <div class="cutoff">
      ${Field({label: 'AI 신뢰도 기준', control: `<output id="cutoff-value" for="cutoff">${percent(state.cutoff)}</output>${Input({id: 'cutoff', type: 'range', min: 30, max: 95, value: Math.round(state.cutoff * 100)})}`,
        hint: '이 값보다 AI 신뢰도가 낮거나 신뢰도가 없는 건만 담당자가 검토합니다.'})}
      ${Checkbox({label: '기준 이상인 AI 판정은 자동으로 확정', id: 'auto-confirm', checked: state.autoConfirm})}
    </div>`})}</div>`;
}

async function save() {
  const cutoff = Number($('#cutoff').value) / 100, enabled = $('#auto-confirm').checked;
  try {
    const result = await api('/api/settings', {method: 'PUT', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({review_cutoff: cutoff, auto_confirm: enabled})});
    await loadItems();
    showToast(`설정을 저장했습니다.${result.confirmed ? ` ${result.confirmed}건을 AI 판정으로 확정했습니다.` : ''}`);
  } catch (error) { showToast(error.message, {tone: 'danger'}); renderSettings(); }
}

export function bindSettings() {
  const root = $('#view-settings');
  root.addEventListener('input', event => {
    if (event.target.id === 'cutoff') $('#cutoff-value').textContent = percent(Number(event.target.value) / 100);
  });
  root.addEventListener('change', event => {
    if (event.target.id === 'cutoff' || event.target.id === 'auto-confirm') save();
  });
}
