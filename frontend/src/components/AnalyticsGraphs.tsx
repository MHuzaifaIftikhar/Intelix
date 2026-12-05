import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BarChart3 } from 'lucide-react';
import { useStore } from '../store';
import { Card, SectionTitle, scoreColor } from './ui';

export function AnalyticsGraphs() {
  const { leads, summary } = useStore();

  const dist = Array.from({ length: 10 }, (_, i) => ({ score: i + 1, count: leads.filter((l) => l.lead_score === i + 1).length }));
  const funnel = [
    { name: 'Resolved', value: leads.filter((l) => l.category === 'resolved').length, color: '#0078E8' },
    { name: 'Holdout', value: leads.filter((l) => l.category === 'holdout').length, color: '#d97706' },
    { name: 'Spam', value: leads.filter((l) => l.category === 'spam').length, color: '#e11d48' },
    { name: 'Unresolved', value: leads.filter((l) => l.category === 'unresolved').length, color: '#94a3b8' },
  ];
  const total = funnel.reduce((a, b) => a + b.value, 0);

  return (
    <Card className="p-5">
      <SectionTitle icon={<BarChart3 className="h-4 w-4" />} title="Pipeline Analytics" subtitle="Intent distribution & verification outcomes" />
      {total === 0 ? (
        <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-line text-xs text-ink-muted">
          Run a preset or batch to populate analytics.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-5">
          <div className="md:col-span-3">
            <h3 className="mb-1 text-xs font-semibold text-ink">Buyer intent distribution</h3>
            <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dist} margin={{ top: 6, right: 6, left: -6, bottom: 14 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(191,224,243,.7)" vertical={false} />
                <XAxis
                  dataKey="score"
                  tick={{ fontSize: 11, fill: '#4D6680' }}
                  axisLine={false}
                  tickLine={false}
                  label={{ value: 'Intent score (1–10)', position: 'insideBottom', offset: -10, fontSize: 11, fill: '#4D6680' }}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: '#4D6680' }}
                  axisLine={false}
                  tickLine={false}
                  width={44}
                  label={{ value: 'Leads', angle: -90, position: 'insideLeft', offset: 14, fontSize: 11, fill: '#4D6680' }}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(217,240,250,.6)' }}
                  contentStyle={{ borderRadius: 12, border: '1px solid #BFE0F3', fontSize: 12 }}
                  formatter={(v) => [v as number, 'Leads']}
                  labelFormatter={(l) => `Intent score ${l}`}
                />
                <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                  {dist.map((d) => <Cell key={d.score} fill={scoreColor(d.score)} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
            </div>
          </div>
          <div className="md:col-span-2">
            <h3 className="mb-1 text-xs font-semibold text-ink">Verification outcomes</h3>
            <div className="flex items-center gap-4">
            <div className="relative h-44 w-44 shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={funnel} dataKey="value" innerRadius={46} outerRadius={70} paddingAngle={2} stroke="none">
                    {funnel.map((f) => <Cell key={f.name} fill={f.color} />)}
                  </Pie>
                  <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #BFE0F3', fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-xl font-extrabold text-ink">{total}</span>
                <span className="text-[10px] font-semibold uppercase text-ink-muted">leads screened</span>
              </div>
            </div>
            <ul className="space-y-1.5 text-xs">
              {funnel.map((f) => (
                <li key={f.name} className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: f.color }} />
                  <span className="text-ink-muted">{f.name}</span>
                  <span className="ml-auto pl-3 font-bold text-ink">{f.value}</span>
                </li>
              ))}
              <li className="mt-2 flex items-center border-t border-line/60 pt-2 text-ink-muted">
                Emailed <span className="ml-auto pl-3 font-bold text-ink">{summary?.emails_sent ?? 0}</span>
              </li>
            </ul>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
