import { fanCurveStages, fanRulePlan, fanSpeedError, mappedSpeed, supportedSpeed } from './fan-speed.js';

// A read-only view of the same bounded curve and mapping used by fan rules.
export function fanCurveView(rule, source, temperature, reportedSpeed, reportedRunning, condition) {
  if (rule.speedMode !== 'curve' || fanSpeedError(rule)) return null;
  const average = Number.isFinite(temperature) ? temperature : null;
  const startsAt = rule.desiredTemperature + rule.startGap;
  const fullAt = rule.desiredTemperature + rule.fullSpeedGap;
  const padding = Math.max(0.2, (fullAt - startsAt) * 0.1);
  const temperatureGate = condition?.action === 'temperature' && Number.isFinite(condition.threshold);
  const stopAt = temperatureGate && Number.isFinite(condition.stopThreshold) ? condition.stopThreshold : condition?.threshold;
  // The engine's demand preserves hysteresis; a fan's reported power may instead
  // reflect a manual hold, another rule, or a command still awaiting feedback.
  const transition = temperatureGate ? condition.demand === true ? stopAt : condition.threshold : null;
  const low = Math.min(startsAt, average ?? startsAt, temperatureGate ? stopAt : startsAt) - padding;
  const high = Math.max(fullAt, average ?? fullAt, temperatureGate ? condition.threshold : fullAt) + padding;
  const stages = fanCurveStages(rule, source);
  const requested = average === null ? null : fanRulePlan({ ...rule, action: 'cooling' },
    { temperature: average, hvacState: 'cooling' }).speed;
  const setting = requested === null ? null : supportedSpeed(source, requested, rule.minimumSpeed, rule.maximumSpeed);
  const mapping = mappedSpeed(source?.speedMapping, setting);
  let points = stages ? stages.flatMap((stage) => [
    [stage.from ?? low, stage.commandMin], [stage.through ?? high, stage.commandMin],
  ]) : [[low, rule.minimumSpeed], [startsAt, rule.minimumSpeed], [fullAt, rule.maximumSpeed], [high, rule.maximumSpeed]];
  const speedAt = (at) => {
    const speed = fanRulePlan({ ...rule, action: 'cooling' }, { temperature: at, hvacState: 'cooling' }).speed;
    return stages ? supportedSpeed(source, speed, rule.minimumSpeed, rule.maximumSpeed) : speed;
  };
  let offThrough = null;
  if (temperatureGate) {
    offThrough = transition;
    points = [[low, 0], [transition, 0], [transition, speedAt(transition)],
      ...points.filter(([at]) => at >= transition)];
  } else if (condition?.demand === false) {
    offThrough = high;
    points = [[low, 0], [high, 0]];
  }
  const shown = stages?.length > 10 ? Array.from({ length: 10 }, (_, i) => stages[Math.round(i * (stages.length - 1) / 9)]) : stages;
  const levels = shown ? shown.map((stage) => ({ value: stage.commandMin, label: stage.mapping.label })) :
    [...new Set(Array.from({ length: 5 }, (_, i) => rule.minimumSpeed + i / 4 * (rule.maximumSpeed - rule.minimumSpeed)))]
      .map((value) => ({ value, label: Number(value.toFixed(1)) + '%' }));
  const reportedRange = mappedSpeed(source?.speedMapping, reportedSpeed);
  const reportedStage = stages?.find((stage) => stage.mapping === reportedRange);
  const reportedOff = reportedRunning === false;
  const reported = reportedOff ? 0 : Number.isFinite(reportedSpeed) ? stages ? reportedStage?.commandMin ?? null :
    reportedSpeed >= rule.minimumSpeed && reportedSpeed <= rule.maximumSpeed ? reportedSpeed : null : null;
  const demandKnown = !condition || typeof condition.demand === 'boolean';
  const current = average === null || !demandKnown ? null : condition?.demand === false ? 0 : stages ? setting : requested;
  return { low, high, startsAt, fullAt, minimum: rule.minimumSpeed, maximum: rule.maximumSpeed,
    points, levels, mapped: Boolean(stages), average, requested, setting, settingLabel: mapping?.label ?? null,
    current, reported, reportedOff, offThrough, temperatureGate, stopAt,
    threshold: temperatureGate ? condition.threshold : null, inclusive: condition?.inclusive === true,
    demand: condition?.demand,
    reportedOutside: !reportedOff && Number.isFinite(reportedSpeed) && reported === null };
}

export function drawFanCurve(host, view, formatTemperature, unit) {
  const width = host.clientWidth;
  if (width < 120) return;
  const height = Math.max(240, view.levels.length * 19 + 80);
  const left = view.mapped ? 78 : 64; const right = width - 16; const top = 26; const bottom = height - 42;
  const runningBottom = bottom - 32; const offRow = bottom - 6;
  const x = (value) => left + (value - view.low) / (view.high - view.low) * (right - left);
  const y = (value) => value === 0 ? offRow : view.maximum === view.minimum ? (top + runningBottom) / 2 :
    runningBottom - 9 - (value - view.minimum) / (view.maximum - view.minimum) * (runningBottom - top - 18);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
  svg.setAttribute('role', 'img'); svg.setAttribute('focusable', 'false');
  svg.setAttribute('aria-label', (view.mapped ? 'Mapped fan settings' : 'Requested fan percentage') +
    ' by room temperature. Rule limits ' + view.minimum + ' to ' + view.maximum + ' percent. ' +
    (view.average === null ? 'Current room temperature is unavailable.' : 'Room average ' + formatTemperature(view.average) + '. ') +
    (view.current === null ? '' : 'Curve point ' + view.current.toFixed(1) + ' percent. ') +
    (view.offThrough === null ? 'Off is a separate row below the running-speed curve. ' : 'The dashed curve at zero shows the rule’s off range. ') +
    (view.reportedOff ? 'Hollow marker shows the fan is off.' : view.reported === null ? '' : 'Hollow marker shows the reported setting.'));
  const add = (tag, attrs, value) => {
    const node = document.createElementNS(svg.namespaceURI, tag);
    for (const [key, val] of Object.entries(attrs)) node.setAttribute(key, String(val));
    if (value !== undefined) node.textContent = value;
    svg.append(node); return node;
  };
  for (const level of view.levels) {
    add('line', { x1: left, x2: right, y1: y(level.value), y2: y(level.value), class: 'fan-curve-grid' });
    const label = level.label.length > 11 ? level.label.slice(0, 10) + '…' : level.label;
    const text = add('text', { x: left - 9, y: y(level.value) + 4, 'text-anchor': 'end', class: 'fan-curve-axis' }, label);
    const title = document.createElementNS(svg.namespaceURI, 'title'); title.textContent = level.label; text.append(title);
  }
  add('line', { x1: left, x2: right, y1: offRow, y2: offRow, class: 'fan-curve-grid fan-curve-off-line' });
  add('text', { x: left - 9, y: offRow + 4, 'text-anchor': 'end', class: 'fan-curve-axis fan-curve-off-label' }, 'Off · 0%');
  const path = (points) => points.map(([temperature, speed], index) => (index ? 'L' : 'M') + x(temperature).toFixed(2) + ' ' + y(speed).toFixed(2)).join(' ');
  const d = path(view.points);
  const baseline = view.offThrough === null ? runningBottom : offRow;
  add('path', { d: d + ' L' + right + ' ' + baseline + ' L' + left + ' ' + baseline + ' Z', class: 'fan-curve-area' });
  if (view.offThrough !== null) {
    add('path', { d: path([[view.low, 0], [view.offThrough, 0]]), class: 'fan-curve-line fan-curve-off-segment' });
    if (view.offThrough < view.high) add('path', { d: path(view.points.slice(1)), class: 'fan-curve-line' });
  } else add('path', { d, class: 'fan-curve-line' });
  const ticks = width < 320 ? [view.low, view.high] : [view.low, (view.low + view.high) / 2, view.high];
  const tickY = bottom + 19;
  const tickLabels = ticks.map((value, index) => add('text', { x: x(value), y: tickY,
    'text-anchor': index === 0 ? 'start' : index === ticks.length - 1 ? 'end' : 'middle',
    class: 'fan-curve-axis fan-curve-tick' }, formatTemperature(value)));
  const axisTitle = add('text', { x: (left + right) / 2, y: height - 3, 'text-anchor': 'middle',
    class: 'fan-curve-axis fan-curve-title' }, 'Room average · °' + unit);
  let averageLabel;
  if (view.average !== null) {
    const nowX = x(view.average);
    add('line', { x1: nowX, x2: nowX, y1: top, y2: bottom, class: 'fan-curve-now' });
    add('text', { x: Math.max(left + 15, Math.min(right - 15, nowX)), y: 14,
      'text-anchor': 'middle', class: 'fan-curve-axis fan-curve-now-label' }, 'Now');
    averageLabel = add('text', { x: nowX, y: tickY, 'text-anchor': 'middle',
      class: 'fan-curve-axis fan-curve-average' }, formatTemperature(view.average));
    if (view.reported !== null) add('circle', { cx: nowX, cy: y(view.reported), r: 7,
      class: 'fan-curve-reported', 'data-speed': view.reported });
    if (view.current !== null) add('circle', { cx: nowX, cy: y(view.current), r: 4,
      class: 'fan-curve-current', 'data-speed': view.current });
  } else if (view.reportedOff) {
    // Off is known independently of the room temperature; do not invent an x-axis reading.
    const marker = add('circle', { cx: (left + right) / 2, cy: offRow, r: 7,
      class: 'fan-curve-reported', 'data-speed': 0, 'data-temperature-unavailable': true });
    const title = document.createElementNS(svg.namespaceURI, 'title');
    title.textContent = 'Fan reports Off; room temperature unavailable.'; marker.append(title);
  }
  host.replaceChildren(svg);
  if (!averageLabel) return;

  // Measure the rendered text so the current reading clears the ticks in either unit.
  const bounds = averageLabel.getBBox();
  const start = Math.max(2, Math.min(bounds.x, width - bounds.width - 2));
  const crowded = tickLabels.some((tick) => {
    const box = tick.getBBox();
    return start < box.x + box.width + 6 && start + bounds.width + 6 > box.x;
  });
  if (start !== bounds.x) averageLabel.setAttribute('dx', start - bounds.x);
  if (crowded) {
    const extra = Math.ceil(bounds.height) + 4;
    averageLabel.setAttribute('y', tickY + extra);
    axisTitle.setAttribute('y', height + extra - 3);
    svg.setAttribute('viewBox', '0 0 ' + width + ' ' + (height + extra));
  }
}


