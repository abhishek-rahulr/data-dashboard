import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Activity, ArrowDown, ArrowDownUp, ArrowUp, ArrowUpRight, CalendarDays, ChevronDown,
  CircleAlert, Database, ListFilter, Radio, ShieldAlert, Upload,
} from 'lucide-react';
import { dailyTrend, formatCount, formatDate, formatRange, formatRate, loadUsage, weeklyComparison } from './usage';
import './styles.css';

const allUsage = { service: '', from: '', to: '' };

function App() {
  const [snapshot, setSnapshot] = useState(null);
  const [draft, setDraft] = useState(null);
  const [view, setView] = useState('summary');
  const [error, setError] = useState('');
  const [pending, setPending] = useState('Loading the default dataset…');
  const activeRequest = useRef(null);

  const requestUsage = useCallback(async (file, filters, switchingDataset = false) => {
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    setError('');
    setPending(switchingDataset
      ? (file ? `Loading ${file.name}…` : 'Loading the default dataset…')
      : 'Applying filters…');

    try {
      const data = await loadUsage(filters, controller.signal, file);
      if (controller.signal.aborted) return;
      setSnapshot({ data, file, filters });
      if (switchingDataset) setDraft({ from: data.from, to: data.to });
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(file && switchingDataset ? `Couldn’t open ${file.name}. ${cause.message}` : cause.message);
      }
    } finally {
      if (!controller.signal.aborted) setPending('');
    }
  }, []);

  useEffect(() => {
    requestUsage(null, allUsage, true);
    return () => activeRequest.current?.abort();
  }, [requestUsage]);

  const { data, file, filters = allUsage } = snapshot ?? {};

  function applyFilters(next) {
    if (pending || (next.service === filters.service && next.from === filters.from && next.to === filters.to)) return;
    requestUsage(file, next);
  }

  function selectService(service) {
    applyFilters({ ...filters, service });
  }

  function selectFile(event) {
    const input = event.currentTarget;
    const selectedFile = input.files?.[0];
    input.value = '';
    if (selectedFile) requestUsage(selectedFile, allUsage, true);
  }

  return <>
    <header className="masthead">
      <div className="wrap header-inner">
        <div className="brand"><span className="brand-mark"><Activity size={23} /></span> Service Monitor</div>
        <span className="header-label">Operations</span>
      </div>
    </header>
    <main className="wrap">
      <div className="page-head">
        <div>
          <h1>Usage overview</h1>
          <p>Traffic, errors, and reporting coverage across your services.</p>
        </div>
        <div className="filter">
          <label htmlFor="service">Filter by service</label>
          <div className="select-shell">
            <ListFilter size={17} aria-hidden="true" />
            <select id="service" disabled={!data || Boolean(pending)} value={filters.service}
              onChange={event => selectService(event.target.value)}>
              <option value="">All services</option>
              {data?.services.map(name => <option key={name} value={name}>{name}</option>)}
            </select>
            <ChevronDown size={15} aria-hidden="true" />
          </div>
        </div>
      </div>
      <section className="panel dataset-panel" aria-label="Dataset">
        <div className="dataset-row">
          <div className="dataset-info">
            <span className="metric-icon"><Database size={18} aria-hidden="true" /></span>
            <div className="dataset-name">
              <p>Dataset</p>
              <strong>{snapshot ? file?.name ?? 'Default dataset' : 'No dataset loaded'}</strong>
            </div>
          </div>
          <div className="dataset-actions">
            <label className="upload-button button-secondary">
              <input className="visually-hidden" type="file" accept=".json,application/json"
                aria-label="Choose JSON file" onChange={selectFile} />
              <Upload size={16} aria-hidden="true" /> Choose JSON file
            </label>
            {(file || (!snapshot && !pending)) && <button type="button" className="button-secondary"
              disabled={Boolean(pending)} onClick={() => requestUsage(null, allUsage, true)}>Use default dataset</button>}
          </div>
        </div>
        {pending && <p className="dataset-status" role="status">{pending}</p>}
        {error && <p className="dataset-error" role="alert">{error}{data && ' The dashboard still shows the previous results.'}</p>}
      </section>
      {data && draft && <form className="date-filter" onSubmit={event => {
        event.preventDefault();
        applyFilters({ ...filters, ...draft });
      }}>
        <label htmlFor="date-from">From <input id="date-from" type="date" required disabled={Boolean(pending)} value={draft.from}
          min={data.datasetFrom} max={draft.to || data.datasetTo}
          onChange={event => setDraft({ ...draft, from: event.target.value })} /></label>
        <label htmlFor="date-to">To <input id="date-to" type="date" required disabled={Boolean(pending)} value={draft.to}
          min={draft.from || data.datasetFrom} max={data.datasetTo}
          onChange={event => setDraft({ ...draft, to: event.target.value })} /></label>
        <button type="submit" className="button" disabled={Boolean(pending)}>Apply dates</button>
        <button type="button" className="button-secondary" disabled={Boolean(pending)} onClick={() => {
          setDraft({ from: data.datasetFrom, to: data.datasetTo });
          applyFilters({ ...filters, from: '', to: '' });
        }}>Reset dates</button>
      </form>}
      {data && <Dashboard data={data} onSelectService={selectService} view={view} onViewChange={setView} />}
    </main>
  </>;
}

function Dashboard({ data, onSelectService, view, onViewChange }) {
  const { from, to, totals, serviceSummaries, selectedService } = data;
  return <>
    <div className="period">
      <CalendarDays size={16} aria-hidden="true" />
      <span>{formatRange(from, to, true)}</span>
      <span className="divider" />
      <span>{selectedService || `${serviceSummaries.length} services`}</span>
    </div>
    <section className="metrics" aria-label="Key metrics">
      <Metric icon={Radio} title="Total requests" value={formatCount(totals.requests)} detail="Recorded in this period" />
      <Metric icon={ShieldAlert} title="Failed requests" value={formatCount(totals.errors)} detail="Across recorded traffic" />
      <Metric icon={Activity} title="Error rate" value={formatRate(totals.errorRate)} detail="Failed requests ÷ total requests" />
    </section>
    <div className="analysis-grid">
      <Trend data={data} />
      <Review data={data} onSelectService={onSelectService} />
    </div>
    <ServiceTable data={data} view={view} onViewChange={onViewChange} onSelectService={onSelectService} />
    <DataQuality data={data} />
  </>;
}

function Metric({ icon: Icon, title, value, detail }) {
  return <article className="panel metric">
    <div className="metric-title"><span className="metric-icon"><Icon size={18} aria-hidden="true" /></span><h2>{title}</h2></div>
    <p className="metric-value">{value}</p>
    <p className="metric-detail">{detail}</p>
  </article>;
}

function Trend({ data }) {
  const days = dailyTrend(data);
  const [active, setActive] = useState(null);
  const available = days.filter(day => day.rate != null);
  const peak = available.reduce((highest, day) => !highest || day.rate > highest.rate ? day : highest, null);
  const current = days.find(day => day.date === active) ?? peak;
  const maxPercent = Math.max((peak?.rate ?? 0) * 100, 0.1);
  const increment = 10 ** Math.floor(Math.log10(maxPercent / 3));
  const ceiling = Math.min(100, Math.ceil(maxPercent / (3 * increment)) * 3 * increment);
  const tickIndices = days.length > 5
    ? [0, .25, .5, .75, 1].map(fraction => Math.round(fraction * (days.length - 1)))
    : days.map((_, index) => index);

  return <section className="panel trend">
    <div className="panel-head">
      <div>
        <h2>Daily error rate</h2>
        <p>{formatRange(days[0].date, days.at(-1).date)} · Weighted by request volume</p>
      </div>
      <span className="chart-key"><i /> Error rate</span>
    </div>
    {available.length ? <>
      <div className="chart-readout" aria-live="polite">
        <span>{current ? formatDate(current.date) : '—'}</span>
        <strong>{formatRate(current?.rate)}</strong>
      </div>
      <div className="chart" aria-label="Daily error rate chart">
        <div className="axis" aria-hidden="true">
          {[1, 2 / 3, 1 / 3, 0].map(part => <span key={part}>{+(ceiling * part).toFixed(2)}%</span>)}
        </div>
        <div className="plot" style={{ '--days': days.length }} onMouseLeave={() => setActive(null)}>
          {days.map(day => <button
            key={day.date}
            type="button"
            className={`bar-slot${day.date === current?.date ? ' active' : ''}${day.rate == null ? ' missing' : ''}`}
            aria-label={`${formatDate(day.date)}, ${day.rate == null ? 'rate unavailable' : formatRate(day.rate)}`}
            onMouseEnter={() => setActive(day.date)}
            onFocus={() => setActive(day.date)}
            onClick={() => setActive(day.date)}
          ><span style={{ '--height': `${(day.rate ?? 0) * 10000 / ceiling}%` }} /></button>)}
          <div className="ticks" aria-hidden="true">
            {tickIndices.map(index => <span key={index}>{formatDate(days[index].date)}</span>)}
          </div>
        </div>
      </div>
    </> : <p className="no-chart">No daily error rate is available for this period.</p>}
  </section>;
}

function Review({ data, onSelectService }) {
  const comparison = weeklyComparison(data);
  const item = comparison?.service;
  const worsened = item && item.change > 0;
  const changeLabel = worsened && (item.change < 0.005 ? '<0.01 pp' : `+${item.change.toFixed(2)} pp`);
  return <section className="panel review">
    <div className="review-title"><span className="review-icon"><CircleAlert size={18} aria-hidden="true" /></span><h2>Needs attention</h2></div>
    {worsened ? <>
      <p className="review-service">{item.service}</p>
      <p className="review-change"><ArrowUpRight size={23} aria-hidden="true" />{changeLabel}</p>
      <p className="review-description">{data.selectedService
        ? 'Error rate increased between these two fully reported weeks.'
        : 'Largest error-rate increase among services with complete reporting in both weeks.'}</p>
      <dl className="comparison">
        <div><dt>{comparison.priorRange}</dt><dd>{formatRate(item.priorRate)}</dd></div>
        <div><dt>{comparison.latestRange}</dt><dd>{formatRate(item.latestRate)}</dd></div>
      </dl>
      {!data.selectedService && <button className="review-link" onClick={() => onSelectService(item.service)}>View service</button>}
    </> : <p className="review-description">{item
      ? 'Error rates held steady or fell for services with complete reporting in both weeks.'
      : 'A comparison needs 14 days of reported data with no conflicting records.'}</p>}
  </section>;
}

const commonColumns = [
  { key: 'service', label: 'Service' },
  { key: 'region', label: 'Region' },
  { key: 'requests', label: 'Requests' },
  { key: 'errors', label: 'Failed requests' },
  { key: 'errorRate', label: 'Error rate' },
];

function ServiceTable({ data, view, onViewChange, onSelectService }) {
  const daily = view === 'daily';
  const [summarySort, setSummarySort] = useState({ key: 'errorRate', direction: 'descending' });
  const [dailySort, setDailySort] = useState({ key: 'date', direction: 'descending' });
  const [sort, setSort] = daily ? [dailySort, setDailySort] : [summarySort, setSummarySort];
  const columns = daily
    ? [{ key: 'date', label: 'Date' }, ...commonColumns, { key: 'p95Ms', label: '95th-percentile latency (ms)' }]
    : [...commonColumns, { key: 'p95Ms', label: 'Peak p95 latency (ms)' }, { key: 'coverage', label: 'Coverage' }];
  const rows = daily
    ? data.rows.map(row => ({ ...row, errorRate: row.requests ? row.errors / row.requests : null }))
    : data.serviceSummaries.map(item => ({
      ...item, ...item.metrics,
      region: item.regions.join(', ') || null,
      p95Ms: item.peakP95Ms,
      coverage: item.reportedDays / item.expectedDays,
    }));
  rows.sort((a, b) => {
    const left = a[sort.key];
    const right = b[sort.key];
    if (left == null) return right == null ? 0 : 1;
    if (right == null) return -1;
    const order = typeof left === 'string' ? left.localeCompare(right) : left - right;
    return sort.direction === 'ascending' ? order : -order;
  });

  function sortBy(key) {
    setSort(previous => ({
      key,
      direction: previous.key === key
        ? (previous.direction === 'ascending' ? 'descending' : 'ascending')
        : (['service', 'region'].includes(key) ? 'ascending' : 'descending'),
    }));
  }

  return <section className="panel services" aria-labelledby="service-heading">
    <div className="panel-head">
      <div>
        <h2 id="service-heading">Service breakdown</h2>
        <p>{daily ? 'One row per day, service, and region.' : 'Peak p95 is the highest reported 95th-percentile latency in the selected dates.'}</p>
      </div>
      <div className="view-toggle" role="group" aria-label="Breakdown view">
        <button type="button" aria-pressed={!daily} onClick={() => onViewChange('summary')}>By service</button>
        <button type="button" aria-pressed={daily} onClick={() => onViewChange('daily')}>By date</button>
      </div>
    </div>
    {rows.length ? <div className={`table-scroll${daily ? ' daily-table' : ''}`} tabIndex={0} role="region" aria-label={daily ? 'Sortable daily usage' : 'Sortable service metrics'}>
      <table>
        <thead><tr>{columns.map(({ key, label }) => {
          const active = sort.key === key;
          const SortIcon = !active ? ArrowDownUp : sort.direction === 'ascending' ? ArrowUp : ArrowDown;
          return <th key={key} scope="col" className={['date', 'service', 'region'].includes(key) ? 'text-cell' : undefined}
            aria-sort={active ? sort.direction : undefined}>
            <button onClick={() => sortBy(key)}>{label}<SortIcon size={13} aria-hidden="true" /></button>
          </th>;
        })}</tr></thead>
        <tbody>{rows.map(row => <tr key={JSON.stringify([row.date, row.service, row.region])}>
          {daily && <td className="text-cell"><time dateTime={row.date}>{row.date}</time></td>}
          <th scope="row" className="text-cell">{data.selectedService ? row.service
            : <button onClick={() => onSelectService(row.service)}>{row.service}</button>}</th>
          <td className="text-cell">{row.region ?? '—'}</td>
          <td>{formatCount(row.requests)}</td>
          <td>{formatCount(row.errors)}</td>
          <td>{formatRate(row.errorRate)}</td>
          <td>{row.p95Ms == null ? '—' : formatCount(row.p95Ms)}</td>
          {!daily && <td><span className={`coverage${row.reportedDays < row.expectedDays ? ' incomplete' : ''}`}>
            <i aria-hidden="true" />{row.reportedDays} / {row.expectedDays} days
          </span></td>}
        </tr>)}</tbody>
      </table>
    </div> : <p className="table-empty">No daily records for this selection.</p>}
  </section>;
}

const noticeDescriptions = {
  duplicate: 'Exact duplicate counted once',
  conflicting_records: 'Conflicting records excluded',
  missing_latency: 'Latency missing',
  negative_cost: 'Negative cost in source',
};

function DataQuality({ data }) {
  const incomplete = data.serviceSummaries.filter(summary => summary.reportedDays < summary.expectedDays);
  return <details className="panel quality">
    <summary>
      <Database size={18} aria-hidden="true" />
      <span>Data quality</span>
      <span className="quality-count">
        {incomplete.length ? `${incomplete.length} with incomplete coverage · ` : ''}
        {data.dataNotices.length} {data.dataNotices.length === 1 ? 'notice' : 'notices'}
      </span>
      <ChevronDown className="quality-chevron" size={18} aria-hidden="true" />
    </summary>
    <div className="quality-body">
      {incomplete.length > 0 && <p>Missing days remain gaps. {incomplete.map(item =>
        `${item.service} reported ${item.reportedDays} of ${item.expectedDays} days`).join('. ')}.</p>}
      {data.dataNotices.length > 0 ? <ul>{data.dataNotices.map((notice, index) =>
        <li key={index}>{formatDate(notice.date)} · <strong>{notice.service}</strong> · {noticeDescriptions[notice.code] ?? notice.code}</li>,
      )}</ul> : <p>No record-level notices for this selection.</p>}
    </div>
  </details>;
}

createRoot(document.getElementById('root')).render(<App />);
