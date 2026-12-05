import React, { useId } from 'react';
import { useLocale } from '../../contexts/LocaleContext';
import type { DailyTrendPoint } from '../../services/statsService';

interface PastelLineChartProps {
  points: DailyTrendPoint[];
  height?: number;
}

function buildSmoothCurvePath(coords: Array<{ x: number; y: number }>): string {
  if (coords.length === 0) return '';
  if (coords.length === 1) return `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i += 1) {
    const p0 = coords[Math.max(0, i - 1)];
    const p1 = coords[i];
    const p2 = coords[i + 1];
    const p3 = coords[Math.min(coords.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export const PastelLineChart: React.FC<PastelLineChartProps> = ({ points, height = 210 }) => {
  const { t } = useLocale();
  const gradientId = useId();
  const validPoints = points.filter((p) => p.rate !== null);

  if (validPoints.length < 2) {
    return (
      <div className="flex h-44 items-center justify-center rounded-2xl ios-glass-subtle px-4 text-center text-sm text-[var(--text-muted)]">
        {t(
          'لا توجد بيانات كافية لعرض المنحنى الزمني بعد — سيظهر تلقائيًا مع تسجيل يومين على الأقل.',
          'Not enough data to display the trend yet — it appears automatically once at least two days are logged.'
        )}
      </div>
    );
  }

  const width = 640;
  const padX = 28;
  const padTop = 18;
  const padBottom = 32;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;

  const coords = points
    .map((pt, idx) => {
      if (pt.rate === null) return null;
      const x =
        points.length === 1 ? padX + plotW / 2 : padX + (idx / (points.length - 1)) * plotW;
      const y = padTop + plotH - (pt.rate / 100) * plotH;
      return { ...pt, x, y };
    })
    .filter((v): v is DailyTrendPoint & { x: number; y: number } => v !== null);

  const linePath = buildSmoothCurvePath(coords);

  const first = coords[0];
  const last = coords[coords.length - 1];
  const areaPath = `${linePath} L ${last.x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${first.x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;

  const gridLevels = [0, 50, 100];

  return (
    <div className="w-full overflow-hidden">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto"
        role="img"
        aria-label={t('مخطط نسبة الالتزام اليومية', 'Daily adherence trend chart')}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.28" />
            <stop offset="50%" stopColor="#A78BFA" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#34D399" stopOpacity="0.02" />
          </linearGradient>
          <linearGradient id={`${gradientId}-stroke`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="35%" stopColor="#A78BFA" />
            <stop offset="70%" stopColor="#F26D7D" />
            <stop offset="100%" stopColor="#34D399" />
          </linearGradient>
        </defs>

        {gridLevels.map((lvl) => {
          const y = padTop + plotH - (lvl / 100) * plotH;
          return (
            <g key={lvl}>
              <line
                x1={padX}
                y1={y}
                x2={width - padX}
                y2={y}
                stroke="var(--border-hairline)"
                strokeDasharray="4 4"
              />
              <text
                x={padX - 6}
                y={y + 4}
                textAnchor="end"
                fontSize="10"
                fill="var(--text-muted)"
                className="tabular-nums"
              >
                {lvl}%
              </text>
            </g>
          );
        })}

        <path d={areaPath} fill={`url(#${gradientId})`} />
        <path
          d={linePath}
          fill="none"
          stroke={`url(#${gradientId}-stroke)`}
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {coords.map((pt) => (
          <g key={pt.dateKey}>
            <circle
              cx={pt.x}
              cy={pt.y}
              r="4.2"
              fill="var(--bg-surface)"
              stroke="#38BDF8"
              strokeWidth="2.4"
            >
              <title>{`${pt.label}: ${pt.rate}% (${pt.completedCount}/${pt.dueCount})`}</title>
            </circle>
          </g>
        ))}

        {/* X axis start & end labels */}
        <text
          x={first.x}
          y={height - 8}
          textAnchor="start"
          fontSize="11"
          fill="var(--text-muted)"
        >
          {first.label}
        </text>
        {coords.length > 2 && (
          <text
            x={coords[Math.floor(coords.length / 2)].x}
            y={height - 8}
            textAnchor="middle"
            fontSize="11"
            fill="var(--text-muted)"
          >
            {coords[Math.floor(coords.length / 2)].label}
          </text>
        )}
        <text
          x={last.x}
          y={height - 8}
          textAnchor="end"
          fontSize="11"
          fill="var(--text-muted)"
        >
          {last.label}
        </text>
      </svg>
    </div>
  );
};
