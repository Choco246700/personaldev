import { skyAt } from "@lifepilot/core/sky";

/**
 * Inline script that paints the right sky before React hydrates.
 * The table is computed on the server (96 entries, every 15 minutes) and the
 * script picks the entry for the visitor's local time and stored mode.
 */
export function SkyBoot() {
  const table = Array.from({ length: 96 }, (_, i) => {
    const s = skyAt(i / 4);
    return [s.zenith, s.mid, s.horizon, s.glow, +s.stars.toFixed(2), s.dark ? 1 : 0, +s.body.x.toFixed(3), +s.body.y.toFixed(3)];
  });
  const script = `(function(){try{var T=${JSON.stringify(table)};var m=localStorage.getItem("lp-sky")||"live";var d=new Date();var h=m==="day"?11:m==="night"?22:d.getHours()+d.getMinutes()/60;var e=T[Math.floor(h*4)%96];var r=document.documentElement,s=r.style;s.setProperty("--sky-zenith",e[0]);s.setProperty("--sky-mid",e[1]);s.setProperty("--sky-horizon",e[2]);s.setProperty("--sky-glow",e[3]);s.setProperty("--sky-stars",e[4]);s.setProperty("--body-x",(8+e[6]*84)+"%");s.setProperty("--body-y",(70-e[7]*58)+"%");r.dataset.sky=e[5]?"night":"day";}catch(_){}})();`;
  return <script dangerouslySetInnerHTML={{ __html: script }} />;
}
