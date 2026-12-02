const countFormatter = new Intl.NumberFormat('en-US');
const rateFormatter = new Intl.NumberFormat('en-US', {
  style: 'percent',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const dateFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

export const formatCount = count => countFormatter.format(count);
export const formatRate = rate => rate == null ? '—' : rateFormatter.format(rate);
export const formatDate = date => dateFormatter.format(new Date(date));

export function shiftDate(date, days) {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

export function formatRange(from, to, includeYear = false) {
  const label = from === to ? formatDate(from) : `${formatDate(from)} – ${formatDate(to)}`;
  if (!includeYear) return label;
  if (from.slice(0, 4) === to.slice(0, 4)) return `${label}, ${to.slice(0, 4)}`;
  return `${formatDate(from)}, ${from.slice(0, 4)} – ${formatDate(to)}, ${to.slice(0, 4)}`;
}

export async function loadUsage(filters, signal, file) {
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
  const request = { signal };
  if (file) {
    request.method = 'POST';
    request.body = new FormData();
    request.body.append('file', file);
  }

  const response = await fetch('/api/usage' + (query.size ? '?' + query : ''), request);
  if (!response.ok) {
    if (response.status === 413) throw new Error('Choose a JSON file no larger than 5 MB.');
    const detail = response.headers.get('content-type')?.includes('application/problem+json')
      ? (await response.json()).detail
      : null;
    throw new Error(detail || `Request failed (HTTP ${response.status}).`);
  }
  return response.json();
}

function dailyTotals(rows) {
  const totals = new Map();
  for (const row of rows) {
    const day = totals.get(row.date) ?? { requests: 0, errors: 0 };
    day.requests += row.requests;
    day.errors += row.errors;
    totals.set(row.date, day);
  }
  return totals;
}

export function dailyTrend({ from, to, rows }) {
  const first = [from, shiftDate(to, -29)].sort().at(-1);
  const totals = dailyTotals(rows);
  const days = [];
  for (let date = first; date <= to; date = shiftDate(date, 1)) {
    const total = totals.get(date);
    days.push({ date, rate: total?.requests ? total.errors / total.requests : null });
  }
  return days;
}

export function weeklyComparison({ from, to, rows, serviceSummaries, dataNotices }) {
  const priorStart = shiftDate(to, -13);
  const latestStart = shiftDate(to, -6);
  if (from > priorStart) return null;

  const comparisons = [];
  for (const { service } of serviceSummaries) {
    const hasConflict = dataNotices.some(
      notice => notice.service === service && notice.code === 'conflicting_records' && notice.date >= priorStart,
    );
    if (hasConflict) continue;
    const days = dailyTotals(rows.filter(row => row.service === service && row.date >= priorStart));
    if (days.size !== 14) continue;

    const prior = { requests: 0, errors: 0 };
    const latest = { requests: 0, errors: 0 };
    for (const [date, totals] of days) {
      const period = date < latestStart ? prior : latest;
      period.requests += totals.requests;
      period.errors += totals.errors;
    }
    if (!prior.requests || !latest.requests) continue;

    const priorRate = prior.errors / prior.requests;
    const latestRate = latest.errors / latest.requests;
    comparisons.push({ service, priorRate, latestRate, change: (latestRate - priorRate) * 100 });
  }
  comparisons.sort((a, b) => b.change - a.change);
  return {
    service: comparisons[0],
    priorRange: formatRange(priorStart, shiftDate(latestStart, -1)),
    latestRange: formatRange(latestStart, to),
  };
}
