const css = `
#campus-loading{position:fixed;inset:0;z-index:10000;display:grid;place-items:center;overflow:hidden;background:#101216;color:white;text-align:center;font:16px/1.45 "DM Sans",system-ui,sans-serif;transition:opacity .2s}
#campus-loading::before,#campus-loading::after{content:"";position:absolute;border-radius:50%;pointer-events:none}
#campus-loading::before{width:330px;height:330px;top:-92px;right:-92px;background:#3730c9}
#campus-loading::after{width:102px;height:102px;top:22%;left:12%;background:#c7f36f}
#campus-loading[data-ready]{opacity:0;pointer-events:none}
#campus-loading .loading-content{position:relative;z-index:1;padding:24px}
#campus-loading .loading-mark{display:grid;place-items:center;margin:0 auto 18px;width:64px;height:64px;border-radius:18px;background:#c7f36f;color:#101216;font-size:37px;font-weight:800;animation:loading-pulse 1.6s ease-in-out infinite alternate}
#campus-loading strong{font-size:27px}
#campus-loading p{margin:4px 0;color:#c9cad1}
#campus-loading button{margin-top:12px;border:0;padding:12px 20px;border-radius:12px;font:inherit}
#campus-loading .loading-line{position:absolute;height:3px;inset-inline:0;bottom:env(safe-area-inset-bottom,0px);background:linear-gradient(90deg,#30313a 32%,#c7f36f 32% 68%,#30313a 68%)}
@keyframes loading-pulse{from{transform:scale(1)}to{transform:scale(1.06)}}
@media(prefers-reduced-motion:reduce){#campus-loading,#campus-loading .loading-mark{animation:none;transition:none}}
`;
const head = `<style>${css}</style>
<link rel="manifest" href="/campus.webmanifest">
<link rel="icon" href="/campus-mark.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/campus-192.png">`;
const body = `<section id="campus-loading" aria-label="Loading CampusEvent">
<div class="loading-content"><div class="loading-mark" aria-hidden="true">C</div>
<strong>CampusEvent</strong><p>Acharya Institute of Technology</p>
<p id="campus-loading-status" role="status">Loading your account…</p>
<button hidden id="campus-loading-retry" type="button">Try again</button></div>
<div class="loading-line" role="progressbar" aria-label="Loading account"></div></section>
<script>(()=>{const splash=document.getElementById("campus-loading");
const status=document.getElementById("campus-loading-status"), retry=document.getElementById("campus-loading-retry");
let slow=false,timer;function update(){const offline=!navigator.onLine;
status.textContent=offline?"You're offline. Check your connection.":slow?"Taking longer than usual.":"Loading your account…";
retry.hidden=!offline&&!slow;}
function start(){slow=false;clearTimeout(timer);timer=setTimeout(()=>{slow=true;update();},8000);update();}
retry.addEventListener("click",()=>{start();
if(!retry.dispatchEvent(new Event("campus:retry",{cancelable:true})))return;location.reload();});
window.addEventListener("online",update);window.addEventListener("offline",update);
splash.addEventListener("campus:ready",()=>{clearTimeout(timer);window.removeEventListener("online",update);
window.removeEventListener("offline",update);splash.inert=true;splash.dataset.ready="";setTimeout(()=>splash.remove(),200);},{once:true});
start();})();</script>`;
export function withAppShell(html: string, showSplash: boolean) {
  return html.replace(/<meta name="theme-color"[^>]*>/,'<meta name="theme-color" content="#101216">')
    .replace("</head>",head+"</head>").replace("<body>",showSplash ? "<body>"+body : "<body>");
}
