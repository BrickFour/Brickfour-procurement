import { useState, useMemo } from 'react';
import { Material, InventoryTransaction } from '../types';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  LabelList,
} from 'recharts';
import { BarChart3, TrendingUp, DollarSign } from 'lucide-react';
import { MATERIAL_CATEGORIES, categoryCodeOf, categoryByName, isLowStock } from '../lib/materialCatalog';
import { resolveMaterialCode } from '../lib/materialCodes';

/** Rs. in Indian units for axes and labels: 1250 -> 1.3K, 245000 -> 2.45 L, 32500000 -> 3.25 Cr */
const compactRs = (n: number) =>
  n >= 1e7 ? `Rs. ${(n / 1e7).toFixed(2).replace(/\.?0+$/, '')} Cr` : n >= 1e5 ? `Rs. ${(n / 1e5).toFixed(2).replace(/\.?0+$/, '')} L` : n >= 1e3 ? `Rs. ${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K` : `Rs. ${Math.round(n)}`;

interface StockAnalyticsProps {
  materials: Material[];
  transactions: InventoryTransaction[];
  selectedProjectId: string;
}

export default function StockAnalytics({ materials, transactions, selectedProjectId }: StockAnalyticsProps) {
  const [trendTimeframe, setTrendTimeframe] = useState<'7day' | 'monthly' | 'quarterly' | 'yearly'>('7day');

  // Filter materials and transactions based on current project
  const filteredMaterials = useMemo(() => {
    return selectedProjectId === 'all'
      ? materials
      : materials.filter((m) => m.projectId === selectedProjectId);
  }, [materials, selectedProjectId]);

  const filteredTransactions = useMemo(() => {
    return selectedProjectId === 'all'
      ? transactions
      : transactions.filter((t) => t.projectId === selectedProjectId);
  }, [transactions, selectedProjectId]);

  // 1. Stock vs minimum level: only materials that have stock or a minimum set (a new project has 493 materials
  // at 0), the ones closest to running out first, at most 12 so every bar stays readable
  const stockComparisonData = useMemo(() => {
    return filteredMaterials
      .filter((m) => m.currentStock > 0 || m.minThreshold > 0)
      .map((m) => ({
        code: resolveMaterialCode(m),
        fullName: m.name,
        'Current Qty': m.currentStock,
        'Min Threshold': m.minThreshold,
        unit: m.unit,
        cover: m.minThreshold > 0 ? m.currentStock / m.minThreshold : Number.POSITIVE_INFINITY,
      }))
      .sort((x, y) => x.cover - y.cover || y['Current Qty'] - x['Current Qty'])
      .slice(0, 12);
  }, [filteredMaterials]);

  // 2. Capital tied up per main category (client's 11 categories): value = (stock + quantity already used) x rate.
  // Materials added by hand with another category are grouped under "Other" (shown only when it has value).
  const categoryCapitalData = useMemo(() => {
    const consumed = new Map<string, number>();
    for (const t of filteredTransactions) if (t.type === 'consumption') consumed.set(t.materialId, (consumed.get(t.materialId) || 0) + t.quantity);
    const rows = new Map<string, { code: string; name: string; value: number; withStock: number; materials: number }>(
      MATERIAL_CATEGORIES.map((c) => [c.code, { code: c.code, name: c.name, value: 0, withStock: 0, materials: 0 }])
    );
    const other = { code: 'OTH', name: 'Other (added by hand)', value: 0, withStock: 0, materials: 0 };
    for (const m of filteredMaterials) {
      const code = categoryCodeOf(m.materialCode) || categoryByName(m.category)?.code || '';
      const row = rows.get(code) || other;
      const value = (m.currentStock + (consumed.get(m.id) || 0)) * (m.unitCost || 0);
      row.value += value;
      row.materials += 1;
      if (value > 0) row.withStock += 1;
    }
    const list = [...rows.values(), ...(other.value > 0 ? [other] : [])];
    const total = list.reduce((s, r) => s + r.value, 0);
    return list
      .map((r) => ({ ...r, value: Math.round(r.value), share: total > 0 ? (r.value / total) * 100 : 0 }))
      .sort((x, y) => y.value - x.value || x.code.localeCompare(y.code));
  }, [filteredMaterials, filteredTransactions]);
  const capitalTotal = categoryCapitalData.reduce((s, c) => s + c.value, 0);
  const topCategory = categoryCapitalData[0];
  // 3. Multi-timeframe Material Flow Trend Data
  const movementTrendData = useMemo(() => {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth(); // 0-indexed (6 = July)

    if (trendTimeframe === '7day') {
      const trend: Record<string, { Label: string; Added: number; Consumed: number }> = {};
      for (let i = 6; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(d.getDate() - i);
        const key = d.toISOString().split('T')[0];
        const displayDate = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
        trend[key] = { Label: displayDate, Added: 0, Consumed: 0 };
      }

      filteredTransactions.forEach((tx) => {
        const txDate = tx.date.split(' ')[0];
        if (trend[txDate]) {
          if (tx.type === 'addition') {
            trend[txDate].Added += tx.quantity;
          } else {
            trend[txDate].Consumed += tx.quantity;
          }
        }
      });

      return Object.values(trend).map((item) => ({
        Date: item.Label,
        Added: item.Added,
        Consumed: item.Consumed,
      }));
    }

    if (trendTimeframe === 'monthly') {
      // Divide current month into 4 weeks: W1 (1-7), W2 (8-14), W3 (15-21), W4 (22+)
      const monthName = now.toLocaleDateString(undefined, { month: 'short' });
      const weeks = [
        { key: 'w1', Label: `${monthName} W1 (1-7)`, Added: 0, Consumed: 0, minDay: 1, maxDay: 7 },
        { key: 'w2', Label: `${monthName} W2 (8-14)`, Added: 0, Consumed: 0, minDay: 8, maxDay: 14 },
        { key: 'w3', Label: `${monthName} W3 (15-21)`, Added: 0, Consumed: 0, minDay: 15, maxDay: 21 },
        { key: 'w4', Label: `${monthName} W4 (22+)`, Added: 0, Consumed: 0, minDay: 22, maxDay: 31 },
      ];

      filteredTransactions.forEach((tx) => {
        const d = new Date(tx.date.replace(' ', 'T'));
        if (!isNaN(d.getTime())) {
          if (d.getFullYear() === currentYear && d.getMonth() === currentMonth) {
            const day = d.getDate();
            const weekBucket = weeks.find((w) => day >= w.minDay && day <= w.maxDay);
            if (weekBucket) {
              if (tx.type === 'addition') weekBucket.Added += tx.quantity;
              else weekBucket.Consumed += tx.quantity;
            }
          }
        }
      });

      return weeks.map((w) => ({ Date: w.Label, Added: w.Added, Consumed: w.Consumed }));
    }

    if (trendTimeframe === 'quarterly') {
      // Divide current quarter into 3 months
      const quarterIndex = Math.floor(currentMonth / 3);
      const startMonth = quarterIndex * 3;
      const monthsInQuarter = [startMonth, startMonth + 1, startMonth + 2];

      const monthBuckets = monthsInQuarter.map((mIdx) => {
        const d = new Date(currentYear, mIdx, 1);
        const name = d.toLocaleDateString(undefined, { month: 'short' });
        return { monthIdx: mIdx, Label: `${name} ${currentYear}`, Added: 0, Consumed: 0 };
      });

      filteredTransactions.forEach((tx) => {
        const d = new Date(tx.date.replace(' ', 'T'));
        if (!isNaN(d.getTime())) {
          if (d.getFullYear() === currentYear && monthsInQuarter.includes(d.getMonth())) {
            const bucket = monthBuckets.find((b) => b.monthIdx === d.getMonth());
            if (bucket) {
              if (tx.type === 'addition') bucket.Added += tx.quantity;
              else bucket.Consumed += tx.quantity;
            }
          }
        }
      });

      return monthBuckets.map((b) => ({ Date: b.Label, Added: b.Added, Consumed: b.Consumed }));
    }

    if (trendTimeframe === 'yearly') {
      // Divide current year into 4 quarters
      const quarters = [
        { key: 'Q1', Label: `Q1 (Jan-Mar)`, Added: 0, Consumed: 0, months: [0, 1, 2] },
        { key: 'Q2', Label: `Q2 (Apr-Jun)`, Added: 0, Consumed: 0, months: [3, 4, 5] },
        { key: 'Q3', Label: `Q3 (Jul-Sep)`, Added: 0, Consumed: 0, months: [6, 7, 8] },
        { key: 'Q4', Label: `Q4 (Oct-Dec)`, Added: 0, Consumed: 0, months: [9, 10, 11] },
      ];

      filteredTransactions.forEach((tx) => {
        const d = new Date(tx.date.replace(' ', 'T'));
        if (!isNaN(d.getTime())) {
          if (d.getFullYear() === currentYear) {
            const m = d.getMonth();
            const qBucket = quarters.find((q) => q.months.includes(m));
            if (qBucket) {
              if (tx.type === 'addition') qBucket.Added += tx.quantity;
              else qBucket.Consumed += tx.quantity;
            }
          }
        }
      });

      return quarters.map((q) => ({ Date: q.Label, Added: q.Added, Consumed: q.Consumed }));
    }

    return [];
  }, [filteredTransactions, trendTimeframe]);

  return (
    <div className="space-y-5 animate-in fade-in duration-200" id="analytics-section">
      {/* Header */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex items-center gap-3">
        <div className="w-10 h-10 rounded-lg bg-[#23408e] text-white flex items-center justify-center shrink-0">
          <TrendingUp size={20} />
        </div>
        <div>
          <h1 className="text-lg font-bold text-slate-900">Visual Analytics</h1>
          <p className="text-xs text-slate-500">Stock levels against safety thresholds, material movement trends and capital tied up by category.</p>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Materials Tracked', value: filteredMaterials.length.toLocaleString('en-IN'), hint: 'In the selected scope', cls: 'text-slate-900' },
          { label: 'Below Safety Level', value: filteredMaterials.filter(isLowStock).length.toLocaleString('en-IN'), hint: 'At or below minimum', cls: 'text-rose-700' },
          { label: 'Stock Movements', value: filteredTransactions.length.toLocaleString('en-IN'), hint: 'Additions + consumption logged', cls: 'text-slate-900' },
          { label: 'Capital On-Site', value: `Rs. ${capitalTotal.toLocaleString('en-IN')}`, hint: 'Across all categories', cls: 'text-slate-900' },
        ].map((k) => (
          <div key={k.label} className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm min-w-0">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">{k.label}</span>
            <p className={`text-xl sm:text-2xl font-bold mt-1 break-words ${k.cls}`}>{k.value}</p>
            <span className="text-[11px] text-slate-500">{k.hint}</span>
          </div>
        ))}
      </div>

    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      {/* Chart 1: Stock Levels vs Safe Minimums */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between">
        <div className="mb-4">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <BarChart3 size={16} className="text-[#23408e]" /> Current Stock Levels vs. Safety Thresholds
          </h3>
          <p className="text-xs text-slate-500 mt-1">
            The {stockComparisonData.length || ''} materials closest to their minimum level. Hover a bar for the material name.
          </p>
        </div>

        <div className="h-64 w-full text-xs">
          {stockComparisonData.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center text-slate-500 gap-1 px-6">
              <span className="font-semibold text-slate-700">No stock recorded yet</span>
              <span>Bars appear once stock or a minimum level is entered for a material.</span>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stockComparisonData} margin={{ top: 10, right: 10, left: -12, bottom: 0 }} barGap={2}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                <XAxis dataKey="code" stroke="#94a3b8" tick={{ fill: '#475569', fontSize: 10 }} tickLine={false} interval={0} angle={-35} textAnchor="end" height={46} />
                <YAxis stroke="#94a3b8" tick={{ fill: '#475569', fontSize: 10 }} tickLine={false} />
                <Tooltip
                  cursor={{ fill: '#f1f5f9' }}
                  content={({ active, payload }) => {
                    const d: any = active && payload?.[0]?.payload;
                    if (!d) return null;
                    return (
                      <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-lg text-xs max-w-[240px]">
                        <p className="font-semibold text-slate-900">{d.fullName}</p>
                        <p className="text-slate-500 mb-1">#{d.code}</p>
                        <p className="text-slate-700">In stock: <strong>{d['Current Qty'].toLocaleString('en-IN')} {d.unit}</strong></p>
                        <p className="text-slate-700">Minimum: <strong>{d['Min Threshold'] ? `${d['Min Threshold'].toLocaleString('en-IN')} ${d.unit}` : 'not set'}</strong></p>
                      </div>
                    );
                  }}
                />
                <Legend iconSize={8} iconType="circle" />
                <Bar dataKey="Current Qty" name="In stock" fill="#23408e" radius={[4, 4, 0, 0]} maxBarSize={22} />
                <Bar dataKey="Min Threshold" name="Minimum level" fill="#9fb4e3" radius={[4, 4, 0, 0]} maxBarSize={22} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Chart 2: Material Flows with Timeframe Tabs */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between">
        <div>
          <div className="flex justify-start mb-4 min-w-0">
            {/* Timeframe Switcher Tabs (scroll sideways on narrow phones instead of widening the page) */}
            <div className="nav-tabs flex items-center gap-1 bg-slate-100 p-1 rounded-lg text-xs font-semibold self-start sm:self-auto max-w-full overflow-x-auto border border-slate-200 [&>button]:shrink-0 [&>button]:whitespace-nowrap" id="timeframe-tab-group">
              <button
                id="tab-timeframe-7day"
                onClick={() => setTrendTimeframe('7day')}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                  trendTimeframe === '7day' ? 'bg-[#23408e] text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                7-Day
              </button>
              <button
                id="tab-timeframe-monthly"
                onClick={() => setTrendTimeframe('monthly')}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                  trendTimeframe === 'monthly' ? 'bg-[#23408e] text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Monthly (Weeks)
              </button>
              <button
                id="tab-timeframe-quarterly"
                onClick={() => setTrendTimeframe('quarterly')}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                  trendTimeframe === 'quarterly' ? 'bg-[#23408e] text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Quarterly (Months)
              </button>
              <button
                id="tab-timeframe-yearly"
                onClick={() => setTrendTimeframe('yearly')}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                  trendTimeframe === 'yearly' ? 'bg-[#23408e] text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Yearly (Quarters)
              </button>
            </div>
          </div>
        </div>

        <div className="h-64 w-full text-xs">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={movementTrendData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="Date" stroke="#64748b" fontSize={10} tickLine={false} />
              <YAxis stroke="#64748b" fontSize={10} tickLine={false} />
              <Tooltip
                contentStyle={{ backgroundColor: '#ffffff', borderRadius: '8px', color: '#0f172a', border: '1px solid #cbd5e1' }}
                labelStyle={{ fontWeight: 'bold', color: '#0f172a' }}
              />
              <Legend iconSize={8} iconType="circle" />
              <Line type="monotone" dataKey="Added" stroke="#10b981" strokeWidth={2.5} activeDot={{ r: 6 }} name="Added (+)" />
              <Line type="monotone" dataKey="Consumed" stroke="#ef4444" strokeWidth={2.5} activeDot={{ r: 6 }} name="Consumed (-)" />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Chart 3: Capital Allocation Breakdown by Category */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between lg:col-span-2">
        <div className="mb-4">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <DollarSign size={16} className="text-[#23408e]" /> Capital Investment Split by Material Category (Rs.)
          </h3>
          <p className="text-xs text-slate-500 mt-1">
            Material value (stock + quantity used, at purchase rates) per main category, largest first. Hover a bar for the full category name.
          </p>
        </div>

        {capitalTotal === 0 ? (
          <div className="h-40 flex flex-col items-center justify-center text-center text-xs text-slate-500 gap-1 px-6 rounded-lg border border-dashed border-slate-200">
            <span className="font-semibold text-slate-700">No material value recorded yet</span>
            <span>The split appears once stock is added with a purchase rate.</span>
          </div>
        ) : (
          <>
            {/* Headline: the dominant category, so a very large share is read in words, not only from bar length */}
            {topCategory && (
              <p className="mb-3 text-sm text-slate-700">
                <strong className="text-slate-900">{topCategory.name}</strong> holds{' '}
                <strong className="text-slate-900">{topCategory.share.toFixed(topCategory.share >= 10 ? 0 : 1)}%</strong> of the material value ({compactRs(topCategory.value)} of {compactRs(capitalTotal)}).
              </p>
            )}
            <div className="w-full text-xs" style={{ height: Math.max(220, categoryCapitalData.length * 30 + 30) }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={categoryCapitalData} layout="vertical" margin={{ top: 0, right: 120, left: 0, bottom: 0 }} barCategoryGap={6}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
                  <XAxis type="number" stroke="#94a3b8" tick={{ fill: '#475569', fontSize: 10 }} tickLine={false} tickFormatter={(v: number) => compactRs(v)} />
                  <YAxis dataKey="code" type="category" stroke="#94a3b8" tick={{ fill: '#334155', fontSize: 11, fontWeight: 600 }} tickLine={false} width={44} interval={0} />
                  <Tooltip
                    cursor={{ fill: '#f1f5f9' }}
                    content={({ active, payload }) => {
                      const d: any = active && payload?.[0]?.payload;
                      if (!d) return null;
                      return (
                        <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-lg text-xs max-w-[260px]">
                          <p className="font-semibold text-slate-900">{d.name}</p>
                          <p className="text-slate-500 mb-1">Code {d.code}</p>
                          <p className="text-slate-700">Value: <strong>Rs. {d.value.toLocaleString('en-IN')}</strong></p>
                          <p className="text-slate-700">Share: <strong>{d.share.toFixed(1)}%</strong></p>
                          <p className="text-slate-700">Materials with stock: <strong>{d.withStock} of {d.materials}</strong></p>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="value" name="Material value" fill="#23408e" radius={[0, 4, 4, 0]} maxBarSize={18} minPointSize={2}>
                    {/* Value + share at the end of every bar, so small categories stay readable next to a dominant one */}
                    <LabelList
                      dataKey="value"
                      position="right"
                      content={(p: any) => {
                        const d = categoryCapitalData[p.index];
                        if (!d) return null;
                        return (
                          <text x={p.x + p.width + 6} y={p.y + p.height / 2} dominantBaseline="central" fontSize={11} fill={d.value ? '#334155' : '#94a3b8'}>
                            {d.value ? `${compactRs(d.value)} · ${d.share >= 1 ? d.share.toFixed(0) : d.share.toFixed(1)}%` : 'Rs. 0'}
                          </text>
                        );
                      }}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            {/* Table view: codes, full names and values (accessible alternative to the chart) */}
            <details className="mt-3 text-xs">
              <summary className="cursor-pointer font-semibold text-[#23408e] hover:underline w-fit">Show as table</summary>
              <div className="mt-2 overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-left">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr><th className="px-3 py-2">Code</th><th className="px-3 py-2">Main category</th><th className="px-3 py-2 text-right">Value (Rs.)</th><th className="px-3 py-2 text-right">Share</th></tr>
                  </thead>
                  <tbody>
                    {categoryCapitalData.map((d) => (
                      <tr key={d.code} className="border-t border-slate-100">
                        <td className="px-3 py-1.5 font-semibold text-slate-800">{d.code}</td>
                        <td className="px-3 py-1.5 text-slate-700">{d.name}</td>
                        <td className="px-3 py-1.5 text-right text-slate-900">{d.value.toLocaleString('en-IN')}</td>
                        <td className="px-3 py-1.5 text-right text-slate-700">{d.share.toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        )}
      </div>
    </div>
    </div>
  );
}

