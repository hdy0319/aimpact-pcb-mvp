import {Badge, EmptyState, Section, Table, escape} from '../components/ui/index.js';
import {LineLegend, mountLineChart} from '../components/charts/line-chart.js';
import {api, dayOf, needsReview, percent1, shiftDay, state, typeColor} from '../store.js';

// 모델 관리: the model that is loaded right now, how it scored on the held-out test, and how it is doing here.

const $ = selector => document.querySelector(selector);
let card = null;
let failed = false;

const rate = ([hit, total]) => `${percent1(hit / total)}`;
const fraction = ([hit, total]) => `${hit.toLocaleString()}/${total.toLocaleString()}`;
const thresholdSource = {validation: '검증 세트에서 선택', manual: '실행 옵션으로 지정', default: '기본값 · 검증 결과 없음'};

function info() {
  const rows = [
    ['모델 버전', `<b>${escape(card.version)}</b>`],
    ['방식', escape(card.method)],
    ['입력', escape(card.input)],
    ['실행 장치', escape(card.device)],
    ['신뢰도 기준값', card.threshold === null ? '—' : `<b>${card.threshold.toFixed(2)}</b> <small>${thresholdSource[card.threshold_source]}</small>`],
    ['학습 데이터', card.dataset ? `DeepPCB · 학습 ${card.dataset.train.toLocaleString()} · 검증 ${card.dataset.validation.toLocaleString()} · 테스트 ${card.dataset.test.toLocaleString()}` : '—'],
    ['가중치 파일', card.weights ? `${escape(card.weights.file)} <small>${(card.weights.bytes / 1024 / 1024).toFixed(1)} MB</small>` : '—'],
    ['SHA-256', card.weights ? `<code title="${card.weights.sha256}">${card.weights.sha256.slice(0, 16)}…</code>` : '—'],
  ];
  return Section({title: '현재 모델', actions: Badge({label: card.mode === 'yolo' ? '단일 이미지 탐지' : '기준 이미지 비교', variant: 'info'}),
    body: `<dl class="info-list">${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>
      <p class="guide-note">모델을 바꾸려면 새 가중치를 검증·테스트 평가(<code>scripts/evaluate_detector.py</code>)한 뒤 서버를 다시 시작하세요. 평가 결과의 가중치 해시가 맞아야 신뢰도 기준값이 적용됩니다.</p>`});
}

function operations() {
  const items = state.items;
  const timed = items.filter(item => item.ms !== null && item.ms !== undefined);
  const done = items.filter(item => item.final_result && item.ai_result !== 'WAIT');
  const agree = done.filter(item => item.final_result === item.ai_result).length;
  const today = new Date().toISOString().slice(0, 10);
  const week = items.filter(item => dayOf(item) > shiftDay(today, -7)).length;
  const stat = (label, value, hint = '') => `<div class="mini-stat"><span>${label}</span><b>${value}</b>${hint ? `<small>${hint}</small>` : ''}</div>`;
  return Section({title: '운영 현황', subtitle: '이 서버에 저장된 검사 기록 기준',
    body: `<div class="mini-stats mini-stats--2">
      ${stat('AI 처리 건수', items.length.toLocaleString(), `최근 7일 ${week}건`)}
      ${stat('평균 추론 시간', timed.length ? `${(timed.reduce((sum, item) => sum + item.ms, 0) / timed.length).toFixed(1)} ms` : '—', 'CPU 한 장 기준')}
      ${stat('AI 평균 정확도', done.length ? percent1(agree / done.length) : '—', `담당자 최종판정 ${agree}/${done.length}건 일치`)}
      ${stat('재검토 필요', items.filter(needsReview).length.toLocaleString(), `기준 AI 신뢰도 ${Math.round(state.cutoff * 100)}% · 설정에서 변경`)}
    </div>`});
}

function testMetrics() {
  const evaluation = card.evaluation;
  if (!evaluation) {
    return Section({title: '테스트 성능', body: EmptyState({message: '이 가중치의 평가 결과가 없습니다. scripts/evaluate_detector.py로 평가하면 여기에 표시됩니다.', icon: 'chart'})});
  }
  const s = evaluation.summary;
  const tile = (label, value, hint) => `<div class="metric-tile"><span>${label}</span><b>${value}</b><small>${hint}</small></div>`;
  const tiles = evaluation.kind === 'detection' ? [
    tile('위치 재현율', rate(s.location_recall), `결함 ${fraction(s.location_recall)}개 위치 일치`),
    tile('위치·유형 재현율', rate(s.type_recall), `결함 ${fraction(s.type_recall)}개 유형까지 일치`),
    tile('정밀도', percent1(s.precision), '검출 중 실제 결함 비율'),
    tile('F1', s.f1.toFixed(3), '정밀도·재현율 조화평균'),
    tile('mAP50 / 50–95', `${s.map50.toFixed(3)} / ${s.map50_95.toFixed(3)}`, '표준 객체 탐지 지표'),
    tile('정상 기판 오검출', `${fraction(s.controls_flagged)}장`, '기준 이미지 대조군에서 1건 이상 검출'),
  ] : [
    tile('불량 기판 재현율', percent1(s.recall), '불량 이미지 중 불량으로 판정'),
    tile('불량 판정 정밀도', percent1(s.precision), '불량 판정 중 실제 불량'),
    tile('F1', s.f1.toFixed(3), '이미지 단위'),
    tile('유형 F1', s.type_f1.toFixed(3), '결함 후보의 유형 분류'),
    tile('추론 시간', s.cpu_ms_median ? `${s.cpu_ms_median} ms` : '—', 'CPU 중앙값'),
  ];
  const subtitle = evaluation.kind === 'detection'
    ? `DeepPCB 테스트 ${evaluation.images}장 + 정상 대조군 ${evaluation.controls}장 · IoU ${evaluation.iou} · 기준값 ${evaluation.selected.toFixed(2)}`
    : `DeepPCB 테스트 ${evaluation.images}쌍 · 기준값 ${evaluation.selected}`;
  return Section({title: '테스트 성능', subtitle, body: `<div class="metric-tiles">${tiles.join('')}</div>`});
}

function byType() {
  const evaluation = card.evaluation;
  if (!evaluation) return '';
  const rows = evaluation.by_type.map(row => {
    const recall = row.tp / (row.tp + row.fn || 1), precision = row.tp / (row.tp + row.fp || 1);
    const bar = value => `<span class="progress progress--inline"><i style="width:${value * 100}%;background:${typeColor(row.id)}"></i></span>${percent1(value)}`;
    return `<tr><td><span class="legend-key"><i style="background:${typeColor(row.id)}"></i>${escape(state.classes[row.id] || row.id)}</span></td>
      <td class="is-end">${row.tp}</td><td class="is-end">${row.fp}</td><td class="is-end">${row.fn}</td><td>${bar(recall)}</td><td>${bar(precision)}</td></tr>`;
  });
  return Section({title: '유형별 성능', subtitle: 'TP 맞게 찾음 · FP 잘못 찾음 · FN 놓침', variant: 'flush',
    body: Table({variant: 'compact', rows, minWidth: 560, caption: '유형별 테스트 성능',
      columns: [{label: '불량 유형'}, {label: 'TP', align: 'end'}, {label: 'FP', align: 'end'}, {label: 'FN', align: 'end'}, {label: '재현율'}, {label: '정밀도'}]})});
}

function thresholdChart() {
  if (!card.evaluation?.grid.length) return '';
  return Section({title: '신뢰도 기준값 선택 근거', subtitle: `검증 세트에서 F1이 가장 높은 ${card.evaluation.selected.toFixed(2)}를 골랐습니다. 기준을 높이면 오검출은 줄고 놓치는 결함은 늘어납니다.`,
    className: 'model-wide', body: `${LineLegend(gridSeries())}<div class="chart-line" id="threshold-chart"></div>`});
}

function gridSeries() {
  const grid = card.evaluation.grid;
  return [
    {key: 'f1', label: 'F1', color: 'var(--series-1)', values: grid.map(row => row.f1)},
    {key: 'precision', label: '정밀도', color: 'var(--series-2)', values: grid.map(row => row.precision)},
    {key: 'recall', label: '재현율', color: 'var(--series-3)', values: grid.map(row => row.recall)},
  ];
}

function mountChart() {
  const chart = $('#threshold-chart');
  if (!chart) return;
  mountLineChart(chart, {caption: '검증 세트 기준값별 성능', labels: card.evaluation.grid.map(row => row.confidence.toFixed(2)),
    series: gridSeries(), format: value => percent1(value), marker: card.evaluation.grid.findIndex(row => row.confidence === card.evaluation.selected)});
}

export async function renderModel() {
  const root = $('#view-model');
  if (!card && !failed) {
    root.innerHTML = `<div class="page-grid page-grid--half">${Section({title: '현재 모델', state: 'loading'})}${Section({title: '운영 현황', state: 'loading'})}</div>`;
    try { card = await api('/api/model'); } catch (error) { failed = true; root.innerHTML = Section({title: '현재 모델', body: EmptyState({message: error.message})}); return; }
  }
  if (!card) return;
  root.innerHTML = `<div class="page-grid page-grid--half">${info()}${operations()}</div>
    ${testMetrics()}
    <div class="page-grid page-grid--model">${byType()}${thresholdChart()}</div>`;
  mountChart();
}

export function resizeModel() {
  if (card && !$('#view-model').hidden) mountChart();
}

