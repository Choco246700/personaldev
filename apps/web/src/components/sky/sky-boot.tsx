import { WARP_SOURCE, skyAt } from "@lifepilot/core/sky";

/**
 * Inline script that paints the right sky before React hydrates.
 * The table is the canonical day, computed on the server (96 entries, every
 * 15 minutes). The script maps the visitor's local time onto it using today's
 * sunrise and sunset, which SkyProvider keeps in localStorage, with the same
 * warp function the sky engine uses; the sun's place comes from the real times.
 */
export function SkyBoot() {
  const table = Array.from({ length: 96 }, (_, i) => {
    const s = skyAt(i / 4);
    return [s.zenith, s.mid, s.horizon, s.glow, +s.stars.toFixed(2), s.dark ? 1 : 0];
  });
  const script = `(function(){try{var T=${JSON.stringify(table)};var W=${WARP_SOURCE};var m=localStorage.getItem("lp-sky")||"live";var d=new Date();var sr=6,ss=18.25;try{var u=JSON.parse(localStorage.getItem("lp-sun"));if(u&&u.length===2){sr=+u[0];ss=+u[1];}}catch(_){}var h=d.getHours()+d.getMinutes()/60,c,x;if(m==="day"||m==="night"){c=m==="day"?11:22;sr=6;ss=18.25;h=c;}else{c=W(h,sr,ss);}var span=((ss-sr)%24+24)%24||24,since=((h-sr)%24+24)%24;x=since<=span?since/span:(since-span)/(24-span);var e=T[Math.floor(c*4)%96];var r=document.documentElement,s=r.style;s.setProperty("--sky-zenith",e[0]);s.setProperty("--sky-mid",e[1]);s.setProperty("--sky-horizon",e[2]);s.setProperty("--sky-glow",e[3]);s.setProperty("--sky-stars",e[4]);s.setProperty("--body-x",(8+x*84)+"%");s.setProperty("--body-y",(70-Math.sin(Math.PI*x)*58)+"%");r.dataset.sky=e[5]?"night":"day";}catch(_){}})();`;
  return <script dangerouslySetInnerHTML={{ __html: script }} />;
}
