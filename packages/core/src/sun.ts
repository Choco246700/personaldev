/**
 * Sunrise and sunset from a place and a date.
 *
 * The solar position formulas are the standard low-precision ones (Meeus,
 * "Astronomical Algorithms", as used by NOAA's calculator and SunCalc): good to
 * about a minute away from the poles, which is far finer than the sky needs.
 */
import { ZONE_COORDS } from "./zone-coords";

export interface Place {
  lat: number;
  lon: number;
}

export interface SunTimes {
  /** Null when the sun doesn't rise or set that day (polar day or night). */
  sunrise: Date | null;
  sunset: Date | null;
  solarNoon: Date;
  /** Civil twilight: the sun 6° below the horizon. */
  dawn: Date | null;
  dusk: Date | null;
  polar: "day" | "night" | null;
}

const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;
const J1970 = 2440588;
const J2000 = 2451545;
const OBLIQUITY = RAD * 23.4397;
const J0 = 0.0009;

const toDays = (date: Date) => date.getTime() / DAY_MS - 0.5 + J1970 - J2000;
const fromJulian = (j: number) => new Date((j + 0.5 - J1970) * DAY_MS);
const meanAnomaly = (d: number) => RAD * (357.5291 + 0.98560028 * d);
function eclipticLongitude(m: number) {
  const centre = RAD * (1.9148 * Math.sin(m) + 0.02 * Math.sin(2 * m) + 0.0003 * Math.sin(3 * m));
  return m + centre + RAD * 102.9372 + Math.PI;
}
const declination = (l: number) => Math.asin(Math.sin(OBLIQUITY) * Math.sin(l));
const approxTransit = (ht: number, lw: number, n: number) => J0 + (ht + lw) / (2 * Math.PI) + n;
const solarTransit = (ds: number, m: number, l: number) => J2000 + ds + 0.0053 * Math.sin(m) - 0.0069 * Math.sin(2 * l);

/**
 * Sun times for the solar day nearest `date` at `place`. Pass a time around
 * the middle of the local day to get that day's times.
 */
export function sunTimes(date: Date, place: Place): SunTimes {
  const lw = RAD * -place.lon;
  const phi = RAD * place.lat;
  const n = Math.round(toDays(date) - J0 - lw / (2 * Math.PI));
  const ds = approxTransit(0, lw, n);
  const m = meanAnomaly(ds);
  const l = eclipticLongitude(m);
  const dec = declination(l);
  const noon = solarTransit(ds, m, l);

  // Julian date the sun crosses `altitude` (degrees) after noon, or null if it never does.
  const crossing = (altitude: number) => {
    const cosH = (Math.sin(RAD * altitude) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec));
    if (cosH < -1 || cosH > 1 || Number.isNaN(cosH)) return null;
    return solarTransit(approxTransit(Math.acos(cosH), lw, n), m, l);
  };
  const set = crossing(-0.833);
  const dusk = crossing(-6);
  const pair = (j: number | null): [Date | null, Date | null] => (j === null ? [null, null] : [fromJulian(noon - (j - noon)), fromJulian(j)]);
  const [sunrise, sunset] = pair(set);
  const [dawn, duskDate] = pair(dusk);

  // Which polar case: is the sun above the horizon at noon?
  const noonAltitude = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec));
  return {
    sunrise,
    sunset,
    solarNoon: fromJulian(noon),
    dawn,
    dusk: duskDate,
    polar: set === null ? (noonAltitude > 0 ? "day" : "night") : null,
  };
}

/** Approximate coordinates for a time zone, or null for zones with no place (UTC, Etc/…). */
export function placeForZone(timeZone: string | null | undefined): Place | null {
  const c = timeZone ? ZONE_COORDS[timeZone] : undefined;
  return c ? { lat: c[0], lon: c[1] } : null;
}

/** Rounds a precise location to two decimals (about 1 km), which is all sun times need. */
export function coarsePlace(p: Place): Place {
  return { lat: Math.round(p.lat * 100) / 100, lon: Math.round(p.lon * 100) / 100 };
}

export interface SunHours {
  /** Fractional hours on the given clock (0–24). */
  sunrise: number;
  sunset: number;
  times: SunTimes;
}

/**
 * Sunrise and sunset as fractional hours of the day on a clock, `hourOf`
 * (the device's local clock by default). In polar day or night the sun is
 * treated as up for all but half an hour, or for half an hour around noon,
 * so the sky still moves through the day.
 */
export function sunHours(day: Date, place: Place, hourOf: (d: Date) => number = localHour): SunHours {
  const mid = new Date(day);
  mid.setHours(12, 0, 0, 0);
  const times = sunTimes(mid, place);
  if (times.sunrise && times.sunset) {
    return { sunrise: hourOf(times.sunrise), sunset: hourOf(times.sunset), times };
  }
  const noon = hourOf(times.solarNoon);
  const half = times.polar === "day" ? 11.75 : 0.25;
  return { sunrise: noon - half, sunset: noon + half, times };
}

const localHour = (d: Date) => d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
