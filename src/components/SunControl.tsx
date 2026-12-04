import type { Weather } from "../three/atmosphere";
import { useEffect, useMemo, useRef, useState } from "react";
import { dateFor, sunPosition, sunTimes } from "../geo/geo";
import { Icon } from "./Icon";

const MONTHS = [
  "Jan",
  "Feb",
  "Mär",
  "Apr",
  "Mai",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Okt",
  "Nov",
  "Dez",
];
const SEASON_PRESETS: [string, number][] = [
  ["Frühling", 80],
  ["Sommer", 172],
  ["Herbst", 266],
  ["Winter", 355],
];
const TIME_PRESETS: [string, number][] = [
  ["Morgen", 8],
  ["Mittag", 12.5],
  ["Abend", 18.5],
  ["Nacht", 22.5],
];

export const fmtTime = (h: number) => {
  const m = Math.round(h * 60) % (24 * 60);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

function seasonOf(day: number) {
  if (day >= 80 && day < 172) return "Frühling";
  if (day >= 172 && day < 266) return "Sommer";
  if (day >= 266 && day < 355) return "Herbst";
  return "Winter";
}

interface Props {
  day: number;
  hour: number;
  onDay(d: number): void;
  onHour(h: number): void;
  lat: number;
  lon: number;
  /** Shown when the project has no location yet. */
  approximate: boolean;
  open: boolean;
  onOpen(o: boolean): void;
  compact?: boolean;
  lightMode: "auto" | "on" | "off";
  onLightMode(m: "auto" | "on" | "off"): void;
  weather?: Weather;
  onWeather?(w: Weather): void;
}

/** Drag through the day and the year to see light, shadows and sky change. */
export function SunControl({
  day,
  hour,
  onDay,
  onHour,
  lat,
  lon,
  approximate,
  open,
  onOpen,
  compact,
  lightMode,
  onLightMode,
  weather,
  onWeather,
}: Props) {
  const year = new Date().getFullYear();
  const [playing, setPlaying] = useState<null | "day" | "year">(null);
  const hourRef = useRef(hour);
  hourRef.current = hour;
  const dayRef = useRef(day);
  dayRef.current = day;

  // Time-lapse: a day in ~12 s, or a year (at the chosen hour) in ~20 s.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (playing === "day") onHour((hourRef.current + dt * 2) % 24);
      else onDay(((dayRef.current - 1 + dt * 18) % 365) + 1);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, onHour, onDay]);

  const dayInt = Math.round(day);
  const times = useMemo(
    () => sunTimes(year, dayInt, lat, lon),
    [year, dayInt, lat, lon],
  );
  const sun = sunPosition(dateFor(year, dayInt, hour), lat, lon);
  const date = dateFor(year, dayInt, 12);
  const dateLabel = `${date.getDate()}. ${MONTHS[date.getMonth()]}`;

  if (!open) {
    return (
      <button
        className={`stage-float chip sun-chip ${compact ? "walk" : ""}`}
        onClick={() => onOpen(true)}
        aria-label="Tages- und Jahreszeit einstellen"
      >
        <Icon name={sun.elevation > 0 ? "sun" : "moon"} size={15} />{" "}
        {fmtTime(hour)} · {dateLabel}
      </button>
    );
  }

  // Day/night gradient for the time track, from sunrise and sunset.
  const pct = (h: number | null, fallback: number) =>
    `${(((h ?? fallback) / 24) * 100).toFixed(1)}%`;
  const track =
    times.rise === null && times.set === null
      ? sun.elevation > 0
        ? "linear-gradient(90deg,#9fc7e8,#9fc7e8)"
        : "linear-gradient(90deg,#1f2a3d,#1f2a3d)"
      : `linear-gradient(90deg,#1f2a3d 0%,#1f2a3d calc(${pct(times.rise, 6)} - 4%),#f0a868 ${pct(times.rise, 6)},#9fc7e8 calc(${pct(times.rise, 6)} + 6%),#9fc7e8 calc(${pct(times.set, 18)} - 6%),#f0a868 ${pct(times.set, 18)},#1f2a3d calc(${pct(times.set, 18)} + 4%),#1f2a3d 100%)`;

  return (
    <div
      className={`sun-panel ${compact ? "walk" : ""}`}
      aria-label="Tages- und Jahreszeit"
    >
      <div className="row">
        <span className="sun-title">
          <Icon name={sun.elevation > 0 ? "sun" : "moon"} size={15} />{" "}
          <b className="mono">{fmtTime(hour)}</b> · {dateLabel}
        </span>
        <button
          className="btn ghost icon sm"
          onClick={() => onOpen(false)}
          aria-label="Zeitregler einklappen"
        >
          <Icon name="close" size={14} />
        </button>
      </div>

      <div className="slider-block">
        <div className="row small">
          <span>Tageszeit</span>
          <span className="muted mono">
            ↑ {times.rise !== null ? fmtTime(times.rise) : "–"} ↓{" "}
            {times.set !== null ? fmtTime(times.set) : "–"}
          </span>
        </div>
        <input
          type="range"
          className="time-range"
          style={{ background: track }}
          min={0}
          max={23.75}
          step={0.25}
          value={hour}
          onChange={(e) => {
            setPlaying(null);
            onHour(parseFloat(e.target.value));
          }}
          aria-label="Uhrzeit"
          aria-valuetext={fmtTime(hour)}
        />
        <div className="ticks mono">
          <span>0</span>
          <span>6</span>
          <span>12</span>
          <span>18</span>
          <span>24</span>
        </div>
        <div className="chips-wrap">
          {TIME_PRESETS.map(([l, h]) => (
            <button
              key={l}
              className="chip"
              aria-pressed={Math.abs(hour - h) < 0.01}
              onClick={() => (setPlaying(null), onHour(h))}
            >
              {l}
            </button>
          ))}
          <button
            className="chip"
            aria-pressed={playing === "day"}
            onClick={() => setPlaying(playing === "day" ? null : "day")}
            aria-label="Tag im Zeitraffer abspielen"
          >
            <Icon name={playing === "day" ? "pause" : "play"} size={13} /> Tag
          </button>
        </div>
      </div>

      <div className="slider-block">
        <div className="row small">
          <span>Jahreszeit</span>
          <span className="muted">{seasonOf(dayInt)}</span>
        </div>
        <input
          type="range"
          className="season-range"
          min={1}
          max={365}
          step={1}
          value={dayInt}
          onChange={(e) => {
            setPlaying(null);
            onDay(parseInt(e.target.value, 10));
          }}
          aria-label="Tag im Jahr"
          aria-valuetext={dateLabel}
        />
        <div className="ticks months">
          {MONTHS.map((m) => (
            <span key={m}>{m[0]}</span>
          ))}
        </div>
        <div className="chips-wrap">
          {SEASON_PRESETS.map(([l, d]) => (
            <button
              key={l}
              className="chip"
              aria-pressed={dayInt === d}
              onClick={() => (setPlaying(null), onDay(d))}
            >
              {l}
            </button>
          ))}
          <button
            className="chip"
            aria-pressed={playing === "year"}
            onClick={() => setPlaying(playing === "year" ? null : "year")}
            aria-label="Jahr im Zeitraffer abspielen"
          >
            <Icon name={playing === "year" ? "pause" : "play"} size={13} /> Jahr
          </button>
        </div>
      </div>

      <div className="row small light-row">
        <span>Licht innen</span>
        <div className="segmented">
          {(
            [
              ["auto", "Auto"],
              ["on", "An"],
              ["off", "Aus"],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              aria-pressed={lightMode === k}
              onClick={() => onLightMode(k)}
            >
              {l}
            </button>
          ))}
        </div>
      </div>
      {weather && onWeather && (
        <div className="row small light-row">
          <span>Wetter</span>
          <div className="segmented">
            {(
              [
                ["clear", "Klar"],
                ["rain", "Regen"],
                ["snow", "Schnee"],
              ] as const
            ).map(([k, l]) => (
              <button
                key={k}
                aria-pressed={weather === k}
                onClick={() => onWeather(k)}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
      )}
      {!compact && (
        <div className="row small muted">
          <span>Sonnenhöhe {Math.round(sun.elevation)}°</span>
          <span>
            Richtung{" "}
            {
              ["N", "NO", "O", "SO", "S", "SW", "W", "NW"][
                Math.round(sun.azimuth / 45) % 8
              ]
            }
          </span>
        </div>
      )}
      {approximate && !compact && (
        <p className="muted tiny">
          Ohne Standort gilt die Mitte Deutschlands. Für genaue Werte den
          Standort setzen.
        </p>
      )}
    </div>
  );
}
