"use client";

import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Crown, Flag, Medal, Trophy, Users } from "lucide-react";
import type { YearWrap, WrapPlayer } from "@/lib/year-wrap";

type Wrap = YearWrap & { year: number; currentUserId: string | null };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Categorical slots (validated reference palette, light mode), fixed order:
// players still in get slots by final standing; dropped-out players are neutral.
const SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
const DROPPED = "#b5b5b5";

interface Series {
  id: string;
  name: string;
  color: string;
  stillIn: boolean;
  values: (number | null)[]; // index 0 = January
}

interface Marker {
  month: number;
  value: number;
  seriesId: string;
}

// ---------- chart geometry ----------
const W = 640;
const H = 300;
const PAD = { top: 16, right: 16, bottom: 28, left: 40 };

function niceMax(v: number) {
  if (v <= 0) return 10;
  const step = v > 200 ? 50 : v > 60 ? 20 : 10;
  return Math.ceil(v / step) * step;
}

function LineChart({
  title,
  description,
  series,
  months,
  markers,
  highlighted,
  valueLabel,
}: {
  title: string;
  description: string;
  series: Series[];
  months: number[];
  markers: Marker[];
  highlighted: string | null;
  valueLabel: string;
}) {
  const [hover, setHover] = useState<number | null>(null); // month
  const yMax = niceMax(Math.max(0, ...series.flatMap((s) => s.values.filter((v): v is number => v !== null))));
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const n = Math.max(months.length, 2);
  const x = (month: number) => PAD.left + ((month - 1) / (n - 1)) * innerW;
  const y = (v: number) => PAD.top + innerH - (v / yMax) * innerH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * yMax));

  const pathFor = (values: (number | null)[]) => {
    let d = "";
    let open = false;
    for (const m of months) {
      const v = values[m - 1];
      if (v === null || v === undefined) {
        open = false;
        continue;
      }
      d += `${open ? "L" : "M"}${x(m).toFixed(1)},${y(v).toFixed(1)}`;
      open = true;
    }
    return d;
  };

  // Draw dropped-out first, then still-in, highlighted last (on top)
  const ordered = [...series].sort(
    (a, b) =>
      Number(a.id === highlighted) - Number(b.id === highlighted) || Number(a.stillIn) - Number(b.stillIn)
  );

  const hoverRows =
    hover === null
      ? []
      : series
          .map((s) => ({ s, v: s.values[hover - 1] }))
          .filter((r): r is { s: Series; v: number } => r.v !== null && r.v !== undefined)
          .sort((a, b) => b.v - a.v)
          .slice(0, 8);

  function onMove(e: React.PointerEvent<SVGRectElement>) {
    const svg = e.currentTarget.ownerSVGElement!;
    const rect = svg.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const idx = Math.round(((px - PAD.left) / innerW) * (n - 1));
    setHover(months[Math.min(months.length - 1, Math.max(0, idx))] ?? null);
  }

  return (
    <figure className="space-y-2">
      <figcaption>
        <h3 className="font-semibold text-gray-900">{title}</h3>
        <p className="text-sm text-gray-600">{description}</p>
      </figcaption>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={title}>
          {/* grid + y axis */}
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke="#ececec" strokeWidth={1} />
              <text x={PAD.left - 8} y={y(t)} textAnchor="end" dominantBaseline="middle" className="fill-gray-500 text-[11px]">
                {t}
              </text>
            </g>
          ))}
          {/* x axis */}
          {months.map((m) => (
            <text key={m} x={x(m)} y={H - 8} textAnchor="middle" className="fill-gray-500 text-[11px]">
              {MONTHS[m - 1]}
            </text>
          ))}

          {/* crosshair */}
          {hover !== null && (
            <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + innerH} stroke="#9ca3af" strokeDasharray="3 3" />
          )}

          {/* lines */}
          {ordered.map((s) => {
            const isHi = s.id === highlighted;
            const dim = highlighted !== null && !isHi;
            return (
              <motion.path
                key={s.id}
                d={pathFor(s.values)}
                fill="none"
                stroke={s.color}
                strokeWidth={isHi ? 3.5 : s.stillIn ? 2 : 1.5}
                strokeLinejoin="round"
                strokeLinecap="round"
                opacity={dim ? 0.15 : s.stillIn ? 1 : 0.55}
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 1.2, ease: "easeOut" }}
              />
            );
          })}

          {/* markers: crowns / lead changes */}
          {markers.map((mk) => {
            const s = series.find((x) => x.id === mk.seriesId);
            if (!s) return null;
            const dim = highlighted !== null && highlighted !== mk.seriesId;
            const cx = x(mk.month);
            const cy = y(mk.value);
            return (
              <g key={`${mk.month}-${mk.seriesId}`} opacity={dim ? 0.25 : 1}>
                <circle cx={cx} cy={cy} r={5} fill={s.color} stroke="#fff" strokeWidth={2} />
              </g>
            );
          })}

          {/* hover points */}
          {hoverRows.map(({ s, v }) => (
            <circle key={s.id} cx={x(hover!)} cy={y(v)} r={4} fill={s.color} stroke="#fff" strokeWidth={2} />
          ))}

          {/* hit area */}
          <rect
            x={PAD.left - 12}
            y={PAD.top}
            width={innerW + 24}
            height={innerH}
            fill="transparent"
            onPointerMove={onMove}
            onPointerDown={onMove}
            onPointerLeave={() => setHover(null)}
          />
        </svg>

        {/* tooltip */}
        {hover !== null && hoverRows.length > 0 && (
          <div
            className="pointer-events-none absolute top-2 z-10 rounded-lg border border-gray-200 bg-white/95 px-3 py-2 text-xs shadow-md"
            style={
              x(hover) / W > 0.55
                ? { right: `${(1 - x(hover) / W) * 100 + 2}%` }
                : { left: `${(x(hover) / W) * 100 + 2}%` }
            }
          >
            <p className="mb-1 font-semibold text-gray-900">{MONTHS[hover - 1]}</p>
            {hoverRows.map(({ s, v }) => (
              <p key={s.id} className="flex items-center gap-2 text-gray-700">
                <span className="inline-block h-2 w-2 rounded-full" style={{ background: s.color }} />
                <span className="flex-1 truncate">{s.name}</span>
                <span className="font-medium tabular-nums text-gray-900">
                  {v} {valueLabel}
                </span>
              </p>
            ))}
          </div>
        )}
      </div>
    </figure>
  );
}

// ---------- page view ----------
function StatCard({ icon, label, value, detail }: { icon: React.ReactNode; label: string; value: string; detail: string }) {
  return (
    <div className="rounded-xl border border-gray-100 bg-white p-4 shadow-sm">
      <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-gray-500">
        {icon}
        {label}
      </div>
      <p className="mt-1 truncate text-lg font-bold text-gray-900">{value}</p>
      <p className="text-sm text-gray-600">{detail}</p>
    </div>
  );
}

function topBy(players: WrapPlayer[], key: "monthsLed" | "monthsWon") {
  const best = Math.max(0, ...players.map((p) => p[key]));
  return { best, names: players.filter((p) => p[key] === best && best > 0).map((p) => p.name) };
}

export function YearWrapView({ wrap }: { wrap: Wrap }) {
  const [highlighted, setHighlighted] = useState<string | null>(null);

  const colorOf = useMemo(() => {
    const map = new Map<string, string>();
    wrap.players
      .filter((p) => p.stillIn)
      .forEach((p, i) => map.set(p.userId, SERIES[i] ?? DROPPED));
    return map;
  }, [wrap.players]);

  if (wrap.months.length === 0) {
    return <p className="py-12 text-center text-gray-500">No birds recorded for {wrap.year} yet.</p>;
  }

  const series = (kind: "monthly" | "cumulative"): Series[] =>
    wrap.players.map((p) => ({
      id: p.userId,
      name: p.name,
      color: colorOf.get(p.userId) ?? DROPPED,
      stillIn: p.stillIn,
      values:
        kind === "cumulative"
          ? p.cumulative
          : p.monthly.map((v, i) => (i + 1 <= p.lastActiveMonth ? v : null)),
    }));

  const champion = wrap.players[0];
  const led = topBy(wrap.players, "monthsLed");
  const won = topBy(wrap.players, "monthsWon");
  const stillIn = wrap.players.filter((p) => p.stillIn);
  const dropped = wrap.players.filter((p) => !p.stillIn);

  const crownMarkers: Marker[] = wrap.monthlyChampions.map((c) => ({
    month: c.month,
    value: c.birds,
    seriesId: c.userId,
  }));
  const leadMarkers: Marker[] = wrap.leadChanges.map((c) => ({
    month: c.month,
    value: c.total,
    seriesId: c.toUserId,
  }));

  const toggle = (id: string) => setHighlighted((h) => (h === id ? null : id));

  return (
    <div className="space-y-8">
      {/* Headline numbers */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard
          icon={<Trophy className="h-4 w-4 text-yellow-500" />}
          label="Most birds"
          value={champion.name}
          detail={`${champion.total} birds`}
        />
        <StatCard
          icon={<Flag className="h-4 w-4 text-purple-600" />}
          label="Longest in the lead"
          value={led.names.join(" & ") || "-"}
          detail={`${led.best} month${led.best === 1 ? "" : "s"} on top`}
        />
        <StatCard
          icon={<Crown className="h-4 w-4 text-amber-500" />}
          label="Most monthly wins"
          value={won.names.join(" & ") || "-"}
          detail={`${won.best} month${won.best === 1 ? "" : "s"} won`}
        />
        <StatCard
          icon={<Users className="h-4 w-4 text-green-600" />}
          label="Still in the game"
          value={`${stillIn.length} of ${wrap.players.length}`}
          detail={`played ${MONTHS[wrap.lastMonth - 1]}`}
        />
      </div>

      {/* Legend: tap to highlight */}
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          {stillIn.map((p) => (
            <button
              key={p.userId}
              onClick={() => toggle(p.userId)}
              aria-pressed={highlighted === p.userId}
              className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                highlighted === p.userId ? "border-gray-900 bg-gray-900 text-white" : "border-gray-200 bg-white text-gray-700"
              }`}
            >
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: colorOf.get(p.userId) }} />
              {p.name}
              {p.userId === wrap.currentUserId && <span className="opacity-70">(you)</span>}
            </button>
          ))}
          <span className="flex items-center gap-1.5 px-1 text-xs text-gray-500">
            <span className="h-0.5 w-4 rounded" style={{ background: DROPPED }} />
            Dropped out ({dropped.length})
          </span>
        </div>
        {highlighted !== null && (
          <button onClick={() => setHighlighted(null)} className="text-xs text-purple-700 underline">
            Clear highlight
          </button>
        )}
      </div>

      <LineChart
        title="Birds per month"
        description="Real birds each player twitched per month (jokers not counted). Dots mark each month's top twitcher."
        series={series("monthly")}
        months={wrap.months}
        markers={crownMarkers}
        highlighted={highlighted}
        valueLabel="birds"
      />

      {/* Monthly champions table */}
      <div className="overflow-hidden rounded-xl border border-gray-100 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
            <tr>
              <th className="px-3 py-2">Month</th>
              <th className="px-3 py-2">Top twitcher</th>
              <th className="px-3 py-2 text-right">Birds</th>
            </tr>
          </thead>
          <tbody>
            {wrap.monthlyChampions.map((c) => (
              <tr key={c.month} className="border-t border-gray-100">
                <td className="px-3 py-2 text-gray-600">{MONTHS[c.month - 1]}</td>
                <td className="px-3 py-2">
                  <span className="font-medium text-gray-900">{c.name}</span>
                  {c.tiedWith.length > 0 && (
                    <span className="block text-xs text-gray-500">
                      🃏 {c.jokers} jokers broke a tie with {c.tiedWith.join(", ")}
                    </span>
                  )}
                </td>
                <td className="px-3 py-2 text-right font-medium tabular-nums text-gray-900">{c.birds}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <LineChart
        title="The race"
        description="Running total of real birds. Dots mark each time the lead changed hands."
        series={series("cumulative")}
        months={wrap.months}
        markers={leadMarkers}
        highlighted={highlighted}
        valueLabel="birds"
      />

      {/* Lead changes */}
      <ol className="flex flex-wrap items-center gap-2 text-sm">
        {wrap.leadChanges.map((c, i) => (
          <li key={c.month} className="flex items-center gap-2">
            {i > 0 && <span className="text-gray-400">→</span>}
            <span className="flex items-center gap-1.5 rounded-full border border-gray-200 bg-white px-2.5 py-1">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: colorOf.get(c.toUserId) ?? DROPPED }} />
              <span className="text-gray-500">{MONTHS[c.month - 1]}</span>
              <span className="font-medium text-gray-900">{c.toName}</span>
            </span>
          </li>
        ))}
      </ol>

      {/* Final standings table */}
      <div className="overflow-hidden rounded-xl border border-gray-100 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
            <tr>
              <th className="px-3 py-2">#</th>
              <th className="px-3 py-2">Player</th>
              <th className="px-3 py-2 text-right">Birds</th>
              <th className="hidden px-3 py-2 text-right sm:table-cell">Months led</th>
              <th className="hidden px-3 py-2 text-right sm:table-cell">Months won</th>
              <th className="px-3 py-2 text-right">Last month</th>
            </tr>
          </thead>
          <tbody>
            {wrap.players.map((p, i) => (
              <tr
                key={p.userId}
                onClick={() => toggle(p.userId)}
                className={`cursor-pointer border-t border-gray-100 ${highlighted === p.userId ? "bg-purple-50" : ""} ${
                  p.stillIn ? "" : "text-gray-500"
                }`}
              >
                <td className="px-3 py-2 tabular-nums">
                  {i < 3 ? <Medal className={`h-4 w-4 ${["text-yellow-500", "text-gray-400", "text-amber-600"][i]}`} /> : i + 1}
                </td>
                <td className="px-3 py-2">
                  <span className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 flex-shrink-0 rounded-full" style={{ background: colorOf.get(p.userId) ?? DROPPED }} />
                    <span className={p.stillIn ? "font-medium text-gray-900" : ""}>{p.name}</span>
                    {p.userId === wrap.currentUserId && <span className="text-xs text-purple-600">(you)</span>}
                  </span>
                </td>
                <td className="px-3 py-2 text-right font-medium tabular-nums">{p.total}</td>
                <td className="hidden px-3 py-2 text-right tabular-nums sm:table-cell">{p.monthsLed || "-"}</td>
                <td className="hidden px-3 py-2 text-right tabular-nums sm:table-cell">{p.monthsWon || "-"}</td>
                <td className="px-3 py-2 text-right">{p.stillIn ? "Still in" : MONTHS[p.lastActiveMonth - 1]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
