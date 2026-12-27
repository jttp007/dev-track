import type { ReactNode } from 'react';
import { Bar, BarChart as Bars, CartesianGrid, Line, LineChart as Lines, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatNumber } from '@/lib/format';

export interface Series { key: string; label: string; /** 1 to 5: the fixed order of the validated palette. `muted` is a dashed line for a reference, not a measurement. */ color: 1 | 2 | 3 | 4 | 5 | 'muted' }
type Row = Record<string, string | number | null>;
interface Props { data: Row[]; x: string; series: Series[]; height?: number; formatX?: (value: string) => string; formatY?: (value: number) => string; stacked?: boolean; label: string }

export const colorOf = (s: Pick<Series, 'color'>) => (s.color === 'muted' ? 'var(--color-muted)' : `var(--color-series-${s.color})`);

export function Legend({ series, shape = 'square' }: { series: Series[]; shape?: 'square' | 'line' }) {
  if (series.length < 2) return null;
  return (
    <ul className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-muted">
      {series.map((s) => (
        <li key={s.key} className="flex items-center gap-2"><span aria-hidden className={shape === 'line' ? 'h-0.5 w-4 rounded' : 'size-2.5 rounded-[3px]'} style={{ background: colorOf(s) }} />{s.label}</li>
      ))}
    </ul>
  );
}

export function TooltipBox({ title, children }: { title: ReactNode; children: ReactNode }) {
  return <div className="rounded-control border border-border bg-raised px-3 py-2 text-[13px] shadow-[0_8px_24px_#060a1399]"><p className="mb-1 font-medium">{title}</p>{children}</div>;
}
const tooltip = ({ series, formatX = String, formatY = formatNumber }: Props) => (
  <Tooltip cursor={{ fill: 'var(--color-raised)', opacity: 0.6, stroke: 'var(--color-border-strong)' }} isAnimationActive={false}
    content={({ active, payload, label }) => active && payload?.length ? (
      <TooltipBox title={formatX(String(label))}>
        {series.map((s) => {
          const value = (payload[0]!.payload as Row)[s.key];
          return <p key={s.key} className="flex items-center gap-2 text-muted"><span className="size-2 rounded-full" style={{ background: colorOf(s) }} />{s.label}<strong className="ml-auto pl-4 font-semibold text-text">{typeof value === 'number' ? formatY(value) : 'No data'}</strong></p>;
        })}
      </TooltipBox>
    ) : null} />
);
const axes = ({ x, formatX, formatY = formatNumber }: Props) => {
  const tick = { fill: 'var(--color-muted)', fontSize: 12 };
  return [
    <CartesianGrid key="grid" vertical={false} stroke="var(--color-border)" />,
    <XAxis key="x" dataKey={x} tick={tick} tickFormatter={formatX} axisLine={{ stroke: 'var(--color-border-strong)' }} tickLine={false} minTickGap={8} tickMargin={8} />,
    <YAxis key="y" tick={tick} tickFormatter={formatY} axisLine={false} tickLine={false} width={44} allowDecimals={false} />,
  ];
};

export function BarChart(props: Props) {
  const { data, series, height = 260, stacked, label } = props;
  return (
    <figure aria-label={label}>
      <Legend series={series} />
      <ResponsiveContainer width="100%" height={height}>
        <Bars data={data} margin={{ top: 4, right: 4, bottom: 0, left: -8 }} barGap={2} barCategoryGap="28%">
          {axes(props)}{tooltip(props)}
          {series.map((s, i) => (
            <Bar key={s.key} dataKey={s.key} name={s.label} fill={colorOf(s)} maxBarSize={24} isAnimationActive={false} stackId={stacked ? 'all' : undefined}
              radius={!stacked || i === series.length - 1 ? [4, 4, 0, 0] : 0} stroke={stacked ? 'var(--color-card)' : undefined} strokeWidth={stacked ? 2 : 0} />
          ))}
        </Bars>
      </ResponsiveContainer>
    </figure>
  );
}

export function LineChart(props: Props) {
  const { data, series, height = 260, label } = props;
  return (
    <figure aria-label={label}>
      <Legend series={series} shape="line" />
      <ResponsiveContainer width="100%" height={height}>
        <Lines data={data} margin={{ top: 8, right: 12, bottom: 0, left: -8 }}>
          {axes(props)}{tooltip(props)}
          {series.map((s) => (
            <Line key={s.key} dataKey={s.key} name={s.label} stroke={colorOf(s)} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" isAnimationActive={false} connectNulls={false} strokeDasharray={s.color === 'muted' ? '5 5' : undefined}
              dot={{ r: data.length > 20 || s.color === 'muted' ? 0 : 4, fill: colorOf(s), stroke: 'var(--color-card)', strokeWidth: 2 }} activeDot={{ r: 5, stroke: 'var(--color-card)', strokeWidth: 2 }} />
          ))}
        </Lines>
      </ResponsiveContainer>
    </figure>
  );
}
