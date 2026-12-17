import {Field, Input, Section} from '../components/ui/index.js';
import {percent, state} from '../store.js';

// 설정: the review cutoff that used to live inside 품질 현황.

const $ = selector => document.querySelector(selector);

export function renderSettings() {
  $('#view-settings').innerHTML = `<div class="settings-grid">${Section({title: '재검토 기준', subtitle: '이 브라우저에 저장됩니다.', body: `
    <div class="cutoff">
      ${Field({label: 'AI 신뢰도 기준', control: `<output id="cutoff-value" for="cutoff">${percent(state.cutoff)}</output>${Input({id: 'cutoff', type: 'range', min: 30, max: 95, value: Math.round(state.cutoff * 100)})}`,
        hint: 'AI 신뢰도가 이 값보다 낮거나 신뢰도가 없는 미검토 건을 재검토 필요로 분류합니다.'})}
    </div>`})}</div>`;
}

export function bindSettings(onChange) {
  $('#view-settings').addEventListener('input', event => {
    if (event.target.id !== 'cutoff') return;
    state.cutoff = Number(event.target.value) / 100;
    $('#cutoff-value').textContent = percent(state.cutoff);
    try { localStorage.setItem('aimpact-cutoff', String(state.cutoff)); } catch (_) {}
    onChange();
  });
}
