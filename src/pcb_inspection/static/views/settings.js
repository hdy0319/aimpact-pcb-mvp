import {Field, Input, Section} from '../components/ui/index.js';
import {percent, state} from '../store.js';

// 설정: the review cutoff that used to live inside 품질 현황.

const $ = selector => document.querySelector(selector);

export function renderSettings() {
  $('#view-settings').innerHTML = `<div class="settings-grid">${Section({title: '담당자 확인 기준', subtitle: '이 브라우저에 저장됩니다.', body: `
    <div class="cutoff">
      ${Field({label: '낮은 점수 기준', control: `<output id="cutoff-value" for="cutoff">${percent(state.cutoff)}</output>${Input({id: 'cutoff', type: 'range', min: 30, max: 95, value: Math.round(state.cutoff * 100)})}`,
        hint: '점수가 이 값보다 낮거나 점수가 없는 미검토 건을 확인 필수(재검토)로 표시합니다.'})}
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
