/* AD-105 · Icônes météo façon SF Symbols (multicolores), en SVG inline. */
import type { CSSProperties, ReactNode } from "react";

type Family =
  | "sun" | "moon" | "sunCloud" | "moonCloud" | "cloud" | "fog" | "wind"
  | "drizzle" | "rain" | "heavyRain" | "thunder" | "snow" | "sleet" | "hail" | "hot" | "cold";

const FAMILY: Record<string, Family> = {
  Clear: "sun", MostlyClear: "sun", PartlyCloudy: "sunCloud", MostlyCloudy: "cloud", Cloudy: "cloud",
  Foggy: "fog", Haze: "fog", Smoky: "fog", BlowingDust: "fog", Breezy: "wind", Windy: "wind",
  Drizzle: "drizzle", SunShowers: "drizzle", Rain: "rain", HeavyRain: "heavyRain",
  IsolatedThunderstorms: "thunder", ScatteredThunderstorms: "thunder", StrongStorms: "thunder",
  Thunderstorms: "thunder", Hurricane: "thunder", TropicalStorm: "thunder",
  Flurries: "snow", SunFlurries: "snow", Snow: "snow", HeavySnow: "snow", Blizzard: "snow", BlowingSnow: "snow",
  Sleet: "sleet", WintryMix: "sleet", FreezingDrizzle: "sleet", FreezingRain: "sleet", Hail: "hail",
  Hot: "hot", Frigid: "cold",
};

const LABEL: Record<string, string> = {
  Clear: "Ensoleillé", MostlyClear: "Plutôt ensoleillé", PartlyCloudy: "Partiellement nuageux",
  MostlyCloudy: "Plutôt nuageux", Cloudy: "Nuageux", Foggy: "Brouillard", Haze: "Brume", Smoky: "Fumée",
  BlowingDust: "Poussière", Breezy: "Brise", Windy: "Venteux", Drizzle: "Bruine", SunShowers: "Averses",
  Rain: "Pluie", HeavyRain: "Forte pluie", IsolatedThunderstorms: "Orages isolés",
  ScatteredThunderstorms: "Orages épars", StrongStorms: "Violents orages", Thunderstorms: "Orages",
  Hurricane: "Ouragan", TropicalStorm: "Tempête tropicale", Flurries: "Averses de neige",
  SunFlurries: "Averses de neige", Snow: "Neige", HeavySnow: "Fortes chutes de neige", Blizzard: "Blizzard",
  BlowingSnow: "Poudrerie", Sleet: "Neige fondue", WintryMix: "Pluie et neige", FreezingDrizzle: "Bruine verglaçante",
  FreezingRain: "Pluie verglaçante", Hail: "Grêle", Hot: "Chaleur", Frigid: "Grand froid",
};

export function weatherLabel(code: string): string {
  return LABEL[code] ?? "—";
}

const SUN = "#FFC400";
const CLOUD = "#D7DCE3";
const CLOUD_DARK = "#AEB6C1";
const DROP = "#2FA4F2";
const BOLT = "#FFC400";

const cloudPath = "M7.2 19h10.3a4.2 4.2 0 0 0 .5-8.37A5.6 5.6 0 0 0 7.3 9.2a4.9 4.9 0 0 0-.1 9.8Z";
const smallCloud = "M8.4 20h9.1a3.6 3.6 0 0 0 .4-7.18 4.8 4.8 0 0 0-9.2-1.2A4.3 4.3 0 0 0 8.4 20Z";

function Sun({ cx = 12, cy = 12, r = 4.6 }: { cx?: number; cy?: number; r?: number }) {
  const rays = [0, 45, 90, 135, 180, 225, 270, 315];
  return (
    <g>
      {rays.map((a) => {
        const rad = (a * Math.PI) / 180;
        const r1 = r + 2.2;
        const r2 = r + 4.2;
        return (
          <line key={a} x1={cx + Math.cos(rad) * r1} y1={cy + Math.sin(rad) * r1} x2={cx + Math.cos(rad) * r2} y2={cy + Math.sin(rad) * r2}
            stroke={SUN} strokeWidth={1.9} strokeLinecap="round" />
        );
      })}
      <circle cx={cx} cy={cy} r={r} fill={SUN} />
    </g>
  );
}

function Moon({ dx = 0, dy = 0, s = 1 }: { dx?: number; dy?: number; s?: number }) {
  return (
    <path transform={"translate(" + dx + " " + dy + ") scale(" + s + ")"}
      d="M14.5 3.2a8.6 8.6 0 1 0 6.3 13.6A7 7 0 0 1 14.5 3.2Z" fill="#8E9BB0" />
  );
}

function Drops({ n = 3, heavy = false, color = DROP }: { n?: number; heavy?: boolean; color?: string }) {
  const xs = n === 2 ? [9.5, 14.5] : [8, 12, 16];
  return (
    <g stroke={color} strokeWidth={heavy ? 2.2 : 1.8} strokeLinecap="round">
      {xs.map((x) => (
        <line key={x} x1={x} y1={20.6} x2={x - 1} y2={heavy ? 23.6 : 22.8} />
      ))}
    </g>
  );
}

export function WeatherIcon({ code, day = true, size = 24, style }: { code: string; day?: boolean; size?: number; style?: CSSProperties }) {
  let f: Family = FAMILY[code] ?? "cloud";
  if (!day && f === "sun") f = "moon";
  if (!day && f === "sunCloud") f = "moonCloud";
  let body: ReactNode;
  switch (f) {
    case "sun":
    case "hot":
      body = <Sun />;
      break;
    case "moon":
      body = <Moon dx={1} dy={1} s={0.9} />;
      break;
    case "sunCloud":
      body = (<><Sun cx={9} cy={8.5} r={3.6} /><path d={smallCloud} fill={CLOUD} stroke="#fff" strokeWidth={1.2} /></>);
      break;
    case "moonCloud":
      body = (<><Moon dx={0} dy={0} s={0.62} /><path d={smallCloud} fill={CLOUD} stroke="#fff" strokeWidth={1.2} /></>);
      break;
    case "fog":
      body = (
        <g stroke={CLOUD_DARK} strokeWidth={2} strokeLinecap="round">
          <line x1={4} y1={8} x2={20} y2={8} /><line x1={6} y1={12} x2={18} y2={12} /><line x1={4} y1={16} x2={20} y2={16} />
        </g>
      );
      break;
    case "wind":
      body = (
        <g fill="none" stroke={CLOUD_DARK} strokeWidth={2} strokeLinecap="round">
          <path d="M3 9h11a3 3 0 1 0-3-3" /><path d="M3 14h15a3 3 0 1 1-3 3" /><path d="M3 19h7" />
        </g>
      );
      break;
    case "drizzle":
      body = (<><path d={cloudPath} transform="translate(0 -3)" fill={CLOUD} /><Drops n={2} /></>);
      break;
    case "rain":
      body = (<><path d={cloudPath} transform="translate(0 -3)" fill={CLOUD_DARK} /><Drops /></>);
      break;
    case "heavyRain":
      body = (<><path d={cloudPath} transform="translate(0 -3)" fill={CLOUD_DARK} /><Drops heavy /></>);
      break;
    case "thunder":
      body = (<><path d={cloudPath} transform="translate(0 -3)" fill={CLOUD_DARK} /><path d="M12.6 15.5 9.8 20h2.6l-1.2 3.6 3.6-5h-2.6l1.2-3.1Z" fill={BOLT} /></>);
      break;
    case "snow":
    case "cold":
      body = (
        <><path d={cloudPath} transform="translate(0 -3)" fill={CLOUD} />
          <g fill="#7FC8F8">{[8, 12, 16].map((x, i) => <circle key={x} cx={x} cy={i === 1 ? 22 : 21} r={1.25} />)}</g></>
      );
      break;
    case "sleet":
      body = (<><path d={cloudPath} transform="translate(0 -3)" fill={CLOUD_DARK} /><Drops n={2} /><circle cx={12} cy={22} r={1.2} fill="#7FC8F8" /></>);
      break;
    case "hail":
      body = (<><path d={cloudPath} transform="translate(0 -3)" fill={CLOUD_DARK} /><g fill="#9FB3C8">{[8, 12, 16].map((x) => <circle key={x} cx={x} cy={21.5} r={1.4} />)}</g></>);
      break;
    default:
      body = <path d={cloudPath} fill={CLOUD} stroke={CLOUD_DARK} strokeWidth={0.6} />;
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 25" style={style} aria-hidden focusable="false">
      {body}
    </svg>
  );
}
