/* SONIC PRO: video call and voice call feature */
(function () {
  'use strict';
  var MB = 1024 * 1024;
  var LIM = { video: { inBytes: 5 * MB, outBytes: 3.5 * MB, seconds: 15 }, voice: { inBytes: 5 * MB, outBytes: 2 * MB, seconds: 15 } };
  var DIRECT_MAX = 52 * MB;
  var CUT_FROM = 5 * MB;
  var RATE = { video: 0.068, videoMuted: 0.061, voice: 0.0082 };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function mb(n) { return (n / MB).toFixed(n < MB ? 2 : 1) + ' MB'; }
  function tm(s) { s = Math.max(0, s || 0); var m = Math.floor(s / 60), r = s - m * 60; return m + ':' + (r < 10 ? '0' : '') + r.toFixed(1); }
  function css() {
    if (document.getElementById('ehk-css')) return;
    var st = document.createElement('style'); st.id = 'ehk-css';
    st.textContent = [
      '.ehk{display:flex;flex-direction:column;gap:12px;font-size:14px;line-height:1.45}',
      '.ehk svg{width:1em;height:1em;flex:none;display:block}',
      '.ehk-card{border:1px solid rgba(127,127,127,.22);border-radius:18px;padding:14px;background:rgba(127,127,127,.07)}',
      '.ehk-card.on{border-color:rgba(34,197,94,.5)}',
      '.ehk-h{display:flex;align-items:center;gap:12px}',
      '.ehk-ic{width:44px;height:44px;border-radius:14px;display:grid;place-items:center;font-size:22px;flex:none;background:linear-gradient(145deg,#34d399,#059669);color:#fff;box-shadow:0 6px 16px rgba(5,150,105,.35)}',
      '.ehk-ic.v{background:linear-gradient(145deg,#60a5fa,#7c3aed);box-shadow:0 6px 16px rgba(124,58,237,.35)}',
      '.ehk-t{flex:1;min-width:0}.ehk-t b{display:block;font-size:15.5px}.ehk-t small{opacity:.7;font-size:12px}',
      '.ehk-sw{position:relative;width:50px;height:29px;border-radius:99px;background:rgba(127,127,127,.35);border:none;cursor:pointer;flex:none;transition:background .2s}',
      '.ehk-sw:after{content:"";position:absolute;top:3px;left:3px;width:23px;height:23px;border-radius:50%;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.35);transition:left .2s}',
      '.ehk-sw.on{background:#22c55e}.ehk-sw.on:after{left:24px}.ehk-sw:disabled{opacity:.45;cursor:not-allowed}',
      '.ehk-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}',
      '.ehk-btn{flex:1 1 0;min-width:84px;min-height:46px;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:10px 12px;border-radius:14px;border:1px solid rgba(127,127,127,.28);background:rgba(127,127,127,.12);color:inherit;font-weight:700;font-size:14px;cursor:pointer;transition:transform .12s,filter .12s}',
      '.ehk-btn svg{font-size:18px}.ehk-btn:active{transform:scale(.96);filter:brightness(1.08)}',
      '.ehk-btn.p{background:linear-gradient(145deg,#22c55e,#047857);border-color:transparent;color:#fff;box-shadow:0 6px 16px rgba(4,120,87,.35)}',
      '.ehk-btn.b{background:linear-gradient(145deg,#3b82f6,#6d28d9);border-color:transparent;color:#fff;box-shadow:0 6px 16px rgba(109,40,217,.35)}',
      '.ehk-btn.r{background:linear-gradient(145deg,#ef4444,#b91c1c);border-color:transparent;color:#fff;box-shadow:0 6px 16px rgba(185,28,28,.35)}',
      '.ehk-btn.g{background:linear-gradient(145deg,#fde68a,#f5b417);border-color:transparent;color:#3a2600}',
      '.ehk-btn.i{flex:0 0 46px;min-width:46px;padding:0;color:#ef4444;border-color:rgba(239,68,68,.35);background:rgba(239,68,68,.1)}',
      '.ehk-btn:disabled{opacity:.5;cursor:not-allowed}',
      '.ehk-note{font-size:12px;opacity:.75;margin-top:8px}',
      '.ehk-pl{display:grid;grid-template-columns:1fr 1fr;gap:10px}',
      '.ehk-p{position:relative;overflow:hidden;text-align:left;border-radius:16px;padding:11px 13px;border:1.5px solid rgba(34,197,94,.5);background:rgba(34,197,94,.1);color:inherit;font:inherit}',
      '.ehk-p.g{border-color:rgba(245,180,23,.6);background:rgba(245,180,23,.1)}button.ehk-p{cursor:pointer}',
      '.ehk-p small{display:flex;align-items:center;gap:5px;font-size:12px;font-weight:700;opacity:.85}.ehk-p b{display:block;font-size:21px;line-height:1.25;color:#16a34a}.ehk-p.g b{color:#d99a00}',
      '.ehk-p span{font-size:12px;opacity:.8}',
      '.ehk-pop{display:flex;align-items:center;gap:10px;margin-top:12px;padding:10px 12px;border-radius:14px;border:1px solid rgba(245,180,23,.6);background:rgba(245,180,23,.12);font-size:13px;animation:ehkPop .28s ease-out}.ehk-pop div{flex:1;min-width:0}.ehk-pop b{display:block;font-size:14px}.ehk-pop .ehk-btn{flex:none;min-width:0;min-height:40px;padding:8px 14px}',
      '@keyframes ehkPop{0%{transform:scale(.92);opacity:0}60%{transform:scale(1.03)}100%{transform:none;opacity:1}}',
      '.ehk-warn{padding:10px 12px;border-radius:12px;background:rgba(245,158,11,.12);border:1px solid rgba(245,158,11,.4);font-size:13px}',
      '.ehk-err{padding:10px 12px;border-radius:12px;background:rgba(239,68,68,.1);border:1px solid rgba(239,68,68,.35);font-size:13px}',
      '.ehk-ed{margin-top:14px;border-top:1px dashed rgba(127,127,127,.3);padding-top:14px}',
      '.ehk-media{width:100%;max-height:300px;border-radius:14px;background:#000;display:block}',
      '.ehk-audio{width:100%;display:block}',
      '.ehk-find{display:block;width:100%;margin:14px 0 0;accent-color:#22c55e}',
      '.ehk-track{position:relative;height:56px;margin:14px 10px 6px;border-radius:12px;background:repeating-linear-gradient(90deg,rgba(127,127,127,.26) 0 2px,transparent 2px 9px),rgba(127,127,127,.14);touch-action:none;user-select:none;-webkit-user-select:none}',
      '.ehk-gold{position:absolute;top:0;bottom:0;display:none;align-items:center;justify-content:center;overflow:hidden;white-space:nowrap;border:2px dashed #f5b417;border-left:none;border-radius:0 12px 12px 0;background:rgba(245,180,23,.25);font-size:12px;font-weight:800;cursor:pointer}',
      '.ehk-sel{position:absolute;top:0;bottom:0;border:2px solid #22c55e;border-radius:12px;background:rgba(34,197,94,.3);cursor:grab}',
      '.ehk-sel i{position:absolute;top:-2px;bottom:-2px;right:-2px;display:none;border:2px solid #f5b417;border-left:none;border-radius:0 12px 12px 0;background:rgba(245,180,23,.4);pointer-events:none}',
      '.ehk-hd{position:absolute;top:-4px;bottom:-4px;width:20px;border-radius:8px;background:#22c55e;cursor:ew-resize;display:grid;place-items:center;z-index:1;box-shadow:0 2px 6px rgba(0,0,0,.3)}',
      '.ehk-hd:before{content:"";position:absolute;top:-4px;bottom:-4px;left:-10px;right:0}.ehk-hd.r:before{left:0;right:-10px}',
      '.ehk-hd:after{content:"";width:3px;height:18px;background:#fff;border-radius:2px;opacity:.95}',
      '.ehk-hd.l{left:-11px}.ehk-hd.r{right:-11px}.ehk-hd.gd{background:#f5b417}',
      '.ehk-play{position:absolute;top:0;bottom:0;width:2px;background:#fff;box-shadow:0 0 4px rgba(0,0,0,.6);pointer-events:none;display:none}',
      '.ehk-times{display:flex;justify-content:space-between;align-items:center;font-size:12px;margin:8px 2px 0}.ehk-times b{font-size:14px}',
      '.ehk-meter{margin-top:12px}.ehk-bar{height:9px;border-radius:99px;background:rgba(127,127,127,.2);overflow:hidden;margin:6px 0 4px}',
      '.ehk-bar i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,#22c55e,#16a34a);transition:width .2s}',
      '.ehk-bar i.over{background:linear-gradient(90deg,#f97316,#ef4444)}',
      '.ehk-chk{display:flex;align-items:center;gap:8px;margin-top:10px;font-size:13px;cursor:pointer}',
      '.ehk-chk input{width:20px;height:20px;accent-color:#22c55e}',
      '.ehk-ed.busy>*:not([data-pg]){display:none!important}',
      '.ehk-coin{display:inline-block;width:1.15em;height:1.15em;margin-right:5px;vertical-align:-.2em;background:url(/img/coin.webp?v=1) center/contain no-repeat}',
      '.ehk-pre{margin-top:12px;border-radius:14px;overflow:hidden;background:rgba(127,127,127,.12);position:relative}.ehk-pre video{display:block;width:100%;max-height:340px;background:#000}.ehk-pre audio{display:block;width:100%;margin:8px 0}',
      '.ehk-pre .ehk-ld{display:flex;align-items:center;justify-content:center;gap:10px;padding:26px 10px;font-size:13px;opacity:.8}.ehk-pre .ehk-row{padding:8px}',
      '.ehk-pn{padding:14px;border-radius:16px;border:1px solid rgba(34,197,94,.45);background:rgba(34,197,94,.09)}.ehk-pn.bad{border-color:rgba(239,68,68,.5);background:rgba(239,68,68,.09)}',
      '.ehk-pn>div:first-child{display:flex;align-items:center;gap:10px;font-size:14.5px;font-weight:700}.ehk-pn b{flex:1;min-width:0}.ehk-pn em{font-style:normal;font-weight:800;color:#16a34a}',
      '.ehk-sp{width:22px;height:22px;color:#22c55e;flex:none;border:0;border-radius:0;background:currentColor;-webkit-mask:conic-gradient(from -6deg,rgba(0,0,0,0.14) 0deg 12deg,transparent 12deg 30deg,rgba(0,0,0,0.22) 30deg 42deg,transparent 42deg 60deg,rgba(0,0,0,0.30) 60deg 72deg,transparent 72deg 90deg,rgba(0,0,0,0.37) 90deg 102deg,transparent 102deg 120deg,rgba(0,0,0,0.45) 120deg 132deg,transparent 132deg 150deg,rgba(0,0,0,0.53) 150deg 162deg,transparent 162deg 180deg,rgba(0,0,0,0.61) 180deg 192deg,transparent 192deg 210deg,rgba(0,0,0,0.69) 210deg 222deg,transparent 222deg 240deg,rgba(0,0,0,0.77) 240deg 252deg,transparent 252deg 270deg,rgba(0,0,0,0.84) 270deg 282deg,transparent 282deg 300deg,rgba(0,0,0,0.92) 300deg 312deg,transparent 312deg 330deg,rgba(0,0,0,1.00) 330deg 342deg,transparent 342deg 360deg),radial-gradient(circle closest-side,transparent 42%,#000 44%,#000 96%,transparent 100%);-webkit-mask-composite:source-in;mask:conic-gradient(from -6deg,rgba(0,0,0,0.14) 0deg 12deg,transparent 12deg 30deg,rgba(0,0,0,0.22) 30deg 42deg,transparent 42deg 60deg,rgba(0,0,0,0.30) 60deg 72deg,transparent 72deg 90deg,rgba(0,0,0,0.37) 90deg 102deg,transparent 102deg 120deg,rgba(0,0,0,0.45) 120deg 132deg,transparent 132deg 150deg,rgba(0,0,0,0.53) 150deg 162deg,transparent 162deg 180deg,rgba(0,0,0,0.61) 180deg 192deg,transparent 192deg 210deg,rgba(0,0,0,0.69) 210deg 222deg,transparent 222deg 240deg,rgba(0,0,0,0.77) 240deg 252deg,transparent 252deg 270deg,rgba(0,0,0,0.84) 270deg 282deg,transparent 282deg 300deg,rgba(0,0,0,0.92) 300deg 312deg,transparent 312deg 330deg,rgba(0,0,0,1.00) 330deg 342deg,transparent 342deg 360deg),radial-gradient(circle closest-side,transparent 42%,#000 44%,#000 96%,transparent 100%);mask-composite:intersect;animation:ehkSpin 1s steps(12) infinite}@keyframes ehkSpin{to{transform:rotate(360deg)}}',
      '.ehk-tick{width:28px;height:28px;border-radius:50%;background:#22c55e;color:#fff;display:grid;place-items:center;font-size:17px;flex:none;animation:ehkPop .35s ease-out}.ehk-pn.bad .ehk-tick{background:#ef4444}',
      '.ehk-line{height:8px;border-radius:99px;background:rgba(127,127,127,.25);overflow:hidden;margin-top:12px}.ehk-line i{display:block;height:100%;width:0;border-radius:99px;background:linear-gradient(90deg,#16a34a,#4ade80);transition:width .3s}',
      '.ehk-pn small{display:block;margin-top:8px;font-size:12px;opacity:.8;overflow-wrap:anywhere}',
      '.ehk-prog{margin-top:12px;font-size:13px}.ehk-rec{display:inline-block;width:10px;height:10px;border-radius:50%;background:#ef4444;margin-right:6px;animation:ehkBlink 1s infinite}',
      '@keyframes ehkBlink{50%{opacity:.25}}',
      '.ehk-new{position:relative;display:inline-block;overflow:hidden;vertical-align:middle;margin-left:8px;padding:3px 10px;border-radius:99px;font-size:11px;font-weight:800;line-height:1.4;color:#fff;background:linear-gradient(180deg,#ff5a5a,#dc1414);animation:ehkGlow 1.4s ease-in-out infinite}',
      '.ehk-new:after{content:"";position:absolute;top:-30%;bottom:-30%;left:-60%;width:40%;transform:skewX(-20deg);background:linear-gradient(90deg,transparent,rgba(255,255,255,.85),transparent);animation:ehkShine 2s ease-in-out infinite}',
      '.ehk-seen .ehk-new,.ehk-seen .ehk-new:after{animation:none}',
      '@keyframes ehkGlow{0%,100%{box-shadow:0 0 0 0 rgba(239,68,68,.65)}50%{box-shadow:0 0 0 6px rgba(239,68,68,0),0 0 14px rgba(239,68,68,.8)}}',
      '@keyframes ehkShine{0%{left:-60%}55%,100%{left:130%}}',
      '.ehk-u{display:flex;align-items:center;justify-content:flex-end;gap:6px;flex-wrap:wrap;margin-bottom:10px}',
      '.ehk-pill{display:inline-flex;align-items:center;gap:5px;min-height:28px;padding:3px 10px;border-radius:99px;border:1px solid rgba(34,197,94,.5);background:rgba(34,197,94,.12);color:inherit;font:inherit;font-size:12px;font-weight:700;white-space:nowrap;cursor:pointer}',
      '.ehk-pill.z{border-color:rgba(127,127,127,.35);background:rgba(127,127,127,.1);opacity:.75}.ehk-pill.g{border-color:rgba(245,180,23,.6);background:rgba(245,180,23,.12)}.ehk-pill.c{border-color:rgba(96,165,250,.6);background:rgba(96,165,250,.13)}',
      '.ehk-pill svg{width:15px;height:15px;transform:rotate(-90deg)}.ehk-pill small{font-weight:600;opacity:.75;font-size:11px}',
      '.ehk-say{margin:0 0 10px;padding:9px 12px;border-radius:12px;font-size:13px;background:rgba(127,127,127,.14)}',
      '.ehk-up{display:grid}.ehk-up>*{grid-area:1/1;min-width:0}',
      '.ehk-glass{z-index:2;margin:6px -6px -6px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;text-align:center;padding:16px 12px;border-radius:14px;border:1px solid rgba(255,255,255,.28);background:linear-gradient(145deg,rgba(74,84,116,.72),rgba(34,40,60,.8));color:#fff;text-shadow:0 1px 2px rgba(0,0,0,.4)}',
      '.ehk-up>[inert]{filter:blur(5px);opacity:.7}.ehk-up>[inert] .ehk-btn{color:transparent!important;box-shadow:none!important}.ehk-up>[inert] .ehk-note{visibility:hidden}',
      '.ehk-glass b{font-size:15px}.ehk-glass span{font-size:13px;opacity:.92}.ehk-glass .ehk-row{margin-top:2px;width:100%}.ehk-glass .ehk-btn{text-shadow:none;flex:1 1 auto}',
      /* the website (theme: 'site'): its own colours, corners, font and buttons, so it looks like the rest of the site, not the app */
      '.ehk-site{font-size:.84rem;font-family:inherit;color:var(--t0)}',
      '.ehk-site .ehk-card{border-radius:11px;border-color:var(--bd);background:var(--bgg);padding:.8rem}.ehk-site .ehk-card.on{border-color:rgba(var(--p-rgb),.45)}',
      '.ehk-site .ehk-ic{width:38px;height:38px;border-radius:9px;font-size:18px;background:rgba(34,197,94,.14);color:#22c55e;box-shadow:none}.ehk-site .ehk-ic.v{background:rgba(var(--p-rgb),.14);color:var(--p);box-shadow:none}',
      '.ehk-site .ehk-t b{font-size:.9rem;font-weight:600}.ehk-site .ehk-t small{color:var(--t2);opacity:1;font-size:.74rem}',
      '.ehk-site .ehk-btn{border-radius:7px;min-height:40px;font-size:.82rem;font-weight:600;background:var(--bgg);border:1px solid var(--bd);color:var(--t0);box-shadow:none}.ehk-site .ehk-btn:hover{border-color:var(--p);color:var(--p)}',
      '.ehk-site .ehk-btn.p,.ehk-site .ehk-btn.b{background:var(--p);border-color:transparent;color:#fff;box-shadow:0 6px 20px rgba(var(--p-rgb),.3)}.ehk-site .ehk-btn.p:hover,.ehk-site .ehk-btn.b:hover{background:var(--pd);color:#fff}',
      '.ehk-site .ehk-btn.r{background:rgba(239,68,68,.1);border-color:rgba(239,68,68,.4);color:#ef4444}.ehk-site .ehk-btn.g{background:linear-gradient(135deg,#ffe27a,#f5b417);border-color:transparent;color:#3b2a00}',
      '.ehk-site .ehk-btn.i{flex:0 0 40px;min-width:40px}',
      '.ehk-site .ehk-sw{width:46px;height:24px;border-radius:7px;background:#555}.ehk-site .ehk-sw:after{top:3px;left:3px;width:18px;height:18px}.ehk-site .ehk-sw.on{background:var(--p)}.ehk-site .ehk-sw.on:after{left:25px}',
      '.ehk-site .ehk-p{border-radius:11px;border-width:1px;border-color:var(--bd);background:var(--bgg)}.ehk-site .ehk-p b{font-size:1.1rem;color:var(--p)}.ehk-site .ehk-p.g{border-color:rgba(245,180,23,.45);background:rgba(245,180,23,.07)}.ehk-site .ehk-p.g b{color:#f5b417}',
      '.ehk-site .ehk-pill{border-radius:7px;font-size:.72rem;font-weight:600;border-color:rgba(var(--p-rgb),.4);background:rgba(var(--p-rgb),.08)}.ehk-site .ehk-pill.g{border-color:rgba(245,180,23,.5);background:rgba(245,180,23,.08)}.ehk-site .ehk-pill.z{border-color:var(--bd);background:transparent}',
      '.ehk-site .ehk-pill svg circle[data-ring]{stroke:var(--p)}.ehk-site .ehk-say{border-radius:9px;background:var(--bgg);border:1px solid var(--bd);color:var(--t1)}',
      '.ehk-site .ehk-glass{border-radius:11px;border-color:var(--bd);background:linear-gradient(145deg,rgba(var(--p-rgb),.22),rgba(10,10,14,.86))}',
      '.ehk-site .ehk-note{color:var(--t2);opacity:1;font-size:.74rem}.ehk-site .ehk-warn,.ehk-site .ehk-err,.ehk-site .ehk-pn,.ehk-site .ehk-pop{border-radius:9px}.ehk-site .ehk-media{border-radius:9px}',
      '.ehk-site .ehk-pn{border-color:rgba(var(--p-rgb),.4);background:rgba(var(--p-rgb),.07)}.ehk-site .ehk-pn em{color:var(--p)}.ehk-site .ehk-sp{color:var(--p)}.ehk-site .ehk-line i,.ehk-site .ehk-bar i{background:var(--p)}',
      '.ehk-site .ehk-sel{border-color:var(--p);background:rgba(var(--p-rgb),.25)}.ehk-site .ehk-hd{background:var(--p)}.ehk-site .ehk-find,.ehk-site .ehk-chk input{accent-color:var(--p)}',
      '[data-theme=light] .ehk-site .ehk-glass{background:linear-gradient(145deg,rgba(var(--p-rgb),.3),rgba(30,30,40,.82))}',
      '@media (prefers-reduced-motion:reduce){.ehk-new,.ehk-new:after,.ehk-pop,.ehk-rec{animation:none}}'
    ].join('');
    document.head.appendChild(st);
  }

  function seen() {
    document.documentElement.classList.add('ehk-seen');
    try { localStorage.setItem('eh_calls_seen', '1'); } catch (_) {}
  }
  var IC = {
    video: '<rect x="2" y="6" width="14" height="12" rx="3"/><path d="m16 11 6-4v10l-6-4z"/>',
    call: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.8 2z"/>',
    up: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>', mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10v1a7 7 0 0 1-14 0v-1M12 18v4"/>',
    del: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>', play: '<path d="M7 4v16l13-8z"/>', stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
    fit: '<path d="M4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4M8 12h8"/>', ok: '<path d="m5 13 4 4L19 7"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>'
  };
  function ic(n) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + IC[n] + '</svg>'; }

  function mount(el, opt) {
    css(); seen();
    var o = opt || {}, toast = o.toast || function () {}, at = 0, state = null, editing = null, busy = false;
    var base = function () { return 'server=' + encodeURIComponent(o.server) + '&token=' + encodeURIComponent(o.token) + '&number=' + encodeURIComponent(o.number || ''); };
    el.innerHTML = '<div class="ehk' + (o.theme === 'site' ? ' ehk-site' : '') + '"><div class="ehk-note">Loading…</div></div>';
    var root = el.firstChild;

    function load() {
      fetch('/api/managebot/calls?' + base()).then(function (r) { return r.json(); }).then(function (d) {
        if (!d.success) { root.innerHTML = '<div class="ehk-err">' + esc(d.error || 'Failed') + '</div>'; return; }

        if (d.limits) ['video', 'voice'].forEach(function (k) { var l = d.limits[k]; if (l && l.inBytes && l.outBytes) LIM[k] = { inBytes: l.inBytes, outBytes: l.outBytes, seconds: l.seconds || 15 }; });
        state = d; at = Date.now(); paint();
      }).catch(function () { root.innerHTML = '<div class="ehk-err">Network error — try again</div>'; });
    }

    function paint() {
      var d = state || {};
      if (d.locked) {
        root.innerHTML = '<div class="ehk-warn">Calls will show here once your bot\'s server is updated. Check back soon.</div>';
        return;
      }
      if (d.outdated || d.unavailable) { root.innerHTML = '<div class="ehk-warn">Calls will show here once your bot\'s server is updated. Check back soon.</div>'; return; }
      var S = d.seconds, h = '<div style="margin:0 2px">Your bot picks up calls and plays your clip.</div>';
      if (d.uses && o.coins && o.coins() != null) h = '<div class="ehk-u" style="margin:0;flex-wrap:nowrap"><span style="flex:1;margin-left:2px">Your bot picks up calls and plays your clip.</span><span class="ehk-pill g" style="cursor:default"><i class="ehk-coin"></i>' + esc(o.coins()) + ' coin' + (o.coins() === 1 ? '' : 's') + '</span></div>';
      if (S) {
        var pr = d.premium !== false;
        h += '<div class="ehk-pl"><div class="ehk-p"><small>Free</small><b>' + S.free + ' seconds</b><span>' + (pr ? 'Video and voice' : 'You have this') + '</span></div>' +
          '<' + (pr ? 'div' : 'button type="button" data-up') + ' class="ehk-p g"><small>👑 Premium</small><b>' + S.premium + ' seconds</b><span>' + (pr ? 'You have this' : 'Tap to upgrade') + '</span></' + (pr ? 'div' : 'button') + '></div>';
      }
      if (d.anticall) h += '<div class="ehk-warn">📵 <b>Anti-call</b> is on. Turn it off in Owner Settings first.</div>';
      h += card('video') + card('voice') + '<div class="ehk-note" style="margin:0 2px">3 calls at a time. When it is busy, other calls just ring normally. Group calls are never answered.</div>';
      root.innerHTML = h;
      var up = root.querySelector('[data-up]'); if (up) up.onclick = upgrade;
      wire('video'); wire('voice');
    }
    function upgrade() { if (o.upgrade) o.upgrade(); }

    // today's uses, for video and for voice apart: the free ones, the Premium ones and the bought ones
    function resetIn(u) { return Math.max(0, u.resetIn - (Date.now() - at)); }
    function hm(ms) { var m = Math.max(1, Math.round(ms / 60000)); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + m % 60 + ' min' : ''); }
    function n(c, w) { return c + ' ' + w + ' use' + (c === 1 ? '' : 's'); }
    function ring(u) { return '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" stroke-opacity=".25" stroke-width="3"/><circle data-ring cx="10" cy="10" r="8" fill="none" stroke="#60a5fa" stroke-width="3" stroke-linecap="round" stroke-dasharray="' + (Math.min(1, resetIn(u) / 864e5) * 50.3).toFixed(1) + ' 50.3"/></svg>'; }
    function usesRow(kind) {
      var u = state.uses && state.uses[kind]; if (!u) return '';
      return '<div class="ehk-u"><button type="button" class="ehk-pill' + (u.free ? '' : ' z') + '" data-say="free">' + n(u.free, 'free') + '</button>' +
        (u.premium ? '<button type="button" class="ehk-pill g' + (u.prem ? '' : ' z') + '" data-say="prem">👑 +' + n(u.prem, 'Premium') + '</button>' : '') +
        (u.topped ? '<button type="button" class="ehk-pill c' + (u.extra ? '' : ' z') + '" data-say="paid">' + (u.extra ? ring(u) : '') + '+' + n(u.extra, 'paid') + (u.extra ? '<small data-left>' + hm(resetIn(u)) + '</small>' : '') + '</button>' : '') +
        (o.buy && u.left > 0 ? '<button type="button" class="ehk-pill c" data-buy>+ Top up</button>' : '') + '</div><div data-said></div>';
    }
    function sayUses(kind, what) {
      var u = state.uses[kind], k = kind === 'video' ? 'video' : 'voice', back = 'It resets at 1:00 AM (Nigeria time), in ' + hm(resetIn(u)) + '.';
      if (what === 'free') return u.free ? 'You have ' + n(u.free, 'free') + ' for ' + k + ' calls today. ' + back : 'You have used your ' + u.freeLimit + ' free uses for ' + k + ' calls today. ' + back;
      if (what === 'prem') return 'Premium gives you ' + u.premLimit + ' more ' + k + ' calls every day. You have ' + u.prem + ' left today. ' + back;
      return (u.extra ? 'You have ' + n(u.extra, 'paid') + ' for ' + k + ' calls. They finish in ' + hm(resetIn(u)) + ', at 1:00 AM (Nigeria time).' : 'You have used all the ' + k + ' call uses you bought today.') + ' You can only top up once a day.';
    }
    function glass(kind) {
      var u = state.uses && state.uses[kind]; if (!u || u.left > 0) return '';
      var k = kind === 'video' ? 'video' : 'voice', up = u.premium ? '' : '<button type="button" class="ehk-btn g" data-gup>👑 Upgrade to Premium</button>';
      return '<div class="ehk-glass"><b>You have used all your ' + k + ' call uses for today</b><span>' +
        (u.topped ? 'You have bought already and cannot buy again with coins till tomorrow. Check back after 1:00 AM (Nigeria time)' + (up ? ', or upgrade to Premium.' : '.')
          : 'New ' + k + ' calls just ring normally. Buy 5 more for 2 coins. They finish at 1:00 AM (Nigeria time), and you can only top up once a day.') + '</span>' +
        (up || !u.topped ? '<div class="ehk-row">' + (!u.topped && o.buy ? '<button type="button" class="ehk-btn p" data-buy>Buy 5 · 2 coins</button>' : '') + up + '</div>' : '') + '</div>';
    }
    function buy(kind) {
      if (busy || !o.buy) return;
      if (state.uses[kind].topped) { toast('You can only top up once a day. Try again after 1:00 AM (Nigeria time)', 'er'); return; }
      o.buy(kind, function (u) {   // bought: only the numbers change, an open editor stays
        if (!root.isConnected) return;
        if (u) { var now = Date.now(), ot = kind === 'video' ? 'voice' : 'video'; if (state.uses[ot]) state.uses[ot].resetIn = u.resetIn; state.uses[kind] = u; at = now; }
        if (editing || busy) paintUses(kind); else paint();
      }, { key: state.usesKey || '' });
    }
    function paintUses(kind) {
      var box = root.querySelector('[data-k="' + kind + '"]'), old = box && box.querySelector('[data-uses]'); if (!old) return;
      old.innerHTML = usesRow(kind); var g = box.querySelector('[data-glass]'); g.innerHTML = glass(kind); g.style.display = g.innerHTML ? 'grid' : 'none'; box.querySelector('[data-in]').inert = !!g.innerHTML; wireUses(kind);
    }
    function wireUses(kind) {
      var box = root.querySelector('[data-k="' + kind + '"]'); if (!box) return;
      [].forEach.call(box.querySelectorAll('[data-say]'), function (b) {
        b.onclick = function () { var s = box.querySelector('[data-said]'), w = b.getAttribute('data-say'); if (s.getAttribute('data-w') === w) { s.innerHTML = ''; s.removeAttribute('data-w'); return; } s.setAttribute('data-w', w); s.innerHTML = '<div class="ehk-say" role="status">' + esc(sayUses(kind, w)) + '</div>'; };
      });
      [].forEach.call(box.querySelectorAll('[data-buy]'), function (b) { b.onclick = function () { buy(kind); }; });
      var g = box.querySelector('[data-gup]'); if (g) g.onclick = upgrade;
    }
    // the circle and the time go down while the page is open; when the day is over the new numbers are loaded. Also loaded again when the
    // person comes back to the page.
    // the uses are read again every 20 s while the page is open (a call that just ended shows at once, no log in again)
    var pollT = setInterval(function () {
      if (!root.isConnected) { clearInterval(pollT); return; }
      if (document.hidden || !state || !state.usesKey || !o.number) return;
      fetch('/api/call-uses?number=' + encodeURIComponent(String(o.number).replace(/\D/g, '')) + '&key=' + encodeURIComponent(state.usesKey)).then(function (r) { return r.json(); }).then(function (d) {
        if (!d.success || !d.uses || !root.isConnected) return;
        var was = state.uses || {}, moved = ['video', 'voice'].filter(function (k) {
          var a = was[k], b = d.uses[k];
          return b && !(a && a.left === b.left && a.free === b.free && a.prem === b.prem && a.extra === b.extra && a.topped === b.topped && a.premium === b.premium);
        });
        state.uses = d.uses; at = Date.now();
        if (moved.length) { if (editing || busy) moved.forEach(paintUses); else paint(); }
      }).catch(function () {});
    }, 20000);
    var tickT = setInterval(function () {
      if (!root.isConnected) { clearInterval(tickT); document.removeEventListener('visibilitychange', back); return; }
      if (!state || !state.uses || document.hidden) return;
      var u = state.uses.video;
      if (u && resetIn(u) <= 0) { if (!editing && !busy && Date.now() - at > 60000) load(); return; }
      ['video', 'voice'].forEach(function (k) {
        var box = root.querySelector('[data-k="' + k + '"]'), l = box && box.querySelector('[data-left]'); if (!l) return;
        l.textContent = hm(resetIn(state.uses[k])); box.querySelector('[data-ring]').setAttribute('stroke-dasharray', (Math.min(1, resetIn(state.uses[k]) / 864e5) * 50.3).toFixed(1) + ' 50.3');
      });
    }, 30000);
    function back() { if (!document.hidden && root.isConnected && state && !editing && !busy) load(); }
    document.addEventListener('visibilitychange', back);

    function isFree() { return !!(state && state.premium === false && state.seconds && state.seconds.premium > state.seconds.free); }
    function popPremium() {
      var b = editing && editing.box && editing.box.querySelector('[data-pop]'); if (!b || !isFree()) return;
      b.innerHTML = '<div class="ehk-pop"><div><b>👑 ' + state.seconds.premium + ' seconds</b>With Premium. Free is ' + state.seconds.free + '.</div><button type="button" class="ehk-btn g">Upgrade</button></div>';
      b.querySelector('button').onclick = upgrade;
    }

    function card(kind) {
      var c = state[kind], v = kind === 'video';
      var sub = c ? (c.on ? 'On' : 'Off') + ' · ' + (c.seconds ? c.seconds + ' s · ' : '') + mb(c.size || 0) + (v && c.sound === false ? ' · no sound' : '') : 'No clip yet';
      return '<div class="ehk-card' + (c && c.on ? ' on' : '') + '" data-k="' + kind + '"><div data-uses>' + usesRow(kind) + '</div><div class="ehk-h"><div class="ehk-ic' + (v ? ' v' : '') + '">' + ic(v ? 'video' : 'call') + '</div><div class="ehk-t"><b>' + (v ? 'Video calls' : 'Voice calls') + '</b><small>' + esc(sub) + '</small></div>' +
        '<button type="button" class="ehk-sw' + (c && c.on ? ' on' : '') + '" data-sw ' + (!c || state.anticall && !c.on ? 'disabled' : '') + ' aria-label="On or off"></button></div>' +
        '<div class="ehk-up"><div data-in' + (glass(kind) ? ' inert' : '') + '><div class="ehk-row"><button type="button" class="ehk-btn ' + (v ? 'b' : 'p') + '" data-pick>' + ic('up') + (c ? 'Change' : 'Upload') + '</button>' +
        (v ? '' : '<button type="button" class="ehk-btn r" data-rec>' + ic('mic') + 'Record</button>') +
        (c ? '<button type="button" class="ehk-btn i" data-del aria-label="Remove">' + ic('del') + '</button>' : '') + '</div>' +
        '<input type="file" data-file accept="' + (v ? 'video/*' : 'audio/*') + '" hidden>' +
        '<div class="ehk-note">' + LIM[kind].seconds + ' seconds · up to ' + Math.round(LIM[kind].inBytes / MB) + ' MB</div>' +
        (c ? '<div class="ehk-pre" data-pre><div class="ehk-ld"><span class="ehk-sp"></span>Loading your clip…</div></div>' : '') +
        '<div data-ed></div></div><div data-glass style="display:' + (glass(kind) ? 'grid' : 'none') + '">' + glass(kind) + '</div></div></div>';
    }

    // the saved clip, shown in its card (it does not play until tapped). Edit opens it in the editor to cut it again.
    var pre = {};   // kind -> { at, url, blob } (fetched once per saved clip)
    function preview(kind) {
      var c = state && state[kind], box = root.querySelector('[data-k="' + kind + '"] [data-pre]'); if (!c || !box) return;
      var v = kind === 'video', key = String(c.at || '') + ':' + (c.size || 0);
      var show = function (p) {
        var b = root.querySelector('[data-k="' + kind + '"] [data-pre]'); if (!b) return;
        b.innerHTML = (v ? '<video playsinline controls preload="metadata" src="' + p.url + '#t=0.1"></video>' : '<audio controls preload="metadata" src="' + p.url + '"></audio>') +
          '<div class="ehk-row"><button type="button" class="ehk-btn" data-edit>' + ic('fit') + 'Edit this clip</button></div>';
        b.querySelector('[data-edit]').onclick = function () {
          if (busy) return; if (state.anticall) { toast('Turn Anti-call off first (Owner Settings)', 'er'); return; }
          openEditor(kind, new File([p.blob], v ? 'clip.mp4' : 'clip.m4a', { type: v ? 'video/mp4' : 'audio/mp4' }), null);
          var ed = root.querySelector('[data-k="' + kind + '"] [data-ed]'); if (ed && ed.scrollIntoView) ed.scrollIntoView({ block: 'start', behavior: 'smooth' });
        };
      };
      if (pre[kind] && pre[kind].key === key) { if (pre[kind].url) show(pre[kind]); return; }
      if (pre[kind] && pre[kind].url) try { URL.revokeObjectURL(pre[kind].url); } catch (_) {}
      var mine = pre[kind] = { key: key };
      fetch('/api/managebot/calls/media?' + base() + '&kind=' + kind).then(function (r) {
        if (!r.ok) return r.json().catch(function () { return {}; }).then(function (d) { var e = new Error('x'); e.old = !!d.outdated; throw e; });
        return r.blob();
      }).then(function (blob) {
        if (pre[kind] !== mine) return;
        mine.blob = blob; mine.url = URL.createObjectURL(blob); show(mine);
      }).catch(function (err) {
        if (pre[kind] === mine) delete pre[kind];
        var b = root.querySelector('[data-k="' + kind + '"] [data-pre]');
        if (b) b.innerHTML = '<div class="ehk-ld">' + (err && err.old ? 'Your clip will show here (to play and edit) once your bot\'s server is updated. It still works for calls.' : 'Could not load your clip right now. It still works for calls.') + '</div>';
      });
    }

    function wire(kind) {
      var box = root.querySelector('[data-k="' + kind + '"]'); if (!box) return;
      preview(kind);
      wireUses(kind);
      var c = state[kind], file = box.querySelector('[data-file]');
      box.querySelector('[data-pick]').onclick = function () { if (busy) return; if (state.anticall) { toast('Turn Anti-call off first (Owner Settings)', 'er'); return; } file.value = ''; file.click(); };
      file.onchange = function () { var f = file.files && file.files[0]; if (f) openEditor(kind, f, null); };
      var rec = box.querySelector('[data-rec]'); if (rec) rec.onclick = function () { if (busy) return; if (state.anticall) { toast('Turn Anti-call off first (Owner Settings)', 'er'); return; } record(kind); };
      var del = box.querySelector('[data-del]'); if (del) del.onclick = function () {
        if (busy || !confirm('Remove your saved ' + (kind === 'video' ? 'video' : 'voice') + ' clip? Calls will ring normally.')) return;
        setOn(kind, false, true);
      };
      var sw = box.querySelector('[data-sw]'); if (sw && c) sw.onclick = function () { if (busy) return; setOn(kind, !c.on, false); };
    }

    function setOn(kind, on, remove) {
      busy = true;
      fetch('/api/managebot/calls/set', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ server: o.server, token: o.token, number: o.number, kind: kind, on: on, remove: remove }) })
        .then(function (r) { return r.json(); }).then(function (d) {
          busy = false;
          if (!d.success) { toast(d.error || 'Failed', 'er'); return; }
          state = d; at = Date.now(); paint();
          toast(remove ? 'Clip removed' : on ? (kind === 'video' ? 'Video calls are answered now ✓' : 'Voice calls are answered now ✓') : 'Off — calls ring normally', 'ok');
        }).catch(function () { busy = false; toast('Network error — try again', 'er'); });
    }

    function openEditor(kind, f, known) {
      var lim = LIM[kind], v = kind === 'video';
      if (f.size > lim.inBytes) { toast('That ' + (v ? 'video' : 'audio') + ' is ' + mb(f.size) + '. The most is ' + Math.round(lim.inBytes / MB) + ' MB' + (isFree() && state.premiumInMB ? ' (Premium: ' + state.premiumInMB + ' MB)' : ''), 'er'); return; }
      if (v && !/^video\//.test(f.type || 'video/')) { toast('Choose a video file', 'er'); return; }
      closeEditor();
      var box = root.querySelector('[data-k="' + kind + '"] [data-ed]');
      var url = URL.createObjectURL(f);
      editing = { kind: kind, file: f, url: url, start: 0, end: 0, dur: known || 0, mute: false, box: box };
      box.innerHTML = '<div class="ehk-ed">' +
        (v ? '<video class="ehk-media" playsinline muted preload="auto" src="' + url + '#t=0.1"></video>' : '<audio class="ehk-audio" controls preload="metadata" src="' + url + '"></audio>') +
        '<input type="range" class="ehk-find" data-find min="0" step="0.1" value="0" aria-label="Find the part" hidden>' +
        '<div class="ehk-track" data-tr><div class="ehk-gold" data-gold></div><div class="ehk-sel" data-sel><i data-gs></i><div class="ehk-hd l" data-h="l"></div><div class="ehk-hd r" data-h="r"></div></div><div class="ehk-play" data-ph></div></div>' +
        '<div class="ehk-times"><span data-ts></span><b data-tl></b><span data-te></span></div><div data-pop></div>' +
        '<div class="ehk-note" data-info></div>' +
        (v ? '<label class="ehk-chk"><input type="checkbox" data-mute> Mute the video\'s sound</label>' : '') +
        '<div class="ehk-meter"><div style="display:flex;justify-content:space-between;font-size:12.5px"><span>Kept clip</span><b data-ms></b></div><div class="ehk-bar"><i data-mb></i></div><div class="ehk-note" style="margin:0" data-ml></div></div>' +
        '<div class="ehk-row"><button type="button" class="ehk-btn" data-pv>' + ic('play') + 'Preview</button><button type="button" class="ehk-btn" data-fit>' + ic('fit') + 'Auto-fit</button></div>' +
        '<div class="ehk-row"><button type="button" class="ehk-btn" data-cancel>Cancel</button><button type="button" class="ehk-btn p" data-save>' + ic('ok') + 'Save</button></div>' +
        '<div class="ehk-prog" data-pg></div></div>';
      var media = box.querySelector(v ? 'video' : 'audio'), tr = box.querySelector('[data-tr]'), sel = box.querySelector('[data-sel]'), ph = box.querySelector('[data-ph]');
      editing.media = media;
      var gold = box.querySelector('[data-gold]'), gs = box.querySelector('[data-gs]'), hr = box.querySelector('.ehk-hd.r'), find = box.querySelector('[data-find]');
      var SEC = state.seconds || { free: lim.seconds, premium: lim.seconds };

      var VIEW = 20, off = 0, vlen = 1;
      function follow() { off = Math.max(0, Math.min(editing.start - 2, editing.dur - vlen)); }
      var ready = function () {
        var d = isFinite(media.duration) && media.duration > 0 ? media.duration : (known || 0);
        if (!d) { box.querySelector('[data-info]').textContent = 'Could not read the length of this file — the first ' + lim.seconds + ' s will be used.'; d = lim.seconds; }
        editing.dur = d; editing.start = 0; editing.end = Math.min(d, lim.seconds);
        var info = tm(d) + ' · ' + mb(f.size) + (d > lim.seconds ? ' · drag to pick your part' : '');
        vlen = Math.min(VIEW, d); find.hidden = d <= VIEW;
        box.querySelector('[data-info]').textContent = info;
        draw();
      };
      if (known) ready(); else { media.addEventListener('loadedmetadata', ready, { once: true }); media.addEventListener('error', function () { box.querySelector('[data-info]').textContent = 'This browser cannot play that file. It can still be sent: the first ' + lim.seconds + ' s will be used.'; editing.dur = lim.seconds; editing.end = lim.seconds; vlen = lim.seconds; draw(); }, { once: true }); }

      function draw() {
        var len = editing.end - editing.start, pc = function (t) { return (t - off) / vlen * 100; };
        sel.style.left = pc(editing.start) + '%'; sel.style.width = Math.max(len / vlen * 100, 2) + '%';
        find.max = Math.max(0, editing.dur - len); find.value = editing.start;

        var g0 = editing.start + SEC.free, g1 = Math.min(editing.start + SEC.premium, editing.dur, off + vlen), over = Math.max(0, len - SEC.free), show = isFree() && g1 - g0 > 0.2;
        gold.style.display = show ? 'flex' : 'none';
        if (show) { gold.style.left = pc(g0) + '%'; gold.style.width = (g1 - g0) / vlen * 100 + '%'; gold.textContent = (g1 - g0) / vlen > 0.2 ? '👑 Premium' : '👑'; }
        gs.style.display = over > 0.05 ? 'block' : 'none'; gs.style.width = 'calc(' + (over / len * 100) + '% + 2px)'; hr.classList.toggle('gd', over > 0.05);
        box.querySelector('[data-ts]').textContent = tm(editing.start);
        box.querySelector('[data-te]').textContent = tm(editing.end);
        box.querySelector('[data-tl]').textContent = (editing.end - editing.start).toFixed(1) + ' s';
        var est = estimate(), pct = Math.min(100, est / lim.outBytes * 100), bar = box.querySelector('[data-mb]');
        bar.style.width = pct + '%'; bar.classList.toggle('over', est > lim.outBytes);
        box.querySelector('[data-ms]').textContent = '≈ ' + mb(est) + ' of ' + mb(lim.outBytes);
        box.querySelector('[data-ml]').textContent = est > lim.outBytes ? 'Over the limit by ' + mb(est - lim.outBytes) + ' — tap Auto-fit' : mb(lim.outBytes - est) + ' left';
      }
      function estimate() {
        var s = Math.max(0, editing.end - editing.start), r = kind === 'voice' ? RATE.voice : editing.mute ? RATE.videoMuted : RATE.video;
        return s * r * MB;
      }
      editing.draw = draw;

      var drag = null;
      function x2t(clientX) { var r = tr.getBoundingClientRect(); return off + Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * vlen; }
      tr.addEventListener('pointerdown', function (e) {
        if (!editing.dur) return;
        if (e.target === gold) { popPremium(); e.preventDefault(); return; }
        var h = e.target.getAttribute && e.target.getAttribute('data-h'), t = x2t(e.clientX);
        if (h) drag = { m: h }; else if (e.target === sel) drag = { m: 'move', off: t - editing.start };
        else { var len = editing.end - editing.start; editing.start = Math.max(0, Math.min(t - len / 2, editing.dur - len)); editing.end = editing.start + len; draw(); drag = { m: 'move', off: t - editing.start }; }
        try { tr.setPointerCapture(e.pointerId); } catch (_) {}
        e.preventDefault();
      });
      tr.addEventListener('pointermove', function (e) {
        if (!drag) return;
        var t = x2t(e.clientX), d = editing.dur, maxL = lim.seconds, minL = Math.min(1, d);

        if (isFree() && (drag.m === 'l' && editing.end - t > maxL || drag.m === 'r' && t - editing.start > maxL)) {
          if (drag.m === 'l') editing.start = editing.end - maxL; else editing.end = Math.min(d, editing.start + maxL);
          if (!drag.told && (drag.m === 'l' ? editing.end - t : t - editing.start) > maxL + 0.3) { drag.told = true; popPremium(); }
        } else if (drag.m === 'l') { editing.start = Math.max(0, Math.min(t, editing.end - minL)); if (editing.end - editing.start > maxL) editing.end = editing.start + maxL; }
        else if (drag.m === 'r') { editing.end = Math.min(d, Math.max(t, editing.start + minL)); if (editing.end - editing.start > maxL) editing.start = editing.end - maxL; }
        else { var len = editing.end - editing.start; editing.start = Math.max(0, Math.min(t - drag.off, d - len)); editing.end = editing.start + len; }
        draw();
      });
      find.oninput = function () {
        var len = editing.end - editing.start; editing.start = Math.max(0, Math.min(Number(find.value) || 0, editing.dur - len)); editing.end = editing.start + len;
        follow(); draw(); if (media.paused) try { media.currentTime = editing.start; } catch (_) {}
      };
      var up = function () { if (drag) { if (drag.m === 'move' && editing) { follow(); draw(); } drag = null; if (media && media.paused) try { media.currentTime = editing.start; } catch (_) {} } };
      tr.addEventListener('pointerup', up); tr.addEventListener('pointercancel', up);

      var stopAt = null;
      media.addEventListener('timeupdate', function () {
        if (editing && editing.dur) { var x = (media.currentTime - off) / vlen; ph.style.display = x >= 0 && x <= 1 ? 'block' : 'none'; ph.style.left = x * 100 + '%'; }
        if (stopAt != null && media.currentTime >= stopAt) { media.pause(); stopAt = null; }
      });
      box.querySelector('[data-pv]').onclick = function () { try { media.currentTime = editing.start; stopAt = editing.end; media.muted = !!editing.mute; media.play(); } catch (_) {} };
      var mu = box.querySelector('[data-mute]'); if (mu) mu.onchange = function () { editing.mute = mu.checked; media.muted = mu.checked; draw(); };
      box.querySelector('[data-fit]').onclick = function () {

        var r = kind === 'voice' ? RATE.voice : editing.mute ? RATE.videoMuted : RATE.video;
        var maxBySize = lim.outBytes / MB / r * 0.97, len = Math.min(lim.seconds, maxBySize, editing.dur - editing.start);
        if (len < 1) { editing.start = Math.max(0, editing.dur - Math.min(lim.seconds, maxBySize)); len = Math.min(lim.seconds, maxBySize, editing.dur); }
        editing.end = editing.start + len; draw(); toast('Fitted: ' + len.toFixed(1) + ' s', 'ok');
      };
      box.querySelector('[data-cancel]').onclick = closeEditor;
      box.querySelector('[data-save]').onclick = function () { save(); };
    }

    function closeEditor() {
      if (!editing) return;
      try { editing.media && editing.media.pause(); } catch (_) {}
      try { URL.revokeObjectURL(editing.url); } catch (_) {}
      if (editing.box) editing.box.innerHTML = '';
      editing = null;
    }

    var shown = 0, cap = 0, creep = 0, lineBox = null;
    function lineStart(box) {
      lineBox = box; shown = 0; cap = 1; clearInterval(creep);
      box.innerHTML = '<div class="ehk-pn" role="status"><div><span class="ehk-sp"></span><b data-lt>Getting ready…</b><em data-lp>0%</em></div><div class="ehk-line"><i data-lf></i></div><small>Just wait, keep this page open.</small></div>';

      creep = setInterval(function () { if (shown < cap) { shown += (cap - shown) * 0.05; lineDraw(); } }, 300);
    }
    function lineDraw() { var f = lineBox && lineBox.querySelector('[data-lf]'); if (!f) return; f.style.width = shown + '%'; lineBox.querySelector('[data-lp]').textContent = Math.floor(shown) + '%'; }
    function line(label, at, upTo) { var t = lineBox && lineBox.querySelector('[data-lt]'); if (!t) return; if (t.textContent !== label) t.textContent = label; if (at > shown) shown = at; cap = Math.max(cap, upTo, shown); lineDraw(); }
    function lineEnd(box, ok, title, text) {
      clearInterval(creep);
      box.innerHTML = '<div class="ehk-pn' + (ok ? '' : ' bad') + '" role="status"><div><span class="ehk-tick">' + ic(ok ? 'ok' : 'x') + '</span><b>' + esc(title) + '</b>' + (ok ? '<em>100%</em>' : '') + '</div>' + (ok ? '<div class="ehk-line"><i style="width:100%"></i></div>' : '') + (text ? '<small>' + esc(text) + '</small>' : '') + '</div>';
    }

    function save() {
      if (!editing || busy) return;
      var e = editing, ed = e.box.querySelector('.ehk-ed'), pg = e.box.querySelector('[data-pg]'), v = e.kind === 'video', a = 0;
      busy = true; try { e.media.pause(); } catch (_) {}
      ed.classList.add('busy'); lineStart(pg);
      // the editor folds away while saving: bring the progress into view so it is clear it is still saving
      try { pg.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) {}
      var whole = function () { return { blob: e.file, start: e.start, end: e.end, mute: e.mute }; };
      var job;
      if (!v || e.file.size <= CUT_FROM) job = Promise.resolve(whole());
      else {
        a = 35; var secs = e.end - e.start;
        job = cutInBrowser(e.media, e.start, e.end, e.mute, function (s) { line('Cutting your clip…', Math.min(1, s / secs) * a, a); })
          .then(function (blob) { return { blob: blob, start: 0, end: 0, mute: e.mute }; })
          .catch(function (err) { if (e.file.size <= DIRECT_MAX) return whole(); throw err; });
      }
      job.then(function (p) {
        if (p.blob.size > 52 * MB) throw new Error('The clip came out too big. Choose a shorter part');
        line('Uploading…', a, a + 1);
        return upload(e.kind, p, function (f) { if (f < 1) line('Uploading…', a + f * (70 - a), 70); else line('Your bot is preparing it…', 70, 88); });
      }).then(function (d) { return d.success && d.job ? follow(d.job) : d; }).then(function (d) {
        if (!d.success) { var er = new Error(d.error || 'Could not save it'); er.reason = d.reason; throw er; }
        busy = false; closeEditor(); state = d; at = Date.now(); paint();
        var doneBox = root.querySelector('[data-k="' + e.kind + '"] [data-ed]');
        lineEnd(doneBox, true, 'Uploaded!', 'Your bot now answers ' + (v ? 'video' : 'voice') + ' calls. Call it from another phone to try it.');
        try { doneBox.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) {}
        toast((v ? 'Video' : 'Voice') + ' uploaded ✓', 'ok');
      }).catch(function (err) {
        busy = false; ed.classList.remove('busy');
        try { pg.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) {}
        lineEnd(pg, false, (err && err.message) || 'Could not save it', err && err.reason ? 'Tap Save to try again. Code: ' + err.reason : 'Tap Save to try again.');
      });
    }

    function follow(id) {
      return new Promise(function (resolve, reject) {
        var t0 = Date.now(), miss = 0;
        function ask() {
          fetch('/api/managebot/calls/job?' + base() + '&id=' + encodeURIComponent(id)).then(function (r) { return r.json(); }).then(function (d) {
            if (!d.success) throw new Error(d.error);
            miss = 0;
            if (d.stage === 'done') return resolve(d);
            if (d.stage === 'error') return resolve({ success: false, error: d.error, reason: d.reason });
            if (d.stage === 'store') line('Saving…', 86, 98); else line('Your bot is preparing it…', 70, 86);
            next();
          }).catch(function () { if (++miss > 8) reject(new Error('Lost connection to your bot. Open Calls again to see if it was saved')); else next(); });
        }
        function next() { if (Date.now() - t0 > 4 * 60000) reject(new Error('This took too long. Try again')); else setTimeout(ask, 1500); }
        ask();
      });
    }

    function upload(kind, p, onPart) {
      return new Promise(function (resolve, reject) {
        var q = base() + '&kind=' + kind + '&start=' + (p.start || 0).toFixed(2) + '&end=' + (p.end || 0).toFixed(2) + '&mute=' + (p.mute ? '1' : '0') + '&job=1';
        var x = new XMLHttpRequest();
        x.open('POST', '/api/managebot/calls/clip?' + q);
        x.setRequestHeader('Content-Type', 'application/octet-stream');
        x.upload.onprogress = function (ev) { if (ev.lengthComputable) onPart(ev.loaded / ev.total); };
        x.upload.onload = function () { onPart(1); };
        x.onload = function () { var d = {}; try { d = JSON.parse(x.responseText); } catch (_) { d = { success: false, error: x.status === 413 ? 'That file is too big' : 'The site did not answer (' + x.status + '). Try again' }; } resolve(d); };
        x.onerror = function () { reject(new Error('Network error. Check your connection and try again')); };
        x.timeout = 300000; x.ontimeout = function () { reject(new Error('Your network is too slow for this file. Try a smaller one')); };
        x.send(p.blob);
      });
    }

    function cutInBrowser(srcMedia, start, end, mute, onTick) {
      return new Promise(function (resolve, reject) {
        if (!window.MediaRecorder) return reject(new Error('This browser cannot cut big videos. Choose a smaller video'));
        var v = document.createElement('video');
        v.src = srcMedia.currentSrc || srcMedia.src; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous';
        v.style.cssText = 'position:fixed;left:-9999px;width:2px;height:2px;opacity:0';
        document.body.appendChild(v);
        var cv = document.createElement('canvas'), ctx = cv.getContext('2d'), ac = null, rec = null, chunks = [], raf = 0, done = false, guard = 0;
        var clean = function () { done = true; cancelAnimationFrame(raf); clearTimeout(guard); try { v.pause(); } catch (_) {} try { ac && ac.close(); } catch (_) {} v.remove(); };
        var fail = function (m) { if (done) return; clean(); reject(new Error(m)); };
        v.onerror = function () { fail('This browser cannot read that video. Choose a smaller video.'); };
        v.onloadedmetadata = function () {
          var w = v.videoWidth || 640, h = v.videoHeight || 360, k = 640 / Math.max(w, h);
          if (k < 1) { w = Math.round(w * k / 2) * 2; h = Math.round(h * k / 2) * 2; }
          cv.width = w; cv.height = h;
          var stream = cv.captureStream ? cv.captureStream(25) : null;
          if (!stream) return fail('This browser cannot cut big videos. Choose a smaller video.');
          if (!mute) {
            try {
              var AC = window.AudioContext || window.webkitAudioContext; ac = new AC();
              var srcN = ac.createMediaElementSource(v), dst = ac.createMediaStreamDestination();
              srcN.connect(dst);
              dst.stream.getAudioTracks().forEach(function (t) { stream.addTrack(t); });
            } catch (_) { v.muted = true; }
          } else v.muted = true;
          var types = ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'], type = '';
          for (var i = 0; i < types.length; i++) if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(types[i])) { type = types[i]; break; }
          try { rec = new MediaRecorder(stream, type ? { mimeType: type, videoBitsPerSecond: 1200000, audioBitsPerSecond: 64000 } : { videoBitsPerSecond: 1200000 }); }
          catch (e) { return fail('This browser cannot cut big videos. Choose a smaller video.'); }
          rec.ondataavailable = function (ev) { if (ev.data && ev.data.size) chunks.push(ev.data); };
          rec.onstop = function () { var b = new Blob(chunks, { type: (rec.mimeType || type || 'video/webm').split(';')[0] }); clean(); b.size ? resolve(b) : reject(new Error('Nothing was recorded — try again')); };
          var draw = function () { if (done) return; try { ctx.drawImage(v, 0, 0, cv.width, cv.height); } catch (_) {} if (onTick) onTick(Math.max(0, v.currentTime - start)); if (v.currentTime >= end || v.ended) { if (rec.state !== 'inactive') rec.stop(); return; } raf = requestAnimationFrame(draw); };
          v.onseeked = function () {
            v.onseeked = null;
            if (ac && ac.state === 'suspended') try { ac.resume(); } catch (_) {}
            v.play().then(function () { rec.start(500); draw(); }).catch(function () { fail('Could not play the video to cut it — try again'); });
          };
          guard = setTimeout(function () { if (rec && rec.state !== 'inactive') rec.stop(); else fail('Took too long — try again'); }, (end - start + 20) * 1000);
          try { v.currentTime = start; } catch (_) { fail('Could not open that part of the video'); }
        };
      });
    }

    function record(kind) {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) { toast('This browser cannot record — choose an audio file instead', 'er'); return; }
      closeEditor();
      var box = root.querySelector('[data-k="' + kind + '"] [data-ed]');
      navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
        var types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'], type = '';
        for (var i = 0; i < types.length; i++) if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(types[i])) { type = types[i]; break; }
        var rec = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 64000 } : undefined), chunks = [], t0 = Date.now(), tick = 0, stopT = 0;
        busy = true;
        box.innerHTML = '<div class="ehk-ed"><div style="font-weight:700"><span class="ehk-rec"></span>Recording… <span data-rt>0.0</span> / ' + LIM.voice.seconds + ' s</div><div class="ehk-row"><button type="button" class="ehk-btn p" data-stop>' + ic('stop') + 'Stop</button></div></div>';
        var stop = function () { if (rec.state !== 'inactive') rec.stop(); };
        box.querySelector('[data-stop]').onclick = stop;
        rec.ondataavailable = function (ev) { if (ev.data && ev.data.size) chunks.push(ev.data); };
        rec.onstop = function () {
          clearInterval(tick); clearTimeout(stopT); busy = false;
          stream.getTracks().forEach(function (t) { t.stop(); });
          var secs = Math.min(LIM.voice.seconds, (Date.now() - t0) / 1000);
          var blob = new Blob(chunks, { type: (rec.mimeType || type || 'audio/webm').split(';')[0] });
          if (!blob.size || secs < 0.8) { box.innerHTML = ''; toast('Too short — try again', 'er'); return; }
          var f; try { f = new File([blob], 'voice.' + (/mp4/.test(blob.type) ? 'm4a' : /ogg/.test(blob.type) ? 'ogg' : 'webm'), { type: blob.type }); } catch (_) { f = blob; f.name = 'voice'; }
          openEditor(kind, f, secs);
          if (secs >= LIM.voice.seconds) popPremium();
        };
        rec.start(250);
        tick = setInterval(function () { var s = (Date.now() - t0) / 1000, el2 = box.querySelector('[data-rt]'); if (el2) el2.textContent = s.toFixed(1); }, 100);
        stopT = setTimeout(stop, LIM.voice.seconds * 1000);
      }).catch(function () { toast('Microphone not allowed — allow it in your browser, or choose an audio file', 'er'); });
    }

    load();
    return { reload: load, close: closeEditor };
  }

  css();
  try { if (localStorage.getItem('eh_calls_seen')) document.documentElement.classList.add('ehk-seen'); } catch (_) {}
  window.EHCalls = { mount: mount, seen: seen };
})();
