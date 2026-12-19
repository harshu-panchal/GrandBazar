import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, AlertTriangle, AlertCircle, RefreshCw, Server, Database, HardDrive, Layers, Clock,
  Users, Zap, Gauge, Timer, Globe, Search, MapPin,
} from 'lucide-react';
import {
  ResponsiveContainer, AreaChart, Area, BarChart, Bar, LineChart, Line,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend,
} from 'recharts';
import PageHeader from '@shared/components/ui/PageHeader';
import Badge from '@shared/components/ui/Badge';
import { DashCard as Card, KpiGrid, KpiCell, RangeSelect, Skeleton, timeAgo } from '@shared/components/dashboard/common';
import { adminApi } from '../services/adminApi';
import { cn } from '@/lib/utils';

// Validated categorical slots, fixed per app so colors never shift between charts.
const APP_COLORS = { customer: '#257de0', seller: '#f47230', delivery: '#00b894', admin: '#f2a600', public: '#ee7fac' };
const APPS = Object.keys(APP_COLORS);
const SERIES = '#3b82f6';
const ERR = { e4: '#d97706', e5: '#dc2626' };
const OVERVIEW_POLL_MS = 15000;
const TRAFFIC_POLL_MS = 60000;
const RANGE_OPTIONS = [
  { value: '24h', label: 'Last 24 hours' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 90 days' },
];

const nf = new Intl.NumberFormat('en-IN');
const fmtNum = (n) => (n == null || Number.isNaN(Number(n)) ? '—' : nf.format(Math.round(Number(n))));
const fmtBytes = (b) => {
  if (b == null || Number.isNaN(Number(b))) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = Number(b);
  let i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i += 1; }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`;
};
const fmtDuration = (sec) => {
  if (sec == null) return '—';
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${m}m ${Math.floor(sec % 60)}s`;
};
const fmtMs = (ms) => (ms == null ? '—' : ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${Math.round(ms)}ms`);
const fmtDateTime = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const fmtDay = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
const fmtHour = (iso) => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const humanize = (s) => String(s || '').replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const unwrap = (res) => res?.data?.result ?? null;
const isBrowserMaps = (key) => key.startsWith('google_maps_browser:');
const providerLabel = (key) => {
  const [provider, api] = key.split(':');
  if (provider === 'google_maps') return `Google Maps · ${humanize(api)} (server)`;
  if (provider === 'google_maps_browser') return `Google Maps · ${humanize(api)} (browser)`;
  return humanize(key);
};

// ---------- compact building blocks (match the Dashboard widgets) ----------

const STATUS_BADGE = {
  ok: ['success', 'Healthy'],
  warn: ['warning', 'Degraded'],
  crit: ['error', 'Down'],
  off: ['gray', 'Disabled'],
};
const StatusBadge = ({ level, label }) => {
  const [variant, text] = STATUS_BADGE[level] || STATUS_BADGE.off;
  return <Badge variant={variant} className="text-[10px]">{label || text}</Badge>;
};
const depLevel = (status) => (status === 'UP' ? 'ok' : status === 'DISABLED' ? 'off' : 'crit');

const Row = ({ label, value, accent }) => (
  <div className="flex items-center justify-between gap-3 py-0.5">
    <span className="truncate text-xs text-slate-600">{label}</span>
    <span className={cn('truncate text-right text-xs font-semibold tabular-nums', accent || 'text-slate-900')}>{value ?? '—'}</span>
  </div>
);

const Meter = ({ label, used, total, format = fmtBytes }) => {
  const p = pct(used, total);
  return (
    <div className="py-1">
      <div className="mb-1 flex justify-between text-[11px]">
        <span className="text-slate-500">{label}</span>
        <span className="font-semibold tabular-nums text-slate-700">{format(used)} / {format(total)} · {p}%</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="meter" aria-label={label} aria-valuenow={p} aria-valuemin={0} aria-valuemax={100}>
        <div className={cn('h-full rounded-full', p > 85 ? 'bg-red-500' : p > 70 ? 'bg-amber-500' : 'bg-emerald-500')} style={{ width: `${Math.min(100, p)}%` }} />
      </div>
    </div>
  );
};

const Empty = ({ children }) => <p className="py-6 text-center text-xs text-slate-400">{children}</p>;

// Compact table in the Dashboard style, with optional search and sortable headers.
const MiniTable = ({ columns, rows, initialSort, searchKeys, limit = 8, empty = 'No data yet', rowKey, maxHeight }) => {
  const [sort, setSort] = useState(initialSort || null);
  const [q, setQ] = useState('');
  const [expanded, setExpanded] = useState(false);

  const view = useMemo(() => {
    let list = rows || [];
    if (q && searchKeys) {
      const needle = q.toLowerCase();
      list = list.filter((r) => searchKeys.some((k) => String(r[k] ?? '').toLowerCase().includes(needle)));
    }
    if (sort) {
      const col = columns.find((c) => c.key === sort.key);
      const val = col?.sortValue || ((r) => r[sort.key]);
      list = [...list].sort((a, b) => {
        const x = val(a);
        const y = val(b);
        const cmp = typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''));
        return sort.dir === 'asc' ? cmp : -cmp;
      });
    }
    return list;
  }, [rows, q, sort, columns, searchKeys]);

  const shown = expanded ? view : view.slice(0, limit);
  const toggleSort = (key) => setSort((s) => (s?.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'desc' }));

  return (
    <div className="min-w-0">
      {searchKeys && (
        <div className="relative mb-1.5 max-w-[220px]">
          <Search className="pointer-events-none absolute left-2 top-1.5 h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search…"
            aria-label="Search table"
            className="w-full rounded-lg border border-slate-200 py-1 pl-7 pr-2 text-xs outline-none focus:ring-2 focus:ring-primary/20"
          />
        </div>
      )}
      <div className="overflow-x-auto" style={maxHeight ? { maxHeight, overflowY: 'auto' } : undefined}>
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-slate-100 text-[10px] font-semibold text-slate-400">
              {columns.map((c) => (
                <th key={c.key} scope="col" className={cn('whitespace-nowrap pb-1 pr-2', c.align === 'right' && 'pr-0 text-right')}>
                  {c.sortable === false ? c.label : (
                    <button type="button" onClick={() => toggleSort(c.key)} className="hover:text-slate-700">
                      {c.label}{sort?.key === c.key ? (sort.dir === 'asc' ? ' ↑' : ' ↓') : ''}
                    </button>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-50">
            {shown.length === 0 && (
              <tr><td colSpan={columns.length} className="py-4 text-center text-xs text-slate-400">{empty}</td></tr>
            )}
            {shown.map((r, i) => (
              <tr key={rowKey ? rowKey(r) : i}>
                {columns.map((c) => (
                  <td key={c.key} className={cn('py-1.5 pr-2 text-xs text-slate-700', c.align === 'right' && 'pr-0 text-right tabular-nums', c.className)}>
                    {c.render ? c.render(r) : r[c.key] ?? '—'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {view.length > limit && (
        <button type="button" onClick={() => setExpanded((e) => !e)} className="mt-1 text-xs font-semibold text-primary hover:text-primary/80">
          {expanded ? 'Show Less' : `View All (${view.length})`}
        </button>
      )}
    </div>
  );
};

const ChartFrame = ({ height = 190, children }) => (
  <div style={{ height }}>
    <ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer>
  </div>
);
const axis = { tick: { fontSize: 10, fill: '#94a3b8' }, axisLine: false, tickLine: false };
const grid = { strokeDasharray: '3 3', vertical: false, stroke: '#f1f5f9' };
const tip = { contentStyle: { fontSize: 11, borderRadius: 8, borderColor: '#e2e8f0' } };
const legend = { wrapperStyle: { fontSize: 11 } };

const errorRate = (r) => {
  const rate = pct(r.err5, r.count);
  return <span className={cn(rate >= 5 ? 'font-semibold text-red-600' : rate >= 1 ? 'text-amber-600' : '')}>{rate}%</span>;
};
const Method = ({ m }) => <span className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] font-semibold text-slate-600">{m}</span>;
const Ago = ({ at }) => <span title={fmtDateTime(at)}>{at ? timeAgo(at) : '—'}</span>;

const PageSkeleton = () => (
  <div className="flex flex-col gap-3">
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      {Array.from({ length: 10 }, (_, i) => <Skeleton key={i} className="h-20" />)}
    </div>
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-[2fr_1fr]">
      <Skeleton className="h-72" />
      <Skeleton className="h-72" />
    </div>
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
      {Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-64" />)}
    </div>
  </div>
);

// ---------- page ----------

const SystemHealth = () => {
  const [overview, setOverview] = useState(null);
  const [traffic, setTraffic] = useState(null);
  const [storage, setStorage] = useState(null);
  const [database, setDatabase] = useState(null);
  const [range, setRange] = useState('24h');
  const [auto, setAuto] = useState(true);
  const [loading, setLoading] = useState({});
  const [errors, setErrors] = useState({});

  const load = useCallback(async (key, fn, setter) => {
    setLoading((l) => ({ ...l, [key]: true }));
    try {
      setter(unwrap(await fn()));
      setErrors((e) => ({ ...e, [key]: null }));
    } catch (err) {
      setErrors((e) => ({ ...e, [key]: err?.response?.data?.message || err.message || 'Failed to load' }));
    } finally {
      setLoading((l) => ({ ...l, [key]: false }));
    }
  }, []);

  const loadOverview = useCallback(() => load('overview', () => adminApi.getSystemHealth(), setOverview), [load]);
  const loadTraffic = useCallback(() => load('traffic', () => adminApi.getSystemTraffic({ range }), setTraffic), [load, range]);
  const loadStorage = useCallback((refresh) => load('storage', () => adminApi.getSystemStorage(refresh ? { refresh: 1 } : {}), setStorage), [load]);
  const loadDatabase = useCallback(() => load('database', () => adminApi.getSystemDatabase(), setDatabase), [load]);

  useEffect(() => { loadOverview(); loadStorage(false); loadDatabase(); }, [loadOverview, loadStorage, loadDatabase]);
  useEffect(() => { loadTraffic(); }, [loadTraffic]);
  useEffect(() => {
    if (!auto) return undefined;
    const a = setInterval(loadOverview, OVERVIEW_POLL_MS);
    const b = setInterval(loadTraffic, TRAFFIC_POLL_MS);
    return () => { clearInterval(a); clearInterval(b); };
  }, [auto, loadOverview, loadTraffic]);

  const refreshAll = () => { loadOverview(); loadTraffic(); loadStorage(true); loadDatabase(); };

  const o = overview;
  const t = traffic;
  const header = (
    <PageHeader
      className="!mb-0"
      title="System Health"
      description={o ? `Server, traffic, storage & database · updated ${timeAgo(o.generatedAt)} · ${o.server?.nodeEnv}` : 'Server, traffic, storage & database at a glance'}
      badge={o && <StatusBadge level={{ healthy: 'ok', degraded: 'warn', critical: 'crit' }[o.status]} label={humanize(o.status)} />}
      actions={(
        <div className="flex flex-wrap items-center gap-2">
          <RangeSelect value={range} onChange={setRange} options={RANGE_OPTIONS} />
          <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600">
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} className="accent-primary" />
            Auto-refresh
          </label>
          <button
            type="button"
            onClick={refreshAll}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 shadow-sm transition-colors hover:border-primary hover:text-primary"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', loading.overview && 'animate-spin')} aria-hidden="true" />
            Refresh
          </button>
        </div>
      )}
    />
  );

  if (!o && !errors.overview) {
    return <div className="flex flex-col gap-3">{header}<PageSkeleton /></div>;
  }

  const proc = (role) => o?.processes?.list?.find((p) => p.role === role || p.role === 'all');
  const procCell = (role, label, icon) => {
    const p = proc(role);
    return (
      <KpiCell
        icon={icon}
        label={label}
        value={p ? `${p.cpuPercent}% CPU` : 'No heartbeat'}
        footnote={p ? `${fmtBytes(p.memory?.rss)} · up ${fmtDuration(p.uptimeSec)}` : 'not reporting'}
        warn={!p}
      />
    );
  };
  const mongo = o?.dependencies?.mongodb || {};
  const redis = o?.dependencies?.redis || {};
  const live = o?.live || { last5m: {}, series: [], recentErrors: [], slowRequests: [] };
  const liveSeries = live.series.map((s) => ({ ...s, label: fmtHour(s.t) }));
  const tLabel = (l) => (t?.granularity === 'hour' ? fmtHour(l) : fmtDay(l));
  const outbound = t?.outbound || [];
  const sumCalls = (rows) => rows.reduce((n, r) => n + r.count, 0);
  const mapsServer = sumCalls(outbound.filter((r) => r.key.startsWith('google_maps:')));
  const mapsBrowser = sumCalls(outbound.filter((r) => isBrowserMaps(r.key)));
  const mapsCalls = mapsServer + mapsBrowser;
  const outboundFailed = outbound.reduce((n, r) => n + r.err4 + r.err5, 0);
  const rangeLabel = RANGE_OPTIONS.find((r) => r.value === range)?.label.toLowerCase();
  const storageType = (k) => storage?.byType?.find((x) => x.key === k) || { files: 0, bytes: 0 };
  const otherTypes = (storage?.byType || []).filter((x) => !['image', 'pdf', 'video', 'document'].includes(x.key));
  const uvToday = t?.visitors?.available ? t.visitors.series.at(-1)?.total : null;

  return (
    <div className="flex flex-col gap-3">
      {header}

      {errors.overview && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">Could not load system health: {errors.overview}</div>
      )}

      {/* Status strip */}
      <KpiGrid className="grid-cols-2 md:grid-cols-6">
        {procCell('api', 'API Server', Server)}
        {procCell('worker', 'Queue Worker', Layers)}
        {procCell('scheduler', 'Scheduler', Clock)}
        <KpiCell icon={Database} label="MongoDB" value={mongo.status || '—'} footnote={`ping ${fmtMs(mongo.responseTime)}`} warn={mongo.status !== 'UP'} />
        <KpiCell icon={Zap} label="Redis" value={redis.status || '—'} footnote={redis.version ? `v${redis.version} · ping ${fmtMs(redis.responseTime)}` : `ping ${fmtMs(redis.responseTime)}`} warn={redis.status === 'DOWN'} />
        <KpiCell icon={Activity} label="Requests / min" value={fmtNum(live.last5m.rpm)} footnote={`${fmtNum(live.inFlight)} in flight now`} />
        <KpiCell icon={Timer} label="p95 Latency (5m)" value={fmtMs(live.last5m.p95Ms)} footnote={`p50 ${fmtMs(live.last5m.p50Ms)} · p99 ${fmtMs(live.last5m.p99Ms)}`} warn={live.last5m.p95Ms >= 2000} />
        <KpiCell icon={AlertTriangle} label="5xx Error Rate (5m)" value={`${live.last5m.errorRate ?? 0}%`} footnote={`${fmtNum(live.last5m.err5)} errors · ${fmtNum(live.last5m.err4)} 4xx`} warn={live.last5m.errorRate >= 1} />
        <KpiCell icon={Users} label="Online Users" value={fmtNum(o?.onlineUsers?.total)} footnote={o?.sockets ? `${fmtNum(o.sockets.connected)} live sockets` : 'active in 15 min'} />
        <KpiCell icon={MapPin} label="Google Maps Calls" value={t ? fmtNum(mapsCalls) : '—'} footnote={t ? `${fmtNum(mapsServer)} server · ${fmtNum(mapsBrowser)} browser · ${rangeLabel}` : ''} />
        <KpiCell icon={HardDrive} label="Disk Used" value={o?.server?.disk ? `${o.server.disk.usedPercent}%` : '—'} footnote={o?.server?.disk ? `${fmtBytes(o.server.disk.freeBytes)} free` : ''} warn={o?.server?.disk?.usedPercent >= 80} />
        <KpiCell icon={Globe} label="External API Calls" value={t ? fmtNum(sumCalls(outbound)) : '—'} footnote={t ? `${fmtNum(outboundFailed)} failed · ${rangeLabel}` : ''} warn={outboundFailed > 0} />
      </KpiGrid>

      {/* Live + alerts */}
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[2fr_1fr]">
        <Card title="Live Traffic" subtitle="Last 60 minutes · per minute">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <ChartFrame>
              <AreaChart data={liveSeries} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
                <CartesianGrid {...grid} />
                <XAxis dataKey="label" {...axis} minTickGap={40} />
                <YAxis {...axis} allowDecimals={false} />
                <Tooltip {...tip} />
                <Legend {...legend} />
                <Area type="monotone" dataKey="count" name="Requests" stroke={SERIES} fill={SERIES} fillOpacity={0.1} strokeWidth={2} isAnimationActive={false} />
              </AreaChart>
            </ChartFrame>
            <ChartFrame>
              <LineChart data={liveSeries} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
                <CartesianGrid {...grid} />
                <XAxis dataKey="label" {...axis} minTickGap={40} />
                <YAxis {...axis} />
                <Tooltip {...tip} formatter={(v) => fmtMs(v)} />
                <Legend {...legend} />
                <Line type="monotone" dataKey="p95Ms" name="p95 latency (ms)" stroke={SERIES} strokeWidth={2} dot={false} isAnimationActive={false} />
              </LineChart>
            </ChartFrame>
          </div>
        </Card>
        <Card title="Alerts" subtitle={o?.alerts?.length ? `${o.alerts.length} active` : 'All clear'}>
          {!o?.alerts?.length ? <Empty>Everything looks healthy</Empty> : (
            <ul tabIndex={0} className="max-h-60 space-y-1.5 overflow-y-auto">
              {o.alerts.map((a, i) => {
                const Icon = a.level === 'critical' ? AlertCircle : AlertTriangle;
                return (
                  <li key={i} className="flex items-start gap-2.5">
                    <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', a.level === 'critical' ? 'text-red-500' : 'text-amber-600')} aria-hidden="true" />
                    <p className="text-xs leading-snug text-slate-700"><span className="sr-only">{a.level}: </span>{a.message}</p>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      {/* Server / processes / dependencies */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <Card title="Server" subtitle={o?.server?.hostname}>
          {o?.server && (
            <>
              <Meter label="Memory" used={o.server.memory.usedBytes} total={o.server.memory.totalBytes} />
              {o.server.container?.limitBytes && <Meter label="Container memory" used={o.server.container.usedBytes} total={o.server.container.limitBytes} />}
              {o.server.disk && <Meter label="Disk" used={o.server.disk.usedBytes} total={o.server.disk.totalBytes} />}
              <Meter label="CPU load (1m) vs cores" used={o.server.loadAvg[0]} total={o.server.cpuCores} format={(v) => String(Math.round(v * 100) / 100)} />
              <div className="mt-1 border-t border-slate-100 pt-1">
                <Row label="CPU" value={`${o.server.cpuCores} cores`} />
                <Row label="Load avg (1 / 5 / 15m)" value={o.server.loadAvg.join(' / ')} />
                <Row label="OS" value={o.server.platform} />
                <Row label="Server uptime" value={fmtDuration(o.server.osUptimeSec)} />
                <Row label="Timezone" value={o.server.timezone} />
              </div>
            </>
          )}
        </Card>
        <Card title="Processes" subtitle="Heartbeat every 15s">
          {(o?.processes?.list || []).map((p) => (
            <div key={p.instanceId} className="border-b border-slate-50 py-1.5 last:border-0">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold capitalize text-slate-800">{p.role}</span>
                <span className="text-[10px] text-slate-400">pid {p.pid} · {timeAgo(p.at)}</span>
              </div>
              <div className="mt-0.5 grid grid-cols-4 gap-2 text-[11px] text-slate-500">
                <span>CPU <b className="text-slate-800">{p.cpuPercent}%</b></span>
                <span>RSS <b className="text-slate-800">{fmtBytes(p.memory?.rss)}</b></span>
                <span>Heap <b className="text-slate-800">{fmtBytes(p.memory?.heapUsed)}</b></span>
                <span>Loop <b className={cn(p.eventLoop?.p99Ms >= 200 ? 'text-red-600' : 'text-slate-800')}>{fmtMs(p.eventLoop?.p99Ms)}</b></span>
              </div>
              <p className="mt-0.5 text-[10px] text-slate-400">Up {fmtDuration(p.uptimeSec)} · Node {p.nodeVersion} · {fmtNum(p.activeResources)} handles</p>
            </div>
          ))}
          {o?.processes?.missingRoles?.map((r) => (
            <div key={r} className="flex items-center justify-between py-1.5">
              <span className="text-xs font-semibold capitalize text-slate-800">{r}</span>
              <StatusBadge level="crit" label="No heartbeat" />
            </div>
          ))}
        </Card>
        <Card title="Dependencies">
          <div className="mb-1 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-800">MongoDB {database?.version ? `v${database.version}` : ''}</span>
            <StatusBadge level={depLevel(mongo.status)} label={mongo.status} />
          </div>
          <Row label="Ping" value={fmtMs(mongo.responseTime)} />
          <Row label="Connections" value={database?.server?.connections ? `${fmtNum(database.server.connections.current)} / ${fmtNum(database.server.connections.available)} free` : 'not reported'} />
          <Row label="Replica set" value={database?.server?.replicaSet || 'standalone'} />
          {mongo.error && <Row label="Error" value={mongo.error} accent="text-red-600" />}
          <div className="mb-1 mt-2 flex items-center justify-between border-t border-slate-100 pt-2">
            <span className="text-xs font-semibold text-slate-800">Redis {redis.version ? `v${redis.version}` : ''}</span>
            <StatusBadge level={depLevel(redis.status)} label={redis.status} />
          </div>
          {redis.maxMemoryBytes > 0 && <Meter label="Memory" used={redis.usedMemoryBytes} total={redis.maxMemoryBytes} />}
          <Row label="Memory used / peak" value={redis.usedMemoryBytes != null ? `${fmtBytes(redis.usedMemoryBytes)} / ${fmtBytes(redis.peakMemoryBytes)}` : null} />
          <Row label="Keys · clients" value={redis.keys != null ? `${fmtNum(redis.keys)} · ${redis.connectedClients}` : null} />
          <Row label="Ops/sec · hit rate" value={redis.opsPerSec != null ? `${fmtNum(redis.opsPerSec)} · ${redis.hitRate ?? '—'}%` : null} />
          <Row label="Evicted keys" value={redis.evictedKeys != null ? fmtNum(redis.evictedKeys) : null} accent={redis.evictedKeys > 0 ? 'text-red-600' : undefined} />
          <Row label="Last save" value={redis.lastSaveAt ? timeAgo(redis.lastSaveAt) : null} />
          {redis.error && <Row label="Error" value={redis.error} accent="text-red-600" />}
        </Card>
      </div>

      {/* Queues & jobs */}
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <Card title="Background Queues" subtitle={`${o?.queues?.list?.length || 0} queues`}>
          <MiniTable
            rowKey={(r) => r.name}
            rows={o?.queues?.list || []}
            limit={10}
            empty={o?.queues?.enabled === false ? 'Redis disabled: queues are not running' : 'No queues'}
            initialSort={{ key: 'waiting', dir: 'desc' }}
            columns={[
              { key: 'name', label: 'Queue', className: 'font-mono text-[11px]' },
              { key: 'waiting', label: 'Waiting', align: 'right', render: (r) => fmtNum(r.waiting) },
              { key: 'active', label: 'Active', align: 'right', render: (r) => fmtNum(r.active) },
              { key: 'delayed', label: 'Delayed', align: 'right', render: (r) => fmtNum(r.delayed) },
              { key: 'failed', label: 'Failed', align: 'right', render: (r) => <span className={cn(r.failed > 0 && 'font-semibold text-red-600')}>{fmtNum(r.failed)}</span> },
              { key: 'paused', label: 'State', align: 'right', render: (r) => <StatusBadge level={r.error ? 'crit' : r.paused ? 'warn' : 'ok'} label={r.error ? 'Error' : r.paused ? 'Paused' : 'Running'} /> },
            ]}
          />
        </Card>
        <Card title="Scheduled Jobs" subtitle={`${o?.jobs?.list?.length || 0} jobs`}>
          <MiniTable
            rowKey={(r) => r.name}
            rows={o?.jobs?.list || []}
            limit={10}
            empty={o?.jobs?.available === false ? 'Needs Redis to record job runs' : 'No job runs recorded yet'}
            initialSort={{ key: 'name', dir: 'asc' }}
            columns={[
              { key: 'name', label: 'Job', className: 'font-mono text-[11px]', render: (r) => <span title={r.error || undefined}>{r.name}</span> },
              { key: 'intervalMs', label: 'Every', align: 'right', render: (r) => fmtDuration(r.intervalMs / 1000) },
              { key: 'at', label: 'Last run', align: 'right', render: (r) => <Ago at={r.at} /> },
              { key: 'durationMs', label: 'Took', align: 'right', render: (r) => fmtMs(r.durationMs) },
              { key: 'fails', label: 'Fails / runs', align: 'right', render: (r) => <span className={cn(r.fails > 0 && 'text-red-600')}>{fmtNum(r.fails)} / {fmtNum(r.runs)}</span> },
              { key: 'status', label: 'Status', align: 'right', render: (r) => <StatusBadge level={r.status === 'ok' ? 'ok' : r.status === 'stale' ? 'warn' : 'crit'} label={humanize(r.status)} /> },
            ]}
          />
        </Card>
      </div>

      {/* Traffic KPIs */}
      {errors.traffic && <p className="text-xs text-red-600">Could not load traffic: {errors.traffic}</p>}
      <KpiGrid className="grid-cols-2 md:grid-cols-5">
        <KpiCell icon={Globe} label={`API Requests (${range})`} value={fmtNum(t?.totals.requests)} footnote={t ? `since ${fmtDateTime(t.from)}` : ''} />
        <KpiCell icon={Gauge} label="Avg Response Time" value={fmtMs(t?.totals.avgMs)} footnote="all endpoints" />
        <KpiCell icon={AlertTriangle} label="5xx Error Rate" value={t ? `${t.totals.errorRate}%` : '—'} footnote={`${fmtNum(t?.totals.err5)} server errors`} warn={t?.totals.errorRate >= 1} />
        <KpiCell icon={AlertCircle} label="4xx Responses" value={fmtNum(t?.totals.err4)} footnote="auth, validation, not found" />
        <KpiCell icon={Users} label="Unique Visitors Today" value={fmtNum(uvToday)} footnote={t?.visitors?.available ? 'users + guests' : 'needs Redis'} />
      </KpiGrid>

      {/* Traffic charts */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <Card title="Requests" subtitle={RANGE_OPTIONS.find((r) => r.value === range)?.label}>
          <ChartFrame>
            <AreaChart data={t?.timeline || []} margin={{ top: 5, right: 5, left: -15, bottom: 0 }}>
              <CartesianGrid {...grid} />
              <XAxis dataKey="label" tickFormatter={tLabel} {...axis} minTickGap={30} />
              <YAxis {...axis} allowDecimals={false} tickFormatter={fmtNum} />
              <Tooltip {...tip} labelFormatter={tLabel} formatter={(v) => fmtNum(v)} />
              <Legend {...legend} />
              <Area type="monotone" dataKey="count" name="Requests" stroke={SERIES} fill={SERIES} fillOpacity={0.1} strokeWidth={2} isAnimationActive={false} />
            </AreaChart>
          </ChartFrame>
        </Card>
        <Card title="Errors" subtitle="4xx and 5xx responses">
          <ChartFrame>
            <BarChart data={t?.timeline || []} margin={{ top: 5, right: 5, left: -15, bottom: 0 }}>
              <CartesianGrid {...grid} />
              <XAxis dataKey="label" tickFormatter={tLabel} {...axis} minTickGap={30} />
              <YAxis {...axis} allowDecimals={false} />
              <Tooltip {...tip} labelFormatter={tLabel} cursor={{ fill: '#f8fafc' }} />
              <Legend {...legend} />
              <Bar dataKey="err5" name="5xx" stackId="e" fill={ERR.e5} isAnimationActive={false} />
              <Bar dataKey="err4" name="4xx" stackId="e" fill={ERR.e4} radius={[3, 3, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ChartFrame>
        </Card>
        <Card title="Requests by App" subtitle="Customer, seller, delivery, admin">
          <ChartFrame>
            <AreaChart data={t?.appTimeline || []} margin={{ top: 5, right: 5, left: -15, bottom: 0 }}>
              <CartesianGrid {...grid} />
              <XAxis dataKey="label" tickFormatter={tLabel} {...axis} minTickGap={30} />
              <YAxis {...axis} allowDecimals={false} tickFormatter={fmtNum} />
              <Tooltip {...tip} labelFormatter={tLabel} formatter={(v) => fmtNum(v)} />
              <Legend {...legend} formatter={humanize} />
              {APPS.map((a) => (
                <Area key={a} type="monotone" dataKey={a} name={a} stackId="apps" stroke="#fff" strokeWidth={1.5} fill={APP_COLORS[a]} fillOpacity={0.85} isAnimationActive={false} />
              ))}
            </AreaChart>
          </ChartFrame>
        </Card>
      </div>

      {/* Traffic breakdowns */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        <Card title="Unique Visitors" subtitle="Per day, by app">
          {t?.visitors?.available ? (
            <ChartFrame height={170}>
              <BarChart data={t.visitors.series} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
                <CartesianGrid {...grid} />
                <XAxis dataKey="day" tickFormatter={fmtDay} {...axis} minTickGap={20} />
                <YAxis {...axis} allowDecimals={false} />
                <Tooltip {...tip} labelFormatter={fmtDay} cursor={{ fill: '#f8fafc' }} />
                {APPS.map((a, i) => (
                  <Bar key={a} dataKey={a} name={humanize(a)} stackId="uv" fill={APP_COLORS[a]} radius={i === APPS.length - 1 ? [3, 3, 0, 0] : 0} isAnimationActive={false} />
                ))}
              </BarChart>
            </ChartFrame>
          ) : <Empty>Needs Redis to count unique visitors</Empty>}
        </Card>
        <Card title="Traffic by App">
          <MiniTable
            rowKey={(r) => r.key}
            rows={t?.apps || []}
            initialSort={{ key: 'count', dir: 'desc' }}
            columns={[
              { key: 'key', label: 'App', render: (r) => <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: APP_COLORS[r.key] || '#94a3b8' }} aria-hidden="true" />{humanize(r.key)}</span> },
              { key: 'count', label: 'Hits', align: 'right', render: (r) => fmtNum(r.count) },
              { key: 'err5', label: '5xx', align: 'right', sortValue: (r) => pct(r.err5, r.count), render: errorRate },
              { key: 'avgMs', label: 'Avg', align: 'right', render: (r) => fmtMs(r.avgMs) },
            ]}
          />
        </Card>
        <Card title="Status Codes">
          <MiniTable
            rowKey={(r) => r.key}
            rows={t?.statuses || []}
            initialSort={{ key: 'count', dir: 'desc' }}
            columns={[
              { key: 'key', label: 'Code', render: (r) => <span className={cn('font-mono font-semibold', r.key >= '500' ? 'text-red-600' : r.key >= '400' ? 'text-amber-600' : 'text-emerald-600')}>{r.key}</span> },
              { key: 'count', label: 'Responses', align: 'right', render: (r) => fmtNum(r.count) },
              { key: 'share', label: 'Share', align: 'right', sortValue: (r) => r.count, render: (r) => `${pct(r.count, t?.totals.requests)}%` },
            ]}
          />
        </Card>
        <Card title="Devices & Browsers">
          <MiniTable
            rowKey={(r) => r.key}
            rows={t?.devices || []}
            initialSort={{ key: 'count', dir: 'desc' }}
            columns={[
              { key: 'key', label: 'Device · browser' },
              { key: 'count', label: 'Hits', align: 'right', render: (r) => fmtNum(r.count) },
              { key: 'share', label: 'Share', align: 'right', sortValue: (r) => r.count, render: (r) => `${pct(r.count, t?.totals.requests)}%` },
            ]}
          />
        </Card>
      </div>

      {/* Endpoints + IPs */}
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[2fr_1fr]">
        <Card title="API Endpoints" subtitle={`${t?.routes?.length || 0} routes · hits, errors & latency`}>
          <MiniTable
            rowKey={(r) => r.key}
            rows={t?.routes || []}
            searchKeys={['path', 'method']}
            limit={15}
            initialSort={{ key: 'count', dir: 'desc' }}
            columns={[
              { key: 'method', label: 'Method', render: (r) => <Method m={r.method} /> },
              { key: 'path', label: 'Route', className: 'break-all font-mono text-[11px]' },
              { key: 'count', label: 'Hits', align: 'right', render: (r) => fmtNum(r.count) },
              { key: 'err4', label: '4xx', align: 'right', render: (r) => fmtNum(r.err4) },
              { key: 'err5', label: '5xx', align: 'right', render: (r) => <span className={cn(r.err5 > 0 && 'font-semibold text-red-600')}>{fmtNum(r.err5)}</span> },
              { key: 'rate', label: '5xx %', align: 'right', sortValue: (r) => pct(r.err5, r.count), render: errorRate },
              { key: 'avgMs', label: 'Avg', align: 'right', render: (r) => fmtMs(r.avgMs) },
              { key: 'maxMs', label: 'Max', align: 'right', render: (r) => fmtMs(r.maxMs) },
            ]}
          />
        </Card>
        <Card title="Top Client IPs" subtitle={`kept ${t?.ipRetentionDays || 7} days`}>
          <MiniTable
            rowKey={(r) => r.key}
            rows={t?.topIps || []}
            searchKeys={['key']}
            limit={15}
            initialSort={{ key: 'count', dir: 'desc' }}
            columns={[
              { key: 'key', label: 'IP address', className: 'font-mono text-[11px]' },
              { key: 'count', label: 'Hits', align: 'right', render: (r) => fmtNum(r.count) },
              { key: 'err4', label: '4xx', align: 'right', render: (r) => fmtNum(r.err4) },
              { key: 'err5', label: '5xx', align: 'right', render: (r) => fmtNum(r.err5) },
            ]}
          />
        </Card>
      </div>

      {/* External APIs + integrations + users */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <Card title="External APIs" subtitle={`${fmtNum(mapsCalls)} Google Maps calls (${fmtNum(mapsServer)} server · ${fmtNum(mapsBrowser)} browser)`}>
          <MiniTable
            rowKey={(r) => r.key}
            rows={outbound}
            initialSort={{ key: 'count', dir: 'desc' }}
            empty="No outbound calls in this range"
            columns={[
              { key: 'key', label: 'Provider / API', sortValue: (r) => providerLabel(r.key), render: (r) => <span title={r.key}>{providerLabel(r.key)}</span> },
              { key: 'count', label: 'Calls', align: 'right', render: (r) => fmtNum(r.count) },
              { key: 'failed', label: 'Failed', align: 'right', sortValue: (r) => r.err4 + r.err5, render: (r) => (isBrowserMaps(r.key) ? '—' : <span className={cn(r.err4 + r.err5 > 0 && 'text-red-600')}>{fmtNum(r.err4 + r.err5)}</span>) },
              { key: 'avgMs', label: 'Avg', align: 'right', render: (r) => (isBrowserMaps(r.key) ? '—' : fmtMs(r.avgMs)) },
            ]}
          />
        </Card>
        <Card title="Integrations" subtitle="Configured keys (values never shown)">
          <ul className="space-y-1">
            {(o?.integrations || []).map((i) => (
              <li key={i.key} className="flex items-center gap-2">
                <span className="flex-1 text-xs text-slate-700">{i.label}</span>
                {i.mode && <span className="text-[10px] text-slate-400">{i.mode}</span>}
                <StatusBadge level={i.configured ? 'ok' : 'off'} label={i.configured ? 'Configured' : 'Not set'} />
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Users" subtitle={`online = active in last ${o?.onlineUsers?.windowMinutes || 15} min`}>
          <MiniTable
            rowKey={(r) => r.type}
            rows={t?.users ? [
              { type: 'Customers', model: 'Customer', ...t.users.customers },
              { type: 'Sellers', model: 'Seller', ...t.users.sellers },
              { type: 'Delivery', model: 'Delivery', ...t.users.delivery },
              { type: 'Admins', model: 'Admin', ...t.users.admins },
            ] : []}
            columns={[
              { key: 'type', label: 'Type', sortable: false },
              { key: 'total', label: 'Total', align: 'right', render: (r) => fmtNum(r.total) },
              { key: 'online', label: 'Online', align: 'right', sortValue: (r) => o?.onlineUsers?.byType?.[r.model] || 0, render: (r) => fmtNum(o?.onlineUsers?.byType?.[r.model] || 0) },
              { key: 'new24h', label: 'New 24h', align: 'right', render: (r) => fmtNum(r.new24h) },
              { key: 'new7d', label: '7d', align: 'right', render: (r) => fmtNum(r.new7d) },
              { key: 'new30d', label: '30d', align: 'right', render: (r) => fmtNum(r.new30d) },
            ]}
          />
        </Card>
      </div>

      {/* Storage */}
      {errors.storage && <p className="text-xs text-red-600">Could not scan storage: {errors.storage}</p>}
      <KpiGrid className="grid-cols-2 md:grid-cols-6">
        <KpiCell icon={HardDrive} label="All Files" value={fmtNum(storage?.totals.files)} footnote={fmtBytes(storage?.totals.bytes)} />
        <KpiCell icon={HardDrive} label="Images" value={fmtNum(storageType('image').files)} footnote={fmtBytes(storageType('image').bytes)} />
        <KpiCell icon={HardDrive} label="PDFs" value={fmtNum(storageType('pdf').files)} footnote={fmtBytes(storageType('pdf').bytes)} />
        <KpiCell icon={HardDrive} label="Videos" value={fmtNum(storageType('video').files)} footnote={fmtBytes(storageType('video').bytes)} />
        <KpiCell icon={HardDrive} label="Documents" value={fmtNum(storageType('document').files)} footnote={fmtBytes(storageType('document').bytes)} />
        <KpiCell icon={HardDrive} label="Other Files" value={fmtNum(otherTypes.reduce((n, x) => n + x.files, 0))} footnote={fmtBytes(otherTypes.reduce((n, x) => n + x.bytes, 0))} />
      </KpiGrid>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <Card
          title="File Storage"
          subtitle={storage ? `scanned ${timeAgo(storage.scannedAt)}` : ''}
          headerAction={(
            <button type="button" onClick={() => loadStorage(true)} disabled={loading.storage} className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:text-primary/80 disabled:opacity-50">
              <RefreshCw className={cn('h-3 w-3', loading.storage && 'animate-spin')} aria-hidden="true" /> Rescan
            </button>
          )}
        >
          {storage && (
            <>
              {storage.disk && <Meter label="Disk holding uploads" used={storage.disk.usedBytes} total={storage.disk.totalBytes} />}
              <Row label="Public uploads" value={`${fmtNum(storage.byRoot.public.files)} · ${fmtBytes(storage.byRoot.public.bytes)}`} />
              <Row label="Private (invoices, KYC)" value={`${fmtNum(storage.byRoot.private.files)} · ${fmtBytes(storage.byRoot.private.bytes)}`} />
              <Row label="Oldest file" value={fmtDateTime(storage.oldestAt)} />
              <Row label="Newest file" value={fmtDateTime(storage.newestAt)} />
              <Row label="Max upload size" value={fmtBytes(storage.maxUploadBytes)} />
              <p className="mb-1 mt-2 text-[11px] text-slate-500">New files per day (30 days)</p>
              <ChartFrame height={110}>
                <BarChart data={storage.growth} margin={{ top: 0, right: 0, left: -30, bottom: 0 }}>
                  <XAxis dataKey="day" tickFormatter={fmtDay} {...axis} minTickGap={25} />
                  <YAxis {...axis} allowDecimals={false} />
                  <Tooltip {...tip} labelFormatter={fmtDay} cursor={{ fill: '#f8fafc' }} formatter={(v, n, p) => [`${fmtNum(v)} (${fmtBytes(p.payload.bytes)})`, 'Files']} />
                  <Bar dataKey="files" fill={SERIES} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ChartFrame>
            </>
          )}
        </Card>
        <Card title="Storage by Folder">
          <MiniTable
            rowKey={(r) => r.key}
            rows={storage?.byFolder || []}
            limit={10}
            initialSort={{ key: 'bytes', dir: 'desc' }}
            columns={[
              { key: 'key', label: 'Folder', className: 'break-all font-mono text-[11px]' },
              { key: 'files', label: 'Files', align: 'right', render: (r) => fmtNum(r.files) },
              { key: 'bytes', label: 'Size', align: 'right', render: (r) => fmtBytes(r.bytes) },
            ]}
          />
          <p className="mb-1 mt-3 text-[10px] font-semibold text-slate-400">BY EXTENSION</p>
          <MiniTable
            rowKey={(r) => r.key}
            rows={storage?.byExtension || []}
            limit={6}
            initialSort={{ key: 'bytes', dir: 'desc' }}
            columns={[
              { key: 'key', label: 'Ext', render: (r) => <span className="font-mono">.{r.key}</span> },
              { key: 'files', label: 'Files', align: 'right', render: (r) => fmtNum(r.files) },
              { key: 'bytes', label: 'Size', align: 'right', render: (r) => fmtBytes(r.bytes) },
              { key: 'avg', label: 'Avg', align: 'right', sortValue: (r) => r.bytes / r.files, render: (r) => fmtBytes(r.bytes / r.files) },
            ]}
          />
        </Card>
        <Card title="Largest Files">
          <MiniTable
            rowKey={(r) => r.path}
            rows={storage?.largest || []}
            limit={12}
            initialSort={{ key: 'bytes', dir: 'desc' }}
            columns={[
              { key: 'path', label: 'File', className: 'break-all font-mono text-[11px]', render: (r) => <span title={fmtDateTime(r.modifiedAt)}>{r.path}</span> },
              { key: 'bytes', label: 'Size', align: 'right', render: (r) => fmtBytes(r.bytes) },
            ]}
          />
        </Card>
      </div>

      {/* Database */}
      {errors.database && <p className="text-xs text-red-600">Could not load database stats: {errors.database}</p>}
      <KpiGrid className="grid-cols-2 md:grid-cols-5">
        <KpiCell icon={Database} label="Collections" value={fmtNum(database?.stats.collections)} footnote={database?.database} />
        <KpiCell icon={Database} label="Documents" value={fmtNum(database?.stats.objects)} footnote="across all collections" />
        <KpiCell icon={Database} label="Data Size" value={fmtBytes(database?.stats.dataBytes)} footnote="uncompressed" />
        <KpiCell icon={HardDrive} label="Storage Size" value={fmtBytes(database?.stats.storageBytes)} footnote="on disk, compressed" />
        <KpiCell icon={Layers} label="Index Size" value={fmtBytes(database?.stats.indexBytes)} footnote={`${fmtNum(database?.stats.indexes)} indexes`} />
      </KpiGrid>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[2fr_1fr]">
        <Card
          title="Collections"
          subtitle={`${database?.collections?.length || 0} collections`}
          headerAction={(
            <button type="button" onClick={loadDatabase} disabled={loading.database} className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:text-primary/80 disabled:opacity-50">
              <RefreshCw className={cn('h-3 w-3', loading.database && 'animate-spin')} aria-hidden="true" /> Reload
            </button>
          )}
        >
          <MiniTable
            rowKey={(r) => r.name}
            rows={database?.collections || []}
            searchKeys={['name']}
            limit={12}
            initialSort={{ key: 'storageBytes', dir: 'desc' }}
            columns={[
              { key: 'name', label: 'Collection', className: 'font-mono text-[11px]' },
              { key: 'count', label: 'Docs', align: 'right', render: (r) => (r.error ? <span className="text-red-600">error</span> : fmtNum(r.count)) },
              { key: 'sizeBytes', label: 'Data', align: 'right', render: (r) => fmtBytes(r.sizeBytes) },
              { key: 'storageBytes', label: 'Storage', align: 'right', render: (r) => fmtBytes(r.storageBytes) },
              { key: 'indexBytes', label: 'Indexes', align: 'right', render: (r) => `${fmtBytes(r.indexBytes)} (${r.indexes ?? 0})` },
              { key: 'avgObjBytes', label: 'Avg doc', align: 'right', render: (r) => fmtBytes(r.avgObjBytes) },
            ]}
          />
        </Card>
        <Card title="MongoDB Server" subtitle={database?.version ? `v${database.version}` : ''}>
          {database?.server ? (
            <>
              <Row label="Uptime" value={fmtDuration(database.server.uptimeSec)} />
              <Row label="Connections" value={database.server.connections ? `${fmtNum(database.server.connections.current)} open` : null} />
              {['insert', 'query', 'update', 'delete', 'command'].map((k) => (
                <Row key={k} label={`${humanize(k)}s`} value={fmtNum(database.server.opcounters?.[k])} />
              ))}
              <Row label="Network in / out" value={database.server.network ? `${fmtBytes(database.server.network.bytesIn)} / ${fmtBytes(database.server.network.bytesOut)}` : null} />
              <Row label="Replica set" value={database.server.replicaSet ? `${database.server.replicaSet} (${database.server.isPrimary ? 'primary' : 'secondary'})` : 'standalone'} />
            </>
          ) : <Empty>Server stats not reported by this MongoDB host</Empty>}
        </Card>
      </div>

      {/* Errors */}
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <Card title="Recent Server Errors" subtitle="Last 100 · since API start">
          <MiniTable
            rows={live.recentErrors}
            searchKeys={['path', 'message', 'correlationId']}
            limit={10}
            initialSort={{ key: 'at', dir: 'desc' }}
            empty="No server errors since the API started"
            columns={[
              { key: 'at', label: 'When', render: (r) => <Ago at={r.at} /> },
              { key: 'path', label: 'Request', className: 'break-all', render: (r) => <span><Method m={r.method} /> <span className="font-mono text-[11px]">{r.path}</span></span> },
              { key: 'status', label: 'Code', align: 'right', render: (r) => <span className="font-semibold text-red-600">{r.status}</span> },
              { key: 'message', label: 'Message', className: 'max-w-[220px] text-[11px] text-slate-500', render: (r) => <span title={r.correlationId || undefined}>{r.message || '—'}</span> },
            ]}
          />
        </Card>
        <Card title="Slow Requests" subtitle={`≥ ${fmtMs(live.slowThresholdMs)} · last 50`}>
          <MiniTable
            rows={live.slowRequests}
            searchKeys={['path']}
            limit={10}
            initialSort={{ key: 'ms', dir: 'desc' }}
            empty="No slow requests since the API started"
            columns={[
              { key: 'at', label: 'When', render: (r) => <Ago at={r.at} /> },
              { key: 'path', label: 'Request', className: 'break-all', render: (r) => <span><Method m={r.method} /> <span className="font-mono text-[11px]">{r.path}</span></span> },
              { key: 'status', label: 'Code', align: 'right' },
              { key: 'ms', label: 'Took', align: 'right', render: (r) => <span className="font-semibold">{fmtMs(r.ms)}</span> },
            ]}
          />
        </Card>
      </div>
    </div>
  );
};

export default SystemHealth;
