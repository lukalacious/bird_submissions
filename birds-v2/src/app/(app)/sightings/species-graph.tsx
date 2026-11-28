"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { biggestAt, growthAt, sizeAt, type SpeciesGraph } from "@/lib/species-graph";

/**
 * Sightings → Species → Graph. Every species is a dot tied to its family;
 * a dot grows each time another player logs the bird. Drag the day slider,
 * or press play, and the club's list grows from the first bird to today.
 *
 * Drawn on a canvas with a small hand-rolled force layout (no chart
 * library): ~150 nodes, so the all-pairs pass is cheap on a phone.
 */

const DAY = 86_400_000;
/** already on the graph and logged by someone new in this window = "growing now" */
const GROWING_WINDOW = 7 * DAY;
/** how long play takes to run the whole period */
const PLAY_MS = 9000;
const LABELLED = 9;

interface SimNode {
  /** index into graph.nodes, or -1 for a family hub */
  species: number;
  hub: number;
  label: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** current drawn radius, eased towards its target */
  r: number;
}

/** deterministic scatter, so the layout is the same on every visit */
function scatter(i: number) {
  const a = i * 2.399963; // golden angle
  return { x: Math.cos(a), y: Math.sin(a) };
}

function buildSim(graph: SpeciesGraph): SimNode[] {
  // a family with two or more species on the graph gets a hub they hang off
  const members = new Map<string, number>();
  for (const n of graph.nodes) if (n.family) members.set(n.family, (members.get(n.family) ?? 0) + 1);
  const families = [...members.entries()].filter(([, count]) => count > 1).map(([family]) => family);
  const hubIndex = new Map(families.map((f, i) => [f, i]));

  const hubs: SimNode[] = families.map((label, i) => {
    const p = scatter(i + 1);
    const d = 30 + 22 * Math.sqrt(i);
    return { species: -1, hub: -1, label, x: p.x * d, y: p.y * d, vx: 0, vy: 0, r: 3 };
  });
  const species: SimNode[] = graph.nodes.map((n, i) => {
    const hub = n.family ? (hubIndex.get(n.family) ?? -1) : -1;
    const p = scatter(i + 7);
    const origin = hub >= 0 ? hubs[hub] : { x: p.x * 120, y: p.y * 120 };
    return { species: i, hub, label: n.name, x: origin.x + p.x * 30, y: origin.y + p.y * 30, vx: 0, vy: 0, r: 2 };
  });
  return [...hubs, ...species];
}

/** One step of the layout: nodes repel, never overlap, hang off their family, and drift to the middle. */
function step(nodes: SimNode[], alpha: number) {
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    for (let j = i + 1; j < nodes.length; j++) {
      const b = nodes[j];
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let d2 = dx * dx + dy * dy;
      if (d2 < 0.01) {
        dx = 0.1 * (i - j);
        dy = 0.1;
        d2 = dx * dx + dy * dy;
      }
      const d = Math.sqrt(d2);
      const gap = a.r + b.r + 7;
      // gentle long-range push, hard push when they touch
      let f = (60 * alpha) / d2;
      if (d < gap) f += ((gap - d) / d) * 0.6;
      a.vx -= dx * f;
      a.vy -= dy * f;
      b.vx += dx * f;
      b.vy += dy * f;
    }
  }
  for (const n of nodes) {
    if (n.hub >= 0) {
      const h = nodes[n.hub];
      const dx = h.x - n.x;
      const dy = h.y - n.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const f = ((d - (n.r + 12)) / d) * 0.12 * Math.max(alpha, 0.2);
      n.vx += dx * f;
      n.vy += dy * f;
      h.vx -= dx * f * 0.5;
      h.vy -= dy * f * 0.5;
    }
    // steady, so the graph stays one compact shape while dots grow
    const pull = n.species < 0 ? 0.01 : n.hub < 0 ? 0.014 : 0.005;
    n.vx -= n.x * pull;
    n.vy -= n.y * pull;
    n.vx *= 0.82;
    n.vy *= 0.82;
    n.x += n.vx;
    n.y += n.vy;
  }
}

// linear, not by area: the point is to see which ones are pulling ahead
const radiusFor = (size: number, max: number) => (size === 0 ? 2 : 3 + 21 * (size / max));

function readColours(el: HTMLElement) {
  const css = getComputedStyle(el);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return {
    ink: v("--ink"),
    inkSoft: v("--ink-soft"),
    rule: v("--rule"),
    paper: v("--paper-raised"),
    roller: v("--roller"),
    lilac: v("--lilac"),
    font: css.fontFamily,
  };
}

export function SpeciesGraphView({ graph, timeZone, periodLabel }: { graph: SpeciesGraph; timeZone: string; periodLabel: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const sim = useRef<SimNode[]>([]);
  const view = useRef({ scale: 1, cx: 0, cy: 0, width: 0, height: 0 });
  const heat = useRef(1);
  const timeRef = useRef(graph.end);
  const selectedRef = useRef<number | null>(null);

  const days = Math.max(1, Math.ceil((graph.end - graph.start) / DAY));
  const [day, setDay] = useState(days);
  const [playing, setPlaying] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const time = Math.min(graph.end, graph.start + day * DAY);
  const maxSize = Math.max(1, graph.nodes[0]?.times.length ?? 1);

  const dateLabel = useMemo(() => new Intl.DateTimeFormat("en-ZA", { timeZone, day: "numeric", month: "long" }), [timeZone]);
  const top = useMemo(() => biggestAt(graph.nodes, time, 5), [graph.nodes, time]);
  const growing = useMemo(() => graph.nodes.filter((n) => sizeAt(n, time) > 1 && growthAt(n, time, GROWING_WINDOW) > 0).length, [graph.nodes, time]);

  // the draw loop reads these from refs, so moving the slider never restarts it
  useEffect(() => {
    timeRef.current = time;
    selectedRef.current = selected;
    heat.current = Math.max(heat.current, 0.35);
  }, [time, selected]);

  // layout + drawing
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const ctx = el.getContext("2d");
    if (!ctx) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    sim.current = buildSim(graph);
    heat.current = 1;
    let colours = readColours(el);
    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    const recolour = () => {
      colours = readColours(el);
      heat.current = Math.max(heat.current, 0.05);
    };
    scheme.addEventListener("change", recolour);

    function resize() {
      const box = el!.getBoundingClientRect();
      const ratio = window.devicePixelRatio || 1;
      view.current.width = box.width;
      view.current.height = box.height;
      el!.width = Math.round(box.width * ratio);
      el!.height = Math.round(box.height * ratio);
      ctx!.setTransform(ratio, 0, 0, ratio, 0, 0);
      heat.current = Math.max(heat.current, 0.05);
    }
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    resize();

    function settle() {
      const nodes = sim.current;
      const t = timeRef.current;
      let moving = false;
      for (const n of nodes) {
        if (n.species < 0) continue;
        const target = radiusFor(sizeAt(graph.nodes[n.species], t), maxSize);
        if (Math.abs(target - n.r) > 0.05) {
          n.r += (target - n.r) * (still ? 1 : 0.18);
          moving = true;
        }
      }
      if (moving) heat.current = Math.max(heat.current, 0.3);
      step(nodes, Math.max(heat.current, 0.02));
      heat.current *= 0.985;
    }

    function draw() {
      const nodes = sim.current;
      const { width, height } = view.current;
      const t = timeRef.current;
      // fit everything that has been seen, plus a margin for labels
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const n of nodes) {
        minX = Math.min(minX, n.x - n.r);
        maxX = Math.max(maxX, n.x + n.r);
        minY = Math.min(minY, n.y - n.r);
        maxY = Math.max(maxY, n.y + n.r);
      }
      const target = Math.min((width - 24) / Math.max(1, maxX - minX), (height - 48) / Math.max(1, maxY - minY), 2.2);
      const v = view.current;
      const ease = still ? 1 : 0.12;
      v.scale += (target - v.scale) * ease;
      v.cx += ((minX + maxX) / 2 - v.cx) * ease;
      v.cy += ((minY + maxY) / 2 - v.cy) * ease;
      const px = (x: number) => (x - v.cx) * v.scale + width / 2;
      const py = (y: number) => (y - v.cy) * v.scale + height / 2;

      ctx!.clearRect(0, 0, width, height);
      ctx!.lineWidth = 1;
      ctx!.strokeStyle = colours.rule;
      ctx!.beginPath();
      for (const n of nodes) {
        if (n.hub < 0) continue;
        ctx!.moveTo(px(n.x), py(n.y));
        ctx!.lineTo(px(nodes[n.hub].x), py(nodes[n.hub].y));
      }
      ctx!.stroke();

      const labels: { x: number; y: number; r: number; text: string; size: number }[] = [];
      for (const n of nodes) {
        const x = px(n.x);
        const y = py(n.y);
        const r = Math.max(1.5, n.r * v.scale);
        ctx!.beginPath();
        ctx!.arc(x, y, r, 0, Math.PI * 2);
        if (n.species < 0) {
          ctx!.fillStyle = colours.inkSoft;
          ctx!.fill();
          continue;
        }
        const node = graph.nodes[n.species];
        const size = sizeAt(node, t);
        if (size === 0) {
          // not seen yet at this point in the period: a faint placeholder
          ctx!.fillStyle = colours.rule;
          ctx!.fill();
          continue;
        }
        ctx!.globalAlpha = 0.35 + 0.65 * (size / maxSize);
        ctx!.fillStyle = colours.roller;
        ctx!.fill();
        ctx!.globalAlpha = 1;
        if (size > 1 && growthAt(node, t, GROWING_WINDOW) > 0) {
          ctx!.lineWidth = 2.5;
          ctx!.strokeStyle = colours.lilac;
          ctx!.stroke();
        }
        if (selectedRef.current === n.species) {
          ctx!.beginPath();
          ctx!.arc(x, y, r + 4, 0, Math.PI * 2);
          ctx!.lineWidth = 2;
          ctx!.strokeStyle = colours.ink;
          ctx!.stroke();
        }
        labels.push({ x, y, r, text: node.name, size });
      }

      // name the biggest few, and whichever one is selected
      labels.sort((a, b) => b.size - a.size || b.r - a.r);
      const chosen = labels.slice(0, LABELLED);
      const picked = selectedRef.current === null ? null : graph.nodes[selectedRef.current].name;
      const extra = picked ? labels.find((l) => l.text === picked) : null;
      if (extra && !chosen.includes(extra)) chosen.push(extra);
      ctx!.font = `600 12px ${colours.font}`;
      ctx!.textAlign = "center";
      ctx!.textBaseline = "top";
      ctx!.lineJoin = "round";
      const placed: { x: number; y: number; half: number }[] = [];
      for (const l of chosen) {
        const half = ctx!.measureText(l.text).width / 2;
        const x = Math.min(width - half - 4, Math.max(half + 4, l.x));
        const y = Math.min(height - 16, l.y + l.r + 4);
        // a name that would sit on top of a bigger bird's name is left out
        if (placed.some((p) => Math.abs(p.y - y) < 15 && Math.abs(p.x - x) < p.half + half + 6)) continue;
        placed.push({ x, y, half });
        ctx!.lineWidth = 4;
        ctx!.strokeStyle = colours.paper;
        ctx!.strokeText(l.text, x, y);
        ctx!.fillStyle = colours.ink;
        ctx!.fillText(l.text, x, y);
      }
    }

    let frame = 0;
    if (still) {
      // no animation wanted: lay it out in one go, then only redraw on changes
      for (let i = 0; i < 400; i++) settle();
    }
    function tick() {
      if (heat.current > 0.021 || !still) {
        if (heat.current > 0.021) {
          settle();
          draw();
        }
      }
      frame = requestAnimationFrame(tick);
    }
    draw();
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      scheme.removeEventListener("change", recolour);
    };
  }, [graph, maxSize]);

  // play: run the slider from the first day to the last
  useEffect(() => {
    if (!playing) return;
    const from = performance.now();
    const startDay = day >= days ? 0 : day;
    let frame = requestAnimationFrame(function run(now) {
      const next = Math.min(days, startDay + ((now - from) / PLAY_MS) * days);
      setDay(Math.round(next));
      if (next >= days) setPlaying(false);
      else frame = requestAnimationFrame(run);
    });
    return () => cancelAnimationFrame(frame);
    // `day` is only read when play starts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, days]);

  const pick = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      const box = event.currentTarget.getBoundingClientRect();
      const v = view.current;
      const x = (event.clientX - box.left - v.width / 2) / v.scale + v.cx;
      const y = (event.clientY - box.top - v.height / 2) / v.scale + v.cy;
      let best: number | null = null;
      let bestDistance = Infinity;
      for (const n of sim.current) {
        if (n.species < 0) continue;
        // a fingertip, not a cursor: small dots get a generous target
        const reach = Math.max(n.r, 14 / v.scale);
        const d = Math.hypot(n.x - x, n.y - y);
        if (d <= reach && d < bestDistance) {
          best = n.species;
          bestDistance = d;
        }
      }
      setSelected(best);
    },
    []
  );

  if (graph.nodes.length === 0) return <p className="text-ink-soft">Nothing twitched in {periodLabel} yet.</p>;

  const chosen = selected === null ? null : graph.nodes[selected];
  const chosenSize = chosen ? sizeAt(chosen, time) : 0;
  const atEnd = day >= days;

  return (
    <div className="space-y-4">
      <p className="text-ink-soft">
        Each dot is a species, tied to its family. It grows every time another player logs it. Press play to watch {periodLabel} fill in,
        or tap a dot.
      </p>

      <div className="overflow-hidden rounded-2xl border border-rule bg-paper-raised">
        <canvas
          ref={canvas}
          role="img"
          aria-label={`Graph of the club's species in ${periodLabel}. On ${dateLabel.format(time)} the most seen ${top.length === 1 ? "is" : "are"} ${top
            .map((b) => `${b.node.name} (${b.size})`)
            .join(", ")}. The same numbers are in the list under the graph.`}
          onPointerUp={pick}
          className="block h-[26rem] w-full touch-pan-y sm:h-[32rem]"
        />
        <div className="flex items-center gap-3 border-t border-rule px-3 py-2">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            aria-label={playing ? "Pause" : atEnd ? "Play from the start" : "Play"}
            className="flex size-11 shrink-0 items-center justify-center rounded-full bg-roller text-roller-ink"
          >
            {playing ? <Pause aria-hidden className="size-5" /> : atEnd ? <RotateCcw aria-hidden className="size-5" /> : <Play aria-hidden className="size-5" />}
          </button>
          <label className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">
              {dateLabel.format(time)}
              {atEnd && <span className="font-normal text-ink-soft"> · latest</span>}
            </span>
            <input
              type="range"
              min={0}
              max={days}
              step={1}
              value={day}
              onChange={(e) => {
                setPlaying(false);
                setDay(Number(e.target.value));
              }}
              aria-label="Day"
              aria-valuetext={dateLabel.format(time)}
              className="h-11 w-full accent-roller"
            />
          </label>
        </div>
      </div>

      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-soft">
        <li className="flex items-center gap-2">
          <span aria-hidden className="size-3 rounded-full bg-roller" /> bigger = more players have it
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden className="size-3 rounded-full border-2 border-lilac" /> gained a player in the last 7 days ({growing})
        </li>
      </ul>

      {chosen && (
        <section aria-live="polite" className="space-y-1 rounded-2xl border border-roller bg-roller-wash p-4">
          <h3 className="text-lg font-semibold">{chosen.name}</h3>
          <p>
            {chosenSize === 0
              ? `Nobody had it by ${dateLabel.format(time)}. First logged by ${chosen.observers[0]} on ${dateLabel.format(chosen.times[0])}.`
              : `${chosenSize} ${chosenSize === 1 ? "player" : "players"} by ${dateLabel.format(time)}: ${chosen.observers.slice(0, chosenSize).join(", ")}.`}
          </p>
          {chosen.family && <p className="text-sm text-ink-soft">{chosen.family}</p>}
          <Link href={`/twitch?q=${encodeURIComponent(chosen.name)}`} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">
            Find it in Twitch
          </Link>
        </section>
      )}

      <section aria-labelledby="biggest-heading" className="space-y-2">
        <h3 id="biggest-heading" className="text-lg font-semibold">
          Biggest on {dateLabel.format(time)}
        </h3>
        {top.length === 0 ? (
          <p className="text-ink-soft">Nothing logged yet.</p>
        ) : (
          <ol className="divide-y divide-rule rounded-2xl border border-rule bg-paper-raised">
            {top.map(({ node, size }, i) => (
              <li key={node.key}>
                <button
                  type="button"
                  onClick={() => setSelected(graph.nodes.indexOf(node))}
                  className="flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left"
                >
                  <span className="w-5 text-ink-soft tabular-nums">{i + 1}</span>
                  <span className="min-w-0 flex-1 font-semibold">{node.name}</span>
                  <span className="rounded-full bg-paper-sunk px-2 py-1 text-sm font-semibold tabular-nums">
                    {size}
                    <span className="sr-only"> {size === 1 ? "player" : "players"}</span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        )}
      </section>

      {graph.totalSpecies > graph.nodes.length && (
        <p className="text-sm text-ink-soft">
          Showing the {graph.nodes.length} most-seen of {graph.totalSpecies} species. The List view has them all.
        </p>
      )}
    </div>
  );
}
