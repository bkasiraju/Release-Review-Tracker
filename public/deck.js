/* Epic Review deck: a slide template that is written once and filled from data, so a review never needs a regenerated HTML file.
   EpicDeck.open(data) shows it full screen. data = {team, release, asOf, start, end, gusUrl, mode, epics:[{id,gusId,name,health,owner,points,theme,line,priority,project,goal,start,end,workItems:[{id,url,name,subject,status,assignee,days}]}]} */
/** Full screen only from a real click or key press; a refusal (no user gesture) is ignored instead of logged as an error. */
function fsToggle(el){try{const p=document.fullscreenElement?document.exitFullscreen():el.requestFullscreen&&el.requestFullscreen();if(p&&p.catch)p.catch(()=>{});}catch(_){}}
(function(root){
 'use strict';
 let BUILD='';
 const SRC=(typeof document!=='undefined'&&document.currentScript&&document.currentScript.src)||'';
 try{if(typeof fetch==='function'&&typeof document!=='undefined'&&document.currentScript&&document.currentScript.src)fetch(new URL('build.json',document.currentScript.src)).then(r=>r.ok?r.json():null).then(j=>{if(j&&/^[0-9a-f]{7}\+?$/.test(String(j.commit||'')))BUILD=j.commit;}).catch(()=>{});}catch(_){}
 const CSS=`
#dk{--navy:#032d60;--blue:#0176d3;--sky:#e8f4fd;--ink:#181818;--muted:#5c6670;--line:#e1e5ea;--green:#2e844a;--amber:#dd7a01;--red:#ba0517;--grey:#8a939c;position:fixed;inset:0;z-index:100000;background:#1b1f24;color:var(--ink);font-family:"Salesforce Sans",Arial,sans-serif;overflow:hidden}
#dk *{box-sizing:border-box;margin:0;padding:0}
#dk .dk-stage{position:absolute;inset:0;display:flex;align-items:center;justify-content:center}
#dk .slide{position:absolute;width:1280px;height:720px;background:#fff;border-radius:6px;box-shadow:0 20px 60px rgba(0,0,0,.5);overflow:hidden;opacity:0;pointer-events:none;transition:opacity .3s,transform .3s;transform:translateX(40px)}
#dk .slide.active{opacity:1;pointer-events:auto;transform:none}#dk .slide.prev{transform:translateX(-40px)}
#dk .slide-header{height:84px;padding:0 56px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--line)}
#dk .slide-header h2{font-size:30px;font-weight:700;color:var(--navy);letter-spacing:-.3px}
#dk .crumb{font-size:14px;color:var(--muted);text-transform:uppercase;letter-spacing:1.2px}
#dk .slide-body{padding:28px 56px;height:calc(100% - 84px - 44px)}
#dk .utabs .utab-ai{display:none;margin:0 0 4px auto;align-self:flex-end;gap:6px}#dk .slide[data-tab=ai] .utabs .utab-ai{display:flex}#dk .utab-ai .aiu-flag,#dk .utab-ai .aiu-when{font-size:9.5px;padding:1px 7px;margin:0;font-weight:700}
#dk .slide .ft-ai{display:none}#dk .slide[data-tab=ai] .ft-ai{display:flex;margin-top:0}#dk .slide[data-tab=ai] .ft-main{display:none}#dk .slide-footer .aiu-meta{margin-top:0}
#dk .slide-footer{position:absolute;bottom:0;left:0;right:0;height:44px;padding:0 56px;display:flex;align-items:center;justify-content:space-between;font-size:12px;color:var(--grey);border-top:1px solid var(--line)}
#dk .accent-bar{position:absolute;top:0;left:0;width:8px;height:100%;background:var(--blue)}
#dk .title-slide{background:#fff;color:#181818}#dk .title-slide::before{content:"";position:absolute;left:0;top:0;bottom:0;width:8px;background:var(--blue)}
#dk .title-slide .inner{padding:120px 96px;height:100%;display:flex;flex-direction:column}
#dk .kicker{font-size:16px;letter-spacing:3px;text-transform:uppercase;color:#5c6670;font-weight:600}
#dk .title-slide h1{color:#181818;font-size:60px;font-weight:800;margin:18px 0 12px;letter-spacing:-1px;line-height:1.1}
#dk .title-slide .sub{font-size:22px;color:#3e4650}
#dk .title-slide .meta{margin-top:auto;display:flex;gap:48px;font-size:16px;color:#181818}
#dk .title-slide .meta b{display:block;font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:#5c6670;margin-bottom:4px;font-weight:600}
#dk .badge{display:inline-flex;align-items:center;gap:6px;padding:4px 12px;border-radius:999px;font-size:13px;font-weight:700;color:#fff;background:var(--grey)}
#dk .badge::before{content:"";width:8px;height:8px;border-radius:50%;background:rgba(255,255,255,.85)}
#dk .badge.g{background:var(--green)}#dk .badge.a{background:var(--amber)}#dk .badge.r{background:var(--red)}
#dk .pill{display:inline-block;padding:3px 10px;border-radius:4px;font-size:12px;font-weight:700;background:var(--sky);color:var(--blue)}
#dk .pill.warn{background:#fdf1e0;color:#8a4b00}
#dk .kpis{display:grid;grid-template-columns:repeat(5,1fr);gap:16px;margin-bottom:24px}
#dk .kpi{border:1px solid var(--line);border-radius:8px;padding:14px 18px;border-top:4px solid var(--blue)}
#dk .kpi .v{font-size:38px;font-weight:800;color:var(--navy);line-height:1.1}#dk .kpi .v small{font-size:18px;color:var(--muted);font-weight:600}
#dk .kpi .l{font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:1px;margin-top:4px}
#dk .kpi.g{border-top-color:var(--green)}#dk .kpi.a{border-top-color:var(--amber)}#dk .kpi.r{border-top-color:var(--red)}#dk .kpi.n{border-top-color:var(--grey)}
#dk .panels{display:grid;grid-template-columns:1fr 1fr;gap:24px}
#dk .panel{border:1px solid var(--line);border-radius:8px;padding:16px 20px}
#dk .panel h3{font-size:13px;color:var(--muted);text-transform:uppercase;letter-spacing:1px;margin-bottom:12px}
#dk .hbar{display:grid;grid-template-columns:170px 1fr 230px;align-items:center;gap:10px;min-height:34px;font-size:13px}
#dk .hbar .nm{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#dk .hbar .track{height:14px;background:#f3f5f7;border-radius:3px}#dk .hbar .track{display:flex;overflow:hidden}#dk .hbar .fill{height:100%;border-radius:0;background:var(--blue)}#dk .hbar.st-split{height:auto}#dk .hbar .val small{display:flex;flex-wrap:wrap;gap:2px 8px;justify-content:flex-end;font-size:11px}#dk .sdot{display:inline-flex;align-items:center;gap:4px;white-space:nowrap}#dk .sdot i{width:8px;height:8px;border-radius:50%;display:inline-block}#dk .hsplit{display:flex;flex-wrap:wrap;gap:4px 14px;align-items:center;font-size:12px;color:var(--muted);margin:0 0 8px}#dk .hsplit b{color:var(--ink)}
#dk .hbar .val{text-align:right;color:var(--muted);font-variant-numeric:tabular-nums}#dk .hbar .val b{color:var(--ink)}
#dk table.idx{width:100%!important;min-width:0!important;max-width:100%!important;border-collapse:collapse;font-size:13px;table-layout:fixed}
#dk table.idx th{text-align:left;font-size:11px;color:var(--muted);text-transform:uppercase;letter-spacing:1px;padding:0 8px 6px;border-bottom:2px solid var(--line)}
#dk table.idx td{padding:0 8px;height:26px;border-bottom:1px solid #f0f2f4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#dk table.idx td:last-child{overflow:visible}
#dk table.idx th::after,#dk table.ws th::after{content:none!important}#dk table th{cursor:default!important}#dk table.idx td.num,#dk table.idx th.num{text-align:right;font-variant-numeric:tabular-nums}
#dk table.idx tr.og td{background:#eef3f8;color:var(--navy);font-weight:700;font-size:12px;letter-spacing:.3px;height:24px;border-bottom:1px solid var(--line)}
#dk .slide-header{gap:24px}#dk .slide-header h2{min-width:0;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;line-height:1.2}#dk .slide-header h2.long{font-size:22px}#dk .slide-header .crumb{flex:none;white-space:nowrap}
#dk .slide-body.og-b{overflow:auto}#dk .og-x{margin-left:auto;align-self:center;font:inherit;font-size:12px;font-weight:600;color:var(--blue);background:#fff;border:1px solid var(--line);border-radius:6px;padding:4px 10px;cursor:pointer}#dk .og-x:hover{border-color:var(--blue)}
#dk details.ogw{margin:4px 0 0 18px;font-size:12px}#dk details.ogw>summary{cursor:pointer;color:var(--blue);font-weight:600;width:max-content}#dk ul.ogw-l{list-style:none;margin:4px 0 0;padding:0}#dk ul.ogw-l li{display:flex;gap:8px;align-items:baseline;padding:2px 0;border-top:1px solid #f0f2f4;font-size:12px;font-weight:400;color:var(--ink);min-width:0}#dk ul.ogw-l .n{flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#dk ul.ogw-l .s{flex:none;color:var(--muted)}#dk ul.ogw-l .d{flex:none;font-variant-numeric:tabular-nums}#dk ul.ogw-l .a{flex:0 1 80px;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--muted)}
#dk table.ogt tbody.oge>tr:last-child>td{border-bottom:2px solid var(--line)}#dk table.ogt tr.og-gl>td{padding:10px 8px 2px;border-bottom:0;white-space:normal;overflow-wrap:anywhere;line-height:1.4}#dk .og-gl .og-gk{vertical-align:baseline}#dk .og-gk{display:inline-block;margin-right:10px;font-size:10.5px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:var(--muted)}#dk .og-gt{font-weight:600;color:var(--navy)}#dk .og-gt.nog{color:var(--red)}#dk table.ogt tr.og-wr>td{padding:0 8px 8px}#dk details.ogw{margin:0 0 0 18px}#dk table.ogw-t{width:100%;border-collapse:collapse;table-layout:fixed;margin-top:4px;font-size:12.5px}#dk table.ogt table.ogw-t th{text-align:left;font-size:10.5px;color:var(--muted);text-transform:uppercase;letter-spacing:1px;padding:4px 8px;border-bottom:1px solid var(--line)}#dk table.ogt table.ogw-t td{padding:3px 8px;border-bottom:1px solid #f0f2f4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;vertical-align:top}
#dk .og-sum{display:flex;gap:28px;margin:4px 0 14px;color:var(--muted);font-size:13px}#dk .og-sum b{color:var(--navy);font-size:20px;margin-right:4px}
#dk table.ogt{width:100%!important;min-width:0!important;max-width:100%!important;border-collapse:collapse;table-layout:fixed;font-size:13px}#dk table.ogt th{text-align:left;font-size:11px;color:var(--muted);text-transform:uppercase;letter-spacing:1px;padding:0 8px 6px;border-bottom:2px solid var(--line)}
#dk table.ogt td{padding:7px 8px;border-bottom:1px solid #f0f2f4;vertical-align:top;overflow-wrap:anywhere}#dk table.ogt td.g{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}#dk table.ogt tr.click{cursor:pointer}#dk table.ogt tr.click:hover td{background:var(--sky)}#dk table.ogt .nog{color:var(--red);font-weight:700}
#dk table.idx tr.click{cursor:pointer}#dk table.idx tr.click:hover td{background:var(--sky)}
#dk .dot{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:8px;vertical-align:-1px}
#dk .epic-grid{display:grid;grid-template-columns:1.55fr 1fr;gap:32px;height:100%}
#dk .epic-title{font-size:27px;font-weight:800;line-height:1.2;margin-bottom:10px}
#dk .epic-meta{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:12px;font-size:14px;color:var(--muted)}
#dk .project{font-size:13px;color:var(--muted);margin-bottom:10px}#dk .project b{color:var(--ink);font-weight:600}
#dk .goal{font-size:15px;line-height:1.5;color:#333;margin-bottom:12px;padding-left:14px;border-left:3px solid var(--blue);white-space:pre-line;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}
#dk .goal.missing{color:var(--amber);border-left-color:var(--amber);font-style:italic}
#dk .outcome{border:1px solid var(--line);border-left:6px solid var(--blue);border-radius:8px;background:#f6f9fc;padding:10px 16px;margin:6px 0 10px}#dk .outcome .o-l{font-size:11px;font-weight:800;letter-spacing:1.4px;text-transform:uppercase;color:var(--muted)}#dk .outcome .o-t{display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden;font-size:17px;font-weight:700;line-height:1.35;color:var(--ink);margin-top:2px}
#dk .months{display:grid;gap:12px;align-items:stretch}#dk .month{border:1px solid var(--line);border-radius:8px;padding:10px 14px;min-width:0}#dk .month .m-more{font-size:11px;font-weight:700;margin-top:6px}#dk .month .m-l{font-size:11px;font-weight:800;letter-spacing:1.2px;text-transform:uppercase;color:var(--blue);margin-bottom:6px}#dk .month .m-t{line-height:1.4;color:#222;overflow-wrap:anywhere}#dk .month .lbl{color:var(--navy)}
#dk .utabs{display:flex;gap:4px;border-bottom:1px solid var(--line);margin:10px 0 8px}#dk .utab{all:unset;box-sizing:border-box;cursor:pointer;font-size:12px;font-weight:800;letter-spacing:1.2px;text-transform:uppercase;color:var(--muted);padding:6px 12px;border-bottom:3px solid transparent;margin-bottom:-1px}#dk .utab:hover{color:var(--navy)}#dk .utab.on{color:var(--navy);border-bottom-color:var(--blue)}#dk .utab:focus-visible{outline:2px solid var(--blue);outline-offset:2px}
#dk .rp-meta{display:flex;flex-wrap:wrap;gap:6px 18px;margin:8px 0}#dk .rp-m small{display:block;font-size:10px;letter-spacing:.8px;text-transform:uppercase;color:var(--muted)}#dk .rp-m b{font-size:13px}#dk .rp-goal{font-size:13px;line-height:1.35;max-height:5.4em;overflow:hidden}#dk .rp-ai{overflow:visible}#dk .rp-ai [data-aiu-re]{display:none}#dk .utab-ai .aiu-rf{font:inherit;font-size:11px;line-height:1;padding:3px 9px;border-radius:999px;border:1px solid #9db8d6;background:#fff;color:#0b5cab;cursor:pointer}#dk .utab-ai .aiu-rf:hover:not(:disabled){background:#e8f1fb}#dk .utab-ai .aiu-rf:disabled{opacity:.6;cursor:default}#dk .upanel[hidden]{display:none}#dk .wspanel{overflow:auto;max-height:46vh}#dk .utab small{font-weight:700;opacity:.7}#dk .aiu{overflow:auto;font-size:13.5px}#dk .aiu-head{font-size:1.05em;font-weight:600;line-height:1.35;margin:0 0 6px}#dk .aiu-facts{font-weight:600;margin:0 0 8px}#dk .aiu-grid{display:grid;gap:12px;align-items:stretch}.aiu-stack{display:flex;flex-direction:column;gap:12px}.aiu-grid[data-l=side]{grid-template-columns:repeat(2,minmax(0,1fr))}.aiu-grid[data-l=stack]{grid-template-columns:minmax(0,1fr)}#dk .aiu-c{border:1px solid var(--line);border-radius:8px;padding:8px 12px;min-width:0}#dk .aiu-c h4{font-size:11px;font-weight:800;letter-spacing:1.2px;text-transform:uppercase;color:var(--blue);margin-bottom:6px}#dk .aiu-c ul{padding-left:16px;font-size:1em;line-height:1.4;color:#222}#dk .aiu-c li.aiu-none{color:var(--muted);list-style:none;margin-left:-16px}#dk .aiu-c li{margin-bottom:4px;overflow-wrap:anywhere}#dk .aiu-c.row{display:flex;align-items:baseline;gap:14px}.aiu-c.row h4{flex:none;margin:0;white-space:nowrap}.aiu-c.row ul{flex:1;min-width:0;list-style:none;padding-left:0}.aiu-c.row li{margin-bottom:2px}
.aiu-ref{font-size:11px;color:var(--muted);white-space:nowrap}#dk .aiu-ref a{color:var(--blue)}#dk .aiu-sc{font-size:.78em;font-weight:700;color:#0b5cab;background:#e8f1fb;border-radius:999px;padding:0 6px;margin-left:4px;white-space:nowrap;cursor:help}#dk .aiu-grid .aiu-c{min-width:0}#dk .aiu-flags{margin:0 0 8px;display:flex;justify-content:space-between;align-items:center;gap:10px}#dk .aiu-when{font-size:11px;font-weight:700;color:#0b5cab;background:#e8f1fb;border:1px solid #9cc3ea;border-radius:999px;padding:3px 9px;margin-left:auto}#dk .aiu-flag{display:inline-block;font-size:11px;font-weight:700;letter-spacing:.4px;padding:3px 9px;border-radius:999px;border:1px solid}#dk .aiu-flag.ai{color:#0b5cab;background:#e8f1fb;border-color:#9cc3ea}#dk .aiu-flag.mix{color:#6b4a00;background:#fff4d6;border-color:#e6c670}#dk .aiu-flag.tool,#dk .aiu-flag.wait{color:#444;background:#eef0f2;border-color:#c5cad0}#dk .aiu-tag{font-size:10px;font-weight:700;color:#555;background:#eef0f2;border-radius:4px;padding:0 4px;margin-left:4px}#dk .aiu-meta{display:flex;gap:10px;align-items:center;font-size:11px;color:var(--muted);margin-top:8px}#dk .aiu-meta button{all:unset;cursor:pointer;color:var(--blue);font-weight:700}#dk .aiu-meta button:focus-visible{outline:2px solid var(--blue);outline-offset:2px}#dk .aiu-msg{font-size:13px;color:var(--muted);padding:10px 0}#dk .aiu-msg button{all:unset;cursor:pointer;color:var(--blue);font-weight:700;margin-left:8px}
#dk .section-label{font-size:12px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:1.2px;margin:10px 0 6px}
#dk table.ws{width:100%!important;min-width:0!important;border-collapse:collapse;font-size:13px;table-layout:fixed}#dk table.ws td.wsn{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#dk table.ws.wrap td.wsn{white-space:normal;line-height:1.3;overflow:hidden;max-height:2.6em}#dk table.ws.wrap td.wsn span{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
#dk table.ws th{text-align:left;font-size:11px;color:var(--muted);text-transform:uppercase;letter-spacing:.8px;padding:0 6px 4px;border-bottom:1px solid var(--line);font-weight:600}
#dk table.ws td{padding:5px 6px;border-bottom:1px solid #f0f2f4;vertical-align:middle}
#dk table.ws td.wi{white-space:nowrap;font-weight:600;width:96px}#dk table.ws th:nth-child(1){width:96px}#dk table.ws th:nth-child(3){width:56px}#dk table.ws th:nth-child(4){width:100px}#dk table.ws th:nth-child(5){width:84px}
#dk table.ws.nost th:nth-child(1){width:auto}#dk table.ws.nost th:nth-child(2){width:56px}#dk table.ws.nost th:nth-child(3){width:100px}#dk table.ws.nost th:nth-child(3){width:110px}#dk table.ws td.who,#dk table.ws td.eff,#dk table.ws td.st{font-size:12px}
#dk table.ws td.who{white-space:nowrap;width:48px;max-width:48px;overflow:visible}#dk .ava{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:50%;color:#fff;font-size:10px;font-weight:700;letter-spacing:.3px}#dk .ava.none{background:#e5e8eb;color:var(--muted)}
#dk table.ws td.eff{width:100px;white-space:nowrap}#dk table.ws td.st{width:84px;text-align:left;color:var(--muted);white-space:normal;overflow:hidden;overflow-wrap:anywhere;line-height:1.25;font-size:11.5px}
#dk .effbar{display:inline-block;height:8px;border-radius:2px;margin-right:6px}
#dk .more{font-size:12px;color:var(--muted);padding:6px}
#dk .card{border:1px solid var(--line);border-radius:8px;padding:14px 20px;margin-bottom:12px}
#dk .bignum{display:flex;align-items:baseline;gap:10px}#dk .bignum .v{font-size:38px;font-weight:800;color:var(--navy);line-height:1}#dk .bignum .u{font-size:14px;color:var(--muted)}
#dk .stack{height:12px;border-radius:6px;overflow:hidden;display:flex;background:#eef1f4;margin:10px 0 6px}
#dk .legend{display:flex;flex-wrap:wrap;gap:14px;font-size:12px;color:var(--muted)}#dk .legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;vertical-align:-1px}
#dk ul.flags{list-style:none;font-size:13px}#dk ul.flags li{padding:4px 0 4px 24px;position:relative;line-height:1.35}
#dk ul.flags li::before{position:absolute;left:2px;font-weight:700}
#dk ul.flags li.bad::before{content:"!";color:#fff;background:var(--amber);width:15px;height:15px;border-radius:50%;font-size:11px;text-align:center;line-height:15px;top:5px}
#dk ul.flags li.bad{font-weight:600;color:#6b3f00}#dk ul.flags li.bad.crit{color:#9b1c1c}#dk ul.flags li.ok-sum{font-size:11.5px;color:var(--muted);padding-top:6px;margin-top:2px;border-top:1px solid var(--line)}#dk ul.flags li.ok-sum::before{top:6px}
#dk .epic-top{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:18px;align-items:start}#dk .epic-side{display:flex;gap:10px;align-items:stretch;flex-wrap:nowrap;justify-content:flex-end}#dk .epic-top .gus-link{margin-left:6px;font-size:13px}#dk .epic-top .epic-title{font-size:clamp(20px,2.1vw,28px)}#dk .epic-side .card{margin:0;min-width:170px;padding:8px 12px;display:flex;flex-direction:column;justify-content:center}#dk .epic-side .bignum .v{font-size:34px}#dk .epic-side ul.flags{font-size:12.5px}#dk .epic-side ul.flags li{padding:3px 0 3px 22px}#dk .epic-side ul.flags li.bad::before{top:4px}
#dk .epic-side{gap:8px}#dk .epic-side .card{min-width:150px;padding:6px 10px}#dk .epic-side .section-label{font-size:10px;margin-bottom:2px}#dk .epic-side .bignum .v{font-size:26px}#dk .epic-side .bignum .u{font-size:11px}#dk .epic-side .legend{font-size:10.5px;gap:8px}#dk .epic-side .stack{height:6px;margin:4px 0}#dk .epic-side ul.flags{font-size:11.5px}#dk .epic-side ul.flags li{padding:2px 0 2px 20px}#dk .epic-side ul.flags li.bad::before{width:13px;height:13px;line-height:13px;font-size:10px;top:3px}#dk .epic-top{gap:28px}#dk .epic-top>div:first-child{padding:2px 8px 0 4px}#dk .epic-top .epic-meta{gap:10px;margin:8px 0;flex-wrap:wrap}#dk .epic-top .project{display:inline-block;margin:6px 0 2px;padding:6px 12px;background:#eaf6ee;border:1px solid #b7dcc4;border-radius:8px;color:#1f5a38}#dk .epic-top .project b{color:#14452a}
#dk ul.flags li.crit::before{background:var(--red)}#dk ul.flags li.good::before{content:"✓";color:var(--green)}
#dk a{color:var(--blue);text-decoration:none}#dk .gus-link{font-size:13px;font-weight:600}
#dk .hyg{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px}
#dk .hyg .h{border:1px solid var(--line);border-left:5px solid var(--amber);border-radius:8px;padding:14px 18px}#dk .hyg .h.good{border-left-color:var(--green)}
#dk .hyg .n{font-size:32px;font-weight:800;color:var(--navy)}#dk .hyg .n small{font-size:16px;color:var(--muted);font-weight:600}
#dk .hyg .t{font-size:15px;font-weight:700;margin:2px 0 6px}#dk .hyg .d{font-size:12px;color:var(--muted);line-height:1.45}
#dk .hyg .d div{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#dk .hyg .d div::before{content:"• "}
#dk .dk-bar .cnt{background:#e6a817;color:#1b1f24;border-radius:999px;padding:0 6px;font-weight:700}
#dk .dk-flt{position:fixed;bottom:64px;left:50%;transform:translateX(-50%);width:min(300px,92vw);background:#fff;color:#1b1f24;border-radius:12px;padding:12px 14px;box-shadow:0 8px 30px rgba(0,0,0,.35);z-index:4;display:flex;flex-direction:column;gap:8px;font:13px system-ui,sans-serif}#dk .dk-flt[hidden]{display:none}#dk .dk-flt label{display:flex;flex-direction:column;gap:3px;font-weight:600}#dk .dk-flt select{font:inherit;padding:5px;border:1px solid #c9d1d9;border-radius:6px}#dk .dk-flt small{color:#5a6570}
#dk .dk-bar{position:fixed;bottom:16px;left:50%;transform:translateX(-50%);display:flex;gap:6px;align-items:center;background:rgba(17,24,39,.94);border:1px solid rgba(255,255,255,.28);box-shadow:0 4px 18px rgba(0,0,0,.45);padding:6px 10px;border-radius:999px;color:#fff;font-size:13px;z-index:2;opacity:1;transition:opacity .2s}
#dk .dk-share{position:fixed;inset:0;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;z-index:5;font:14px system-ui,sans-serif}#dk .dk-sh-box{background:#fff;color:#1b1f24;border-radius:12px;padding:18px 20px;width:min(560px,92vw);display:flex;flex-direction:column;gap:10px}#dk .dk-sh-box [hidden]{display:none}#dk .dk-sh-box h3{margin:0}#dk .dk-sh-box label{display:flex;flex-direction:column;gap:4px;font-weight:600}#dk .dk-sh-box select,#dk .dk-sh-box input,#dk .dk-sh-box textarea{font:13px system-ui,sans-serif;padding:6px 8px;border:1px solid #bbb;border-radius:6px}#dk .dk-sh-note{margin:0;font-size:12px;color:#555}#dk .dk-sh-err{margin:0;color:#b3261e;font-size:13px}#dk .dk-sh-act{display:flex;justify-content:flex-end;gap:8px}#dk .dk-sh-act button{background:#eee;color:#1b1f24;border:none;padding:7px 14px;border-radius:8px;cursor:pointer}#dk .dk-sh-act button.on{background:#0b5cab;color:#fff}#dk .dk-sh-act button:disabled{opacity:.5;cursor:default}
#dk .dk-bar .dk-rf{font-size:12px;opacity:1;max-width:220px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#dk .dk-bar:hover,#dk .dk-bar:focus-within{opacity:1}
#dk .dk-bar #dk-count{white-space:nowrap}#dk .dk-bar button{white-space:nowrap;background:none;border:none;color:#fff;font-size:14px;cursor:pointer;padding:4px 10px;border-radius:999px}
#dk .dk-bar button:hover,#dk .dk-bar button.on{background:rgba(255,255,255,.2)}
#dk .dk-prog{position:fixed;top:0;left:0;height:3px;background:var(--blue);z-index:2;transition:width .3s}
#dk .note-t{font-size:14px;line-height:1.45;white-space:pre-line;color:#333}#dk .note-e{width:100%;min-height:90px;font:inherit;font-size:13px;border:1px solid #8a9db3;border-radius:6px;padding:8px;resize:vertical}
#dk .asks{display:grid;grid-template-columns:1fr 1fr;gap:16px}#dk .ask{border:1px solid var(--line);border-left:5px solid var(--blue);border-radius:8px;padding:12px 16px}#dk .ask.decision{border-left-color:var(--amber)}
#dk .ask .t{font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:var(--muted)}#dk .ask .q{font-size:16px;font-weight:700;margin:3px 0}#dk .ask .d{font-size:13px;color:#444;line-height:1.4}#dk .ask .who{font-size:12px;color:var(--muted);margin-top:6px}
#dk .ask input,#dk .ask textarea,#dk .ask select{width:100%;font:inherit;font-size:13px;border:1px solid #8a9db3;border-radius:6px;padding:5px 8px;margin:3px 0}
#dk .ask button{font-size:12px;border:1px solid var(--line);background:#fff;border-radius:6px;padding:3px 8px;cursor:pointer}
#dk .asks-add{margin-top:14px}#dk .asks-add button{font-size:13px;border:1px dashed var(--blue);background:var(--sky);color:var(--blue);border-radius:6px;padding:6px 12px;cursor:pointer}
@media print{#dk{position:static;background:#fff;overflow:visible}#dk .dk-stage{position:static;display:block}#dk .slide{position:relative;opacity:1;transform:none!important;scale:1!important;box-shadow:none;border-radius:0;break-after:page}#dk .dk-bar,#dk .dk-prog,#dk .dk-flt{display:none}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
@page{size:1280px 720px;margin:0}`;
 const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 const fmt=d=>d?new Date(String(d).slice(0,10)+'T00:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}):'—';
 const sum=(a,f)=>a.reduce((n,x)=>n+(f(x)||0),0);
 const THEMES=['#0176d3','#2e844a','#dd7a01','#8a4fff','#ba0517','#0b827c','#c23934','#5b7fa6','#a86403','#3a49da'];
 /** Health tone: g (on track/completed), a (watch/at risk), r (blocked/off track), '' (not started / unknown). */
 const tone=h=>{h=String(h||'').toLowerCase();return /on track|complete|closed|done/.test(h)?'g':/watch|risk|hold/.test(h)?'a':/block|off track|late|red/.test(h)?'r':'';};
 const TONE_COLOR={g:'var(--green)',a:'var(--amber)',r:'var(--red)','':'var(--grey)'};
 const badge=h=>`<span class="badge ${tone(h)}">${esc(h||'Not Started')}</span>`;
 /** Owner as a round initials avatar (full name on hover and for screen readers), so the table keeps its width for the workstream. */
 const avatar=n=>{const name=String(n||'').trim();if(!name)return '<span class="ava none" aria-label="Unassigned">—</span>';const ini=name.split(/\s+/).filter(Boolean).slice(0,2).map(x=>x[0]).join('').toUpperCase();let h=0;for(const c of name)h=(h*31+c.charCodeAt(0))>>>0;const pal=['#0176d3','#5b4bc4','#0b7a53','#b45f06','#a8267d','#0d8da0','#c0392b','#555f6b'];return `<span class="ava" role="img" aria-label="${esc(name)}" style="background:${pal[h%pal.length]}">${esc(ini)}</span>`;};
 const isDone=s=>/complete|closed|fixed|done/i.test(s||''),isWip=s=>/progress|review|qa|waiting|hold/i.test(s||''),isNever=s=>/never|duplicate|cancel/i.test(s||'');

 const MONTHS=['january','february','march','april','may','june','july','august','september','october','november','december'];
 const plainTxt=t=>String(t||'').replace(/<br\s*\/?>/gi,'\n').replace(/<\/(p|div|li)>/gi,'\n').replace(/<[^>]+>/g,'').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/\r/g,'');
 /** Splits Epic Health Comments into the Outcome and the dated monthly updates ("November Update:" / "October 2026 Update:"), newest first. */
 function parseUpdates(raw,asOf){
  const t=plainTxt(raw),re=/^[ \t\-–—_=*]*\b(January|February|March|April|May|June|July|August|September|October|November|December)(?:[ \t]+(\d{4}))?[ \t]+Update[ \t]*(?::[ \t]*)?$/gim,hits=[...t.matchAll(re)];
  const ref=new Date(String(asOf||'').slice(0,10)+'T00:00:00'),ry=isNaN(ref)?new Date().getFullYear():ref.getFullYear(),rm=isNaN(ref)?new Date().getMonth():ref.getMonth();
  const clean=x=>x.split('\n').filter(l=>!/^[\s\-–—_=*]{3,}$/.test(l)).join('\n').replace(/\n{3,}/g,'\n\n').trim();
  const head=clean(hits.length?t.slice(0,hits[0].index):t),months=hits.map((h,i)=>{const m=MONTHS.indexOf(h[1].toLowerCase()),y=h[2]?Number(h[2]):(m>rm?ry-1:ry);
   return {key:y*12+m,label:h[1]+' '+y,text:clean(t.slice(h.index+h[0].length,i+1<hits.length?hits[i+1].index:t.length))};}).filter(x=>x.text).sort((a,b)=>b.key-a.key);
  let outcome='';const om=/^[ \t]*Outcome(?:[ \t]*\/[ \t]*Progress)?[ \t]*:[ \t]*([^\n]*)/im.exec(head);
  if(om&&om[1].trim()){outcome=om[1].trim();}
  else if(months[0]){const m=/^[ \t]*Outcome(?:[ \t]*\/[ \t]*Progress)?[ \t]*:[ \t]*([\s\S]*?)(?=\n\s*(?:Blockers?|Risks?|Next steps?|Next|Dependencies|Path to green)\b|$)/im.exec(months[0].text);if(m)outcome=m[1].trim();}
  return {outcome,head:clean(head.replace(/^\s*Outcome[^\n]*\n?/i,'')),months};
 }
 /** What still needs attention on an epic: [text, severity]. Used by the planning checklist and the monthly risks slide. */
 function flagsFor(e,mode,asOf){
  const live=e.workItems.filter(w=>!isNever(w.status)),out=[];
  const add=(ok,good,bad,crit)=>out.push({ok:!!ok,text:ok?good:bad,crit:!ok&&!!crit});
  if(mode==='review'){
   add(tone(e.health)!=='r'&&tone(e.health)!=='a',`Health: ${e.health||'On track'}`,`Health is ${e.health||'not set'}`,tone(e.health)==='r');
   const late=e.end&&String(e.end)<String(asOf)&&!(live.length&&live.every(w=>isDone(w.status)));
   add(!late,'On schedule',`Planned end ${fmt(e.end)} has passed`,true);
   const hold=live.filter(w=>/hold|waiting/i.test(w.status));
   add(!hold.length,'No workstream on hold',`${hold.length} workstream${hold.length===1?'':'s'} on hold or waiting`);
  }
  if(!e.progress){add(e.start&&e.end,'Planned dates set','No planned start / end dates');add(e.goal,'SMART goal / description set','No SMART goal or description');}
  add(e.project,'Linked to a project','No project');
  if(!live.length){if(!e.progress)add(false,'','No workstreams tracked in GUS for this epic');}
  else{
   add(live.every(w=>w.assignee),'Every workstream has an owner',`${live.filter(w=>!w.assignee).length} of ${live.length} workstreams have no owner`);
   add(live.every(w=>w.days),'Effort estimated per workstream',`${live.filter(w=>!w.days).length} of ${live.length} workstreams have no estimate`);
  }
  return out;
 }

 function build(D){
  const grp=D.group==='outcome',oname=e=>(e.outcome||'').trim()||'No outcome';
  const E=grp?(()=>{const ord=[];D.epics.forEach(e=>{const k=oname(e);if(!ord.includes(k))ord.push(k);});ord.sort((a,b)=>(a==='No outcome')-(b==='No outcome'));return ord.flatMap(k=>D.epics.filter(e=>oname(e)===k));})():D.epics,mode=D.mode==='review'?'review':'planning',all=E.flatMap(e=>e.workItems),totalPts=sum(E,e=>e.points);
  const themes=[...new Set(E.map(e=>e.theme||'No theme'))],tcol=t=>THEMES[themes.indexOf(t||'No theme')%THEMES.length];
  const link=(path,id)=>id?`${D.gusUrl}${path}/${id}/view`:'';
  const footer=()=>`<div class="slide-footer"><span class="ft-main">${esc(D.team)} · ${esc(D.release)} · ${mode==='review'?'Monthly review':'Epic review'} · Source: GUS, as of ${fmt(D.asOf)}${BUILD?' · Build '+esc(BUILD):''}</span><span class="pg"></span></div>`;
  const header=(t,c)=>`<div class="slide-header"><h2${String(t).length>48?' class="long"':''} title="${esc(t)}">${esc(t)}</h2><span class="crumb">${esc(c)}</span></div>`; // long titles (outcome names) shrink and wrap to two lines instead of being cut off
  const hbars=rows=>{const max=Math.max(1,...rows.map(r=>r[1]));return rows.map(([n,v,x,c])=>`<div class="hbar"><div class="nm" title="${esc(n)}">${c?`<span class="dot" style="background:${c}"></span>`:''}${esc(n)}</div><div class="track"><div class="fill" style="width:${(v/max*100).toFixed(1)}%;${c?`background:${c}`:''}"></div></div><div class="val"><b>${v}</b> d · ${x}</div></div>`).join('');};
  const group=(f,top)=>{const m={};E.forEach(e=>{const k=f(e)||'—';(m[k]=m[k]||{d:0,n:0}).d+=e.points||0;m[k].n++;});return Object.entries(m).sort((a,b)=>b[1].d-a[1].d).slice(0,top).map(([k,v])=>[k,Math.round(v.d*10)/10,v.n]);};
  const title=()=>`<section class="slide title-slide"><div class="inner"><div class="kicker">${esc(D.team)} · ${mode==='review'?'Monthly review':'Release planning'}</div><h1>${esc(D.release)}<br>${mode==='review'?'Epic status review':'Epic review'}</h1><div class="sub">${E.length} epic${E.length===1?'':'s'} · ${all.length?`${all.length} workstream${all.length===1?'':'s'}`:'workstreams not tracked in GUS'} · ${Math.round(totalPts)} planned days${all.length||!E.length?'':' (epic estimates)'}</div><div class="meta">${D.start?`<div><b>Window</b>${fmt(D.start)} – ${fmt(D.end)}</div>`:''}<div><b>Data as of</b>${fmt(D.asOf)}</div><div><b>Source</b>GUS epics and user stories</div></div></div></section>`;
  const glance=()=>{const c=t=>E.filter(e=>tone(e.health)===t).length,started=E.filter(e=>all.length&&e.workItems.some(w=>isDone(w.status)||isWip(w.status))).length,dn=all.filter(w=>isDone(w.status)).length;
   return `<section class="slide"><div class="accent-bar"></div>${header('At a Glance',D.release)}<div class="slide-body"><div class="kpis">
    <div class="kpi"><div class="v">${E.length}</div><div class="l">Epics</div></div>
    <div class="kpi g"><div class="v">${c('g')}</div><div class="l">On track / done</div></div>
    <div class="kpi a"><div class="v">${c('a')}</div><div class="l">Watch / at risk</div></div>
    <div class="kpi r"><div class="v">${c('r')}</div><div class="l">Blocked</div></div>
    <div class="kpi n"><div class="v">${mode==='review'?`${dn}<small> / ${all.length}</small>`:started+'<small> / '+E.length+'</small>'}</div><div class="l">${mode==='review'?'Workstreams done':'Epics started'}</div></div></div>
    <div class="panels"><div class="panel"><h3>Epics by owner</h3>${(()=>{const ST=[['g','On track'],['a','Watch'],['r','Blocked'],['','Not started']],m={},tot={};E.forEach(e=>{const k=e.owner||'Unassigned',t=tone(e.health);(m[k]=m[k]||{n:0})[t]=(m[k][t]||0)+1;m[k].n++;tot[t]=(tot[t]||0)+1;});
   const split=o=>ST.filter(([t])=>o[t]).map(([t,l])=>`<span class="sdot"><i style="background:${TONE_COLOR[t]}"></i>${o[t]} ${l}</span>`).join('');
   const rows=Object.entries(m).sort((x,y)=>y[1].n-x[1].n).slice(0,7),max=Math.max(1,...rows.map(r=>r[1].n));
   return `<div class="hsplit"><b>All ${E.length} epics</b>${split(tot)}</div>`+rows.map(([n,o])=>`<div class="hbar"><div class="nm" title="${esc(n)}">${esc(n)}</div><div class="track">${ST.filter(([t])=>o[t]).map(([t,l])=>`<div class="fill" title="${o[t]} ${l}" style="width:${(o[t]/max*100).toFixed(1)}%;background:${TONE_COLOR[t]}"></div>`).join('')}</div><div class="val"><b>${o.n}</b> epic${o.n===1?'':'s'}<small>${split(o)}</small></div></div>`).join('');})()}</div></div></div>${footer()}</section>`;};
  /** Slide order: with grouping by outcome each outcome opens with a slide listing its epics and SMART goals (several when it has many), then the epic slides. */
  const SEQ=[],OUTS=[];
  if(grp){const seen=new Map();E.forEach((e,i)=>{const k=oname(e);if(!seen.has(k)){seen.set(k,{name:k,idx:[]});OUTS.push(seen.get(k));}seen.get(k).idx.push(i);});
   OUTS.forEach((o,n)=>{const ROWS=6,parts=Math.max(1,Math.ceil(o.idx.length/ROWS));for(let p=0;p<parts;p++)SEQ.push({t:'og',o,n,p,parts,idx:o.idx.slice(p*ROWS,p*ROWS+ROWS)});});} // grouped by outcome: the outcome slide lists its epics and SMART goals, so no slide per epic follows
  else E.forEach((e,i)=>SEQ.push({t:'ep',i}));
  const POS=[];SEQ.forEach((x,k)=>{const at=2+Math.max(1,Math.ceil(E.length/15))+k;if(x.t==='ep')POS[x.i]=at;else x.idx.forEach(i=>{POS[i]=at;});});
  /** Outcome slides: each epic can be expanded in place to list its workstreams (status, days, assignee). */
  const ogWs=e=>{const W=e.workItems||[];if(!W.length)return '';return `<tr class="og-wr"><td colspan="4"><details class="ogw"><summary>${W.length} workstream${W.length===1?'':'s'}</summary><table class="ogw-t nofit nosort nopage"><colgroup><col><col style="width:150px"><col style="width:70px"><col style="width:240px"></colgroup><thead><tr><th>Workstream</th><th>Status</th><th>Days</th><th>Assignee</th></tr></thead><tbody>${W.map(w=>{const nm=esc(w.name||w.subject||''),d=w.days!=null&&w.days!==''&&!isNaN(Number(w.days))?Math.round(Number(w.days)*10)/10+' d':'';return `<tr><td class="n" title="${nm}">${w.url?`<a href="${esc(w.url)}" target="_blank" rel="noopener">${nm}</a>`:nm}</td><td>${esc(w.status||'—')}</td><td>${d||'—'}</td><td class="a" title="${esc(w.assignee||'')}">${esc(w.assignee||'—')}</td></tr>`;}).join('')}</tbody></table></details></td></tr>`;};
  const divider=x=>{const o=x.o,es=o.idx.map(i=>E[i]),dd=Math.round(sum(es,e=>e.points)*10)/10,nog=es.filter(e=>!String(e.goal||'').trim()).length;
   return `<section class="slide"><div class="accent-bar"></div>${header(o.name+(x.parts>1?` (${x.p+1} of ${x.parts})`:''),`Outcome ${x.n+1} of ${OUTS.length}`)}<div class="slide-body og-b"><div class="og-sum"><span><b>${es.length}</b>epic${es.length===1?'':'s'}</span><span><b>${dd}</b>planned days</span>${es.some(e=>(e.workItems||[]).length)?'<button type="button" class="og-x" data-ogx aria-pressed="false">Expand all workstreams</button>':''}</div>
    <table class="ogt nofit nosort nopage"><colgroup><col><col style="width:220px"><col style="width:70px"><col style="width:150px"></colgroup><thead><tr><th>Epic</th><th>Owner</th><th>Days</th><th>Health</th></tr></thead>${x.idx.map(i=>{const e=E[i],g=String(e.goal||'').trim();return `<tbody class="oge"><tr class="og-gl"><td colspan="4"><span class="og-gk">SMART goal</span><span class="og-gt${g?'':' nog'}" title="${esc(g)}">${g?esc(g):'No SMART goal yet'}</span></td></tr><tr class="nogo"><td><span class="dot" style="background:${tcol(e.theme)}"></span>${esc(e.name)}</td><td>${esc(e.owner||'—')}</td><td>${Math.round(e.points*10)/10}</td><td>${badge(e.health)}</td></tr>${ogWs(e)}</tbody>`;}).join('')}</table></div>${footer()}</section>`;};
  const PER=15,PAGES=Math.max(1,Math.ceil(E.length/PER)),index=pg=>`<section class="slide"><div class="accent-bar"></div>${header(PAGES>1?`Epics (${pg+1} of ${PAGES})`:'Epics',(mode==='review'?'Status · ':'Agenda · ')+'click to jump')}<div class="slide-body" style="padding-top:16px;overflow:hidden"><table class="idx nofit nosort nopage"><colgroup><col style="width:36px"><col><col style="width:170px"><col style="width:170px"><col style="width:56px"><col style="width:56px"><col style="width:130px"></colgroup><thead><tr><th class="num">#</th><th>Epic</th><th>Theme</th><th>Owner</th><th class="num">Days</th><th class="num">Done</th><th>Health</th></tr></thead><tbody>${E.slice(pg*PER,pg*PER+PER).map((e0,i0)=>{const e=e0,i=pg*PER+i0;const live=e.workItems.filter(w=>!isNever(w.status));const oh=grp&&(i===0||oname(E[i-1])!==oname(e))?`<tr class="og"><td colspan="7">${esc(oname(e))} · ${E.filter(x=>oname(x)===oname(e)).length} epic${E.filter(x=>oname(x)===oname(e)).length===1?'':'s'}</td></tr>`:'';return oh+`<tr class="click" data-goto="${POS[i]}"><td class="num">${i+1}</td><td><span class="dot" style="background:${tcol(e.theme)}"></span>${esc(e.name)}</td><td>${esc(e.theme||'—')}</td><td>${esc(e.owner||'—')}</td><td class="num">${Math.round(e.points*10)/10}</td><td class="num">${live.filter(w=>isDone(w.status)).length}/${live.length}</td><td>${badge(e.health)}</td></tr>`;}).join('')}</tbody></table></div>${footer()}</section>`;
  const notes=D.notes||(D.notes={}),asks=D.asks||(D.asks=[]);
  const noteCard=e=>D.edit?`<div class="card"><div class="section-label" style="margin-top:0">Presenter note</div><textarea class="note-e" data-note="${esc(e.id)}" maxlength="1200" placeholder="Update, decision or context to share on this epic">${esc(notes[e.id]||'')}</textarea></div>`:notes[e.id]?`<div class="card"><div class="section-label" style="margin-top:0">Note</div><div class="note-t">${esc(notes[e.id])}</div></div>`:'';
  const askSlide=()=>D.edit||asks.length?`<section class="slide"><div class="accent-bar"></div>${header('Asks & Decisions Needed','Wrap-up')}<div class="slide-body"><div class="asks">${asks.map((a,i)=>D.edit?`<div class="ask ${a.type==='Decision'?'decision':''}"><select data-ask="${i}" data-k="type" aria-label="Type"><option${a.type==='Ask'?' selected':''}>Ask</option><option${a.type==='Decision'?' selected':''}>Decision</option></select><input data-ask="${i}" data-k="q" maxlength="200" value="${esc(a.q)}" placeholder="What is needed" aria-label="Ask"><textarea data-ask="${i}" data-k="d" maxlength="600" rows="3" placeholder="Why / options" aria-label="Details">${esc(a.d)}</textarea><input data-ask="${i}" data-k="who" maxlength="100" value="${esc(a.who)}" placeholder="Who needs to act" aria-label="Owner of the ask"><button type="button" data-ask-del="${i}">Remove</button></div>`:`<div class="ask ${a.type==='Decision'?'decision':''}"><div class="t">${esc(a.type)}</div><div class="q">${esc(a.q)}</div><div class="d">${esc(a.d)}</div>${a.who?`<div class="who">→ ${esc(a.who)}</div>`:''}</div>`).join('')}</div>${D.edit&&asks.length<12?'<div class="asks-add"><button type="button" data-ask-add="1">+ Add an ask or decision</button></div>':''}</div>${footer()}</section>`:'';
  const fmtBody=t=>esc(t).replace(/^([ \t]*)(Outcome\s*\/\s*Progress|Outcome|Progress|Blockers?|Risks?|Next steps?|Next|Dependencies|Asks?|Path to green)\s*:/gim,'$1<b class="lbl">$2:</b>').replace(/\n/g,'<br>');
  const updatesHtml=(U,col,lk)=>{const hd=U.head&&U.head!==U.outcome?{label:'Status update',text:U.head}:null,shown=[...(hd?[hd]:[]),...U.months.slice(0,2)],n=shown.reduce((a,m)=>a+m.text.length,0)+(U.outcome||'').length,sz=n>1000?12.5:n>600?13.5:15,cont=lk?`<a href="${esc(lk)}" target="_blank" rel="noopener">Continues in the epic comments in GUS ↗</a>`:'Continues in the epic comments in GUS';
   return (U.outcome?`<div class="outcome" style="border-left-color:${col}"><div class="o-l">Outcome</div><div class="o-t">${esc(U.outcome)}</div></div>`:'')+(shown.length?`<div class="months" style="font-size:${sz}px;grid-template-columns:repeat(${shown.length},minmax(0,1fr))">${shown.map(m=>`<div class="month"><div class="m-l">${esc(m.label)}${m===hd?'':' review'}</div><div class="m-t" data-fit>${fmtBody(m.text)}</div><div class="m-more" hidden>${cont}</div></div>`).join('')}</div>${U.months.length>2?`<p class="more">+ ${U.months.length-2} earlier monthly update${U.months.length-2>1?'s':''} in GUS</p>`:''}`:'');};
  const PLAN_REL='268';
  const updateTabs=(e,gus,wsHtml)=>`<div data-uwrap="${esc(e.id)}"><div class="utabs" role="tablist" aria-label="Epic updates"><button type="button" class="utab" role="tab" aria-selected="false" data-utab="gus">GUS Updates</button><button type="button" class="utab on" role="tab" aria-selected="true" data-utab="ai">AI Summarised Updates</button>${wsHtml!=null?`<button type="button" class="utab" role="tab" aria-selected="false" data-utab="ws">Workstreams <small>${e.workItems.length}</small></button>`:''}</div><div class="upanel" role="tabpanel" data-upanel="gus" hidden>${gus}</div><div class="upanel aiu" role="tabpanel" data-upanel="ai"></div>${wsHtml!=null?`<div class="upanel wspanel" role="tabpanel" data-upanel="ws" hidden>${wsHtml}</div>`:''}</div>`;
  /** The one-click AI summary report: one slide per epic with its metadata, the planned outcome and the four AI summary quadrants (rendered when the file was made). */
  const aiReportSlide=(e,i)=>{const col=tcol(e.theme),pg=e.progress,pct=pg&&pg.pct!=null?Math.round(pg.pct):null,n=(e.aiHtml||'').replace(/<[^>]+>/g,'').length,px=n>1500?11.5:n>1000?12.5:n>650?14:n>350?16:18;
   const meta=[['V2MOM measure / project',e.project],['V2MOM method (HRP)',e.hrp],['Release',D.release],['Owner',e.owner],['Quality Lead (reviewer)',e.qualityLead],['Priority',e.priority!=null&&e.priority!==''?'P'+e.priority:''],['Line',e.line],['Planned end',e.end?fmt(e.end):''],['Progress',pct!=null?pct+'%'+(pg.total?' · '+pg.done+' / '+pg.total+' '+(pg.unit||'points'):''):'']].filter(m=>m[1]).map(m=>`<div class="rp-m"><small>${esc(m[0])}</small><b>${esc(m[1])}</b></div>`).join('');
   return `<section class="slide"><div class="accent-bar" style="background:${col}"></div>${header(`Epic ${i+1} of ${E.length}`,grp?oname(e)+(e.theme?' · '+e.theme:''):e.theme||'')}<div class="slide-body"><div class="epic-title">${esc(e.name)}</div><div class="epic-meta">${badge(e.health)}${link('ADM_Epic__c',e.gusId)?`<a class="gus-link" href="${esc(link('ADM_Epic__c',e.gusId))}" target="_blank" rel="noopener">Open epic in GUS ↗</a>`:''}</div><div class="rp-meta">${meta}</div>${e.goal?`<div class="section-label" style="margin:8px 0 4px">Planned outcome (GUS)</div><div class="goal rp-goal" style="border-left-color:${col}">${esc(String(e.goal).slice(0,420))}</div>`:''}<div class="aiu rp-ai" style="font-size:${px}px">${e.aiHtml}</div></div>${footer()}</section>`;};
  const epic=(e,i)=>{if(D.aiReport&&e.aiHtml)return aiReportSlide(e,i);const col=tcol(e.theme),live=e.workItems.filter(w=>!isNever(w.status)),pg=e.progress,n=pg?(pg.total||1):(live.length||1),dn=pg?pg.done:live.filter(w=>isDone(w.status)).length,wp=pg?pg.wip:live.filter(w=>!isDone(w.status)&&isWip(w.status)).length,pct=pg&&pg.pct!=null?Math.round(pg.pct):Math.round(dn/n*100),unit=pg?pg.unit:'workstreams',tot=pg?pg.total:live.length,maxD=Math.max(1,...e.workItems.map(w=>w.days||0)),days=sum(e.workItems,w=>w.days);
   const U=mode==='review'&&e.comments?parseUpdates(e.comments,D.asOf):null,gusPane=U?updatesHtml(U,col,link('ADM_Epic__c',e.gusId)):e.comments?`<div class="goal" style="border-left-color:${col}">${esc(e.comments)}</div>`:'<div class="aiu-msg">No status updates are recorded in GUS for this epic.</div>',shown=[...e.workItems].sort((a,b)=>isDone(a.status)-isDone(b.status)).slice(0,8),rowOf=w=>`<tr>${mode==='review'?`<td class="wi">${w.url?`<a href="${esc(w.url)}" target="_blank" rel="noopener">${esc(w.id)}</a>`:esc(w.id)}</td>`:''}<td class="wsn" title="${esc(w.subject)}"><span>${esc(w.subject)}</span></td><td class="who" title="${esc(w.assignee||'Unassigned')}">${avatar(w.assignee)}</td><td class="eff">${w.days?`<span class="effbar" style="width:${Math.round(w.days/maxD*50)}px;background:${col}"></span>${w.days}d`:'<span style="color:var(--grey)">—</span>'}</td>${mode==='review'?`<td class="st" title="${esc(w.status||'')}">${esc(w.status||'—')}</td>`:''}</tr>`,rows=shown.map(rowOf).join('')||`<tr><td colspan="${mode==='review'?5:3}" style="color:var(--amber)">No workstreams yet</td></tr>`,tabbed=mode==='review'&&!!(e.comments||e.workItems.length),wsAll=tabbed?(e.workItems.length?`<table class="ws nofit nosort nopage"><thead><tr><th>Story</th><th>Workstream</th><th>Owner</th><th>Effort</th><th>Status</th></tr></thead><tbody>${[...e.workItems].sort((a,b)=>isDone(a.status)-isDone(b.status)).map(rowOf).join('')}</tbody></table>`:'<div class="aiu-msg">No workstreams recorded in GUS for this epic.</div>'):null,text=(mode==='review'?((e.comments||e.workItems.length)?updateTabs(e,gusPane,wsAll):''):(e.comments?gusPane:''))+(e.pathToGreen?`<div class="section-label">Path to green</div><div class="goal" style="border-left-color:var(--amber)">${esc(e.pathToGreen)}</div>`:'');
   const fl=flagsFor(e,mode,D.asOf),bad=fl.filter(f=>!f.ok).sort((a,b)=>b.crit-a.crit),okf=fl.filter(f=>f.ok),flags=bad.map(f=>`<li class="bad${f.crit?' crit':''}">${esc(f.text)}</li>`).join('')+(okf.length?`<li class="good ok-sum" title="${esc(okf.map(f=>f.text).join(' · '))}">${bad.length?`${okf.length} other check${okf.length===1?'':'s'} passed`:'All checks passed'}</li>`:'');
   return `<section class="slide"${tabbed?' data-tab="ai"':''}><div class="accent-bar" style="background:${col}"></div>${header(`Epic ${i+1} of ${E.length}`,grp?oname(e)+(e.theme?' · '+e.theme:''):e.theme||'')}<div class="slide-body"><div class="epic-top"><div style="min-width:0"><div class="epic-title">${esc(e.name)}</div><div class="epic-meta">${badge(e.health)}${e.priority!=null&&e.priority!==''?`<span class="pill">P${esc(e.priority)}</span>`:''}${e.line?`<span class="pill">${esc(e.line)}</span>`:''}<span>· Owner <b style="color:var(--ink)">${esc(e.owner||'Unassigned')}</b></span>${link('ADM_Epic__c',e.gusId)?`<a class="gus-link" href="${esc(link('ADM_Epic__c',e.gusId))}" target="_blank" rel="noopener">Open epic in GUS ↗</a>`:''}</div>
    ${e.project?`<div class="project">V2MOM Measure: <b>${esc(e.project)}</b></div>`:''}</div><div class="epic-side"><div class="card"><div class="section-label" style="margin-top:0">${mode==='review'?'Progress':'Planned effort'}</div><div class="bignum"><span class="v">${mode==='review'?pct+'%':Math.round(e.points*10)/10}</span><span class="u">${mode==='review'?`${dn} / ${tot} ${unit} done`:`days${days?` · ${live.length} workstreams`:''}`}</span></div>
    <div class="stack"><div style="width:${dn/n*100}%;background:var(--green)"></div><div style="width:${wp/n*100}%;background:var(--blue)"></div></div>
    <div class="legend"><span><i style="background:var(--green)"></i>Done ${dn}</span><span><i style="background:var(--blue)"></i>In progress ${wp}</span><span><i style="background:#eef1f4"></i>Planned ${Math.max(0,tot-dn-wp)}</span></div></div>
    <div class="card"><div class="section-label" style="margin-top:0">${mode==='review'?'Risks &amp; blockers':'Planning checklist'}</div><ul class="flags">${flags}</ul></div>
    ${e.start||e.end?`<div class="card"><div class="section-label" style="margin-top:0">Dates</div><div style="font-size:14px">${fmt(e.start)} → ${fmt(e.end)}</div></div>`:''}
    </div></div><div class="epic-main">${noteCard(e)}${e.goal?`<div class="section-label" style="margin:10px 0 4px">Planned Outcome</div><div class="goal" style="border-left-color:${col}">${esc(e.goal)}</div>`:(e.progress?'':'<div class="goal missing">No SMART goal or description</div>')}
    ${text}${tabbed?'':e.workItems.length||!text?`<div class="section-label">${mode==='review'?'Workstreams':'Workstreams - Planned'}</div><table class="ws nofit nosort nopage${shown.length<=5?' wrap':''}${mode==='review'?'':' nost'}"><thead><tr>${mode==='review'?'<th>Story</th>':''}<th>Workstream</th><th>Owner</th><th>Effort</th>${mode==='review'?'<th>Status</th>':''}</tr></thead><tbody>${rows}</tbody></table>`:''}${!tabbed&&e.workItems.length>8?`<p class="more">+ ${e.workItems.length-8} more workstreams (open ones are listed first)</p>`:''}</div></div>${footer()}</section>`;};
  const gaps=()=>{const live=all.filter(w=>!isNever(w.status)),names=a=>a.slice(0,5).map(e=>`<div title="${esc(e.name)}">${esc(e.name)}</div>`).join('');
   const card=(n,t,ti,d)=>`<div class="h ${n?'':'good'}"><div class="n">${n}<small> / ${t}</small></div><div class="t">${ti}</div><div class="d">${d}</div></div>`;
   const noDates=E.filter(e=>!(e.start&&e.end)),noGoal=E.filter(e=>!e.goal),noOwner=live.filter(w=>!w.assignee),noEst=live.filter(w=>!w.days),risk=E.filter(e=>tone(e.health)==='r'||tone(e.health)==='a'),noProj=E.filter(e=>!e.project);
   return `<section class="slide"><div class="accent-bar" style="background:var(--amber)"></div>${header(mode==='review'?'Risks, Blockers & Hygiene':'Planning Gaps to Close','Wrap-up')}<div class="slide-body"><div class="hyg">
    ${mode==='review'?card(risk.length,E.length,'Epics at risk or blocked',names(risk)||'None.'):card(noOwner.length,live.length,'Workstreams without an owner','Assign an engineer to each workstream.')}
    ${card(noEst.length,live.length,'Workstreams without an estimate','Add days to every workstream.')}
    ${card(noDates.length,E.length,'Epics without planned dates',names(noDates)||'All epics are dated.')}
    ${card(noGoal.length,E.length,'Epics without a SMART goal',names(noGoal)||'All epics have a goal.')}
    ${card(noProj.length,E.length,'Epics without a project',names(noProj)||'All epics are linked to a project.')}
    ${mode==='review'?card(noOwner.length,live.length,'Workstreams without an owner','Assign an engineer to each workstream.'):card(risk.length,E.length,'Epics at risk or blocked',names(risk)||'None.')}
   </div></div>${footer()}</section>`;};
  return {html:[title(),glance(),...Array.from({length:PAGES},(_,k)=>index(k)),...SEQ.map(x=>x.t==='ep'?epic(E[x.i],x.i):divider(x)),gaps(),askSlide()].join(''),first:3};
 }

 let cur=0,slides=[],state=null,onKey=null,onResize=null;
 function go(n){cur=Math.max(0,Math.min(slides.length-1,n));slides.forEach((s,i)=>{s.classList.toggle('active',i===cur);s.classList.toggle('prev',i<cur);});
  const c=document.getElementById('dk-count'),p=document.getElementById('dk-prog');if(c)c.textContent=`${cur+1} / ${slides.length}`;if(p)p.style.width=((cur+1)/slides.length*100)+'%';aiOpen(slides[cur]);}
 /** AI Summarised Updates is the default tab: its summary is loaded (or re-fitted) as soon as the slide is shown. */
 function aiOpen(sl){const w=sl&&sl.querySelector('[data-uwrap]');if(!w||!state)return;const ai=w.querySelector('[data-upanel=ai]');if(!ai||ai.hidden)return;const e=(state.epics||[]).find(x=>String(x.id)===w.dataset.uwrap);if(!e)return;if(!ai.dataset.ready){ai.dataset.ready='1';aiLoad(e,ai,false);}else aiFit(ai);}
 function fit(){const s=Math.min(innerWidth/1280,innerHeight/720)*.94;slides.forEach(sl=>sl.style.scale=s);}
 /** Update text is never clipped silently: it is cut at the last line that fits, and the card then points to the epic comments in GUS for the rest. */
 function fitText(sl){
  const top=el=>{let y=0;for(let n=el;n&&n!==sl;n=n.offsetParent)y+=n.offsetTop;return y;};
  const ft=sl.querySelector('.slide-footer'),limit=ft?ft.offsetTop-26:sl.clientHeight-58;
  sl.querySelectorAll('[data-fit]').forEach(box=>{box.style.webkitLineClamp='';box.style.display='';box.classList.remove('cut');
   const more=box.parentElement.querySelector('.m-more');if(more)more.hidden=true;});
  const cards=[...sl.querySelectorAll('.months,.outcome')];if(!cards.length)return;
  // everything that follows the update cards in the column keeps its space
  const anchor=cards[0].closest('[data-uwrap]')||cards[cards.length-1],col=anchor.parentElement,after=[...col.children].filter(c=>c.offsetTop>anchor.offsetTop).reduce((n,c)=>n+c.offsetHeight+12,0);
  const room=limit-after;
  sl.querySelectorAll('.months').forEach(m=>{
   const t=[...m.querySelectorAll('[data-fit]')];if(!t.length)return;
   const fits=()=>top(m)+m.offsetHeight<=room;
   if(fits())return;
   const lh=parseFloat(getComputedStyle(t[0]).lineHeight)||18;
   t.forEach(b=>{b.style.display='-webkit-box';b.style.webkitBoxOrient='vertical';b.style.overflow='hidden';});
   let n=Math.max(3,Math.floor(Math.max(...t.map(b=>b.scrollHeight))/lh));
   for(;n>3;n--){t.forEach(b=>b.style.webkitLineClamp=n);if(fits())break;}
   t.forEach(b=>{b.style.webkitLineClamp=n;const cut=b.scrollHeight>b.clientHeight+1;b.parentElement.querySelector('.m-more').hidden=!cut;if(!cut){b.style.display='';b.style.webkitLineClamp='';}});
  });
 }

 /** AI Summarised Updates: executive bullets built from the engineer updates and the epic's work items. Generated once, saved
  *  to the shared cache under a fingerprint of that evidence, and regenerated only when the evidence changes. */
 const AI_VERSION='aiu16',AI_REL='268';
 const fpOf=e=>{const t=JSON.stringify([AI_VERSION,AI_REL,e.name,e.health,e.goal,e.comments,e.pathToGreen,(e.workItems||[]).map(w=>[w.id,w.subject,w.status])]);let a=0x811c9dc5,b=5381;for(let i=0;i<t.length;i++){const c=t.charCodeAt(i);a=Math.imul(a^c,16777619)>>>0;b=(Math.imul(b,33)+c)>>>0;}return a.toString(36).padStart(7,'0')+b.toString(36).padStart(7,'0');};
 const aiAvailable=()=>{try{return typeof window.AppletAI?.complete==='function'&&window.AppletAI.isAvailable()===true;}catch(_){return false;}};
 const doneWi=w=>isDone(w.status)&&!isNever(w.status);
 const AI_SYSTEM='You write executive epic updates for a senior engineering review and must never overstate. Use ONLY the evidence supplied (work items with their GUS status, and the engineer updates). The evidence has NO pull request or deployment data, so nothing counts as deployed, released, rolled out, live, in production or upgraded unless an engineer update says so in words you quote. A work item counts as delivered only when its status is DONE. In Progress, New, Ready for Review, Waiting, Triaged or Acknowledged are NOT delivered. Goals and plans are not achievements. '+
  'Write an INFERRED executive synthesis, not a copy of the updates. Do NOT lead with or mention story points, percentages or work item counts; describe the work, its impact and its outcome in the engineers own words, and state an impact only when the evidence states it. Be detail oriented but crisp, and focus on the work, its impact and its outcome rather than counts of points or work items: each line names the specific thing (system, count, date, month, work item) rather than generalities, and always attach the exact supporting quote. When the engineer updates span several months, make one achieved line per notable month or milestone. Then organise it as planned versus achieved versus gaps. planned: the outcome this epic set out to deliver (from the goal or the Outcome the engineers state), at most 2 lines. accomplishments: ONLY work that is actually finished (a DONE work item, or an engineer saying it is complete). Never put a goal, target, intention, scope description or unstarted work here; if nothing is finished return []. inProgress and learnings together are the GAPS: inProgress is planned work not yet complete (open work items, partial results), learnings is the risks, blockers or dependencies that explain why the gap exists. Then: read all monthly engineer updates together with the work item statuses and describe the overall picture and how it moved over the months (for example what was finished since the earlier update, what is still open, what changed in scope or risk). Merge repeated points into one line, drop detail, and use plain executive wording. You may combine facts from several updates and work items, but every fact must come from the evidence; never add outcomes, causes, benefits or numbers the evidence does not state, and never state anything as deployed, released, rolled out, live or upgraded unless an engineer update says exactly that. '+
  'Group related work items into one crisp line (cite all of them in workItems) rather than listing each; text is one line of at most 26 words written as a TPM program status update to the leadership team: third person, present tense (for example: The team validates…; Autoscaling is merged and backported…), plain executive wording, no engineer names, no work item numbers (the workItems field carries those), no assumptions: only facts stated by the work item titles and statuses and the engineer updates. workItems lists the supplied work item numbers that back the line. quote is a short exact phrase copied from the engineer updates that backs the line (empty if none). '+
  'accomplishments: only outcomes backed by a DONE work item, or by an engineer update that states the outcome is complete (quote it); if you use words like deployed, released, rolled out, live or upgraded, the quote must contain that word. inProgress: work under way or waiting, worded with verbs such as working on, in progress, awaiting; never with completed/delivered/deployed. learnings: lessons, risks or blockers actually reported (quote required). planForward: only what the evidence explicitly plans for release '+AI_REL+' or next; otherwise []. Always write planned: when the goal or Outcome is not stated, infer it in one or two lines from the epic name and the scope of its work items (what the work set out to achieve). Compare planned against what the work items show was done and what is still open, in your own words, not by copying work item titles. Use [] for any section the evidence does not support. At most 4, 3, 3, 3 items. '+
  'OUTPUT FORMAT: reply with ONE JSON object and nothing else (no prose, no markdown fence): {"headline":"one sentence on the overall picture","planned":[{"text":"","workItems":[],"quote":""}],"accomplishments":[{"text":"","workItems":["W-123"],"quote":""}],"inProgress":[{"text":"","workItems":[],"quote":""}],"learnings":[{"text":"","workItems":[],"quote":""}],"planForward":[{"text":"","workItems":[],"quote":""}]}. Use the work item numbers exactly as supplied.';
 function aiEvidence(e){
  const w=(e.workItems||[]).slice(0,40).map(x=>`- ${x.id} | ${x.subject||''} | ${x.status||'?'} | ${isNever(x.status)?'CANCELLED':doneWi(x)?'DONE':'NOT DONE'}`).join('\n');
  const pg=e.progress;return `EPIC: ${e.name||''}\nPROJECT: ${e.project||'n/a'}\nHEALTH: ${e.health||'n/a'}\nPROGRESS: ${pg&&pg.total?pg.done+' of '+pg.total+' points done ('+Math.round(pg.done/pg.total*100)+'%)':'n/a'}\nGOAL: ${String(e.goal||'n/a').slice(0,600)}\nENGINEER UPDATES (GUS epic comments):\n${plainTxt(e.comments||'').slice(0,6000)||'none'}\nPATH TO GREEN: ${plainTxt(e.pathToGreen||'')||'none'}\nWORK ITEMS UNDER THE EPIC (${(e.workItems||[]).length}; no PR or deployment data is available):\n${w||'none'}`;
 }
 const NEG=/\b(not|no|yet|pending|awaiting|await|planned|plan|will|to be|should|expected|blocked|waiting|in progress|ongoing|wip|partial|partially|started|starting)\b/i,DONEWORD=/\b(met|maintained|onboarded|remediated|patched|addressed|passed|compliant|complete[d]?|delivered|shipped|released|deployed|rolled out|merged|closed|resolved|enabled|finished|live|upgraded|achieved|signed off)\b/i,CLAIM=/\b(deploy(?:ed|ing)?|released?|rolled out|rollout|live|in production|production|upgraded?|fleet|ga)\b/i;
 const norm=t=>String(t||'').toLowerCase().replace(/[^a-z0-9.%]+/g,' ').trim();

 const STOP=new Set('that this with from into have been were will also across they their them than then when which while about after before during over under more most only such each both other some any all and the for are was has had its our not but can may per via using used use within without between'.split(' '));
 const stem=w=>w.replace(/(ing|ed|es|s|d)$/,'');
 const toks=t=>(String(t||'').toLowerCase().match(/[a-z][a-z0-9.\-]{3,}|\d+(?:\.\d+)+/g)||[]).map(w=>w.replace(/[.\-]+$/,'')).filter(w=>w.length>=3&&!STOP.has(w)).map(stem);
 const CLAIMSTEM=/^(upgrad|deploy|releas|ship|roll|product|live)/;
 /** Every substantive word of a line must come from its own evidence (quote, backing work item subjects); outcome words never may be added. */
 function supported(text,support){
  const have=new Set(toks(support)),t=toks(text),miss=t.filter(w=>!have.has(w));
  if(miss.some(w=>CLAIMSTEM.test(w)))return false;
  return t.length>0&&miss.length/t.length<=0.75;
 }
 /** Whatever the AI lines could not confirm is filled from GUS itself, so an epic with finished work never shows an empty Accomplishments. */
 function aiMerge(e,s){
  let f=null;try{f=aiFallback(e);}catch(_){/* nothing recorded in GUS either */}
  if(!s)return f?{...f,fallback:1}:{accomplishments:[],inProgress:[],learnings:[],planForward:[],note:'No AI line could be confirmed.',fallback:1};
  if(f&&!s.accomplishments.length&&f.accomplishments.length){s.accomplishments=f.accomplishments;s.note=f.note;s.filled=1;}
  if(f&&!s.inProgress.length&&f.inProgress.length){s.inProgress=f.inProgress;s.note=f.note;s.filled=1;}
  return s;
 }
 /** Used when nothing the AI wrote can be confirmed: only what GUS itself records (done and active work items), worded as the subject says. */
 function aiFallback(e){
  const subj=w=>String(w.subject||'').replace(/^WS:\s*/i,'').replace(/\s+/g,' ').trim().slice(0,150),wi=(e.workItems||[]).filter(w=>!isNever(w.status));
  const ok=wi.filter(doneWi).slice(0,4).map(w=>({text:subj(w),quote:'',refs:[String(w.id)],tool:1})),wip=wi.filter(w=>!doneWi(w)&&isWip(w.status)).slice(0,3).map(w=>({text:subj(w),quote:'',refs:[String(w.id)],tool:1}));
  if(!ok.length&&!wip.length)throw Error('No engineer update or work item status gives enough to summarise yet.');
  return {accomplishments:ok,inProgress:wip,learnings:[],planForward:[],note:'Built from GUS work item status only: no engineer-stated outcome could be confirmed.'};
 }
 /** Keeps only lines the data backs up; every kept line carries its references (work items and/or an engineer-update quote). */
 /** Work item numbers are never shown in the summary text. */
 const noWid=t=>String(t||'').replace(/\(?\bW-\d{5,}\b\)?/g,'').replace(/\s+([,;.])/g,'$1').replace(/([,;])\s*(?=[,;.]|$)/g,'').replace(/\s+/g,' ').trim();
 /** A deterministic 0-99 inference score for one line: how much of its wording is traced to the evidence it cites, how well it is backed (work items / engineer quote), and whether the cited work item statuses agree with what the line claims. Never 100: it is an inference. */
 function score(kind,text,items,quote,evidence,loose){
  const t=toks(text),have=new Set(toks(items.map(w=>w.subject).join(' ')+' '+quote+(items.length||quote?'':' '+evidence)+' '+(items.length?'':'')));
  const cover=t.length?t.filter(w=>have.has(w)).length/t.length:0,back=quote?1:items.length?Math.min(1,0.6+0.2*items.length):0.3;
  const done=items.filter(doneWi).length,agree=kind==='accomplishments'?(items.length?done/items.length:quote?0.9:0):kind==='inProgress'?(items.length?1-done/items.length:0.7):items.length||quote?1:0.6;
  let n=Math.round(100*(0.45*Math.min(1,cover/0.8)+0.3*back+0.25*agree));if(loose)n=Math.min(n,70);n=Math.max(15,Math.min(99,n));
  const parts=[Math.round(cover*100)+'% of the wording traces to the cited evidence',items.length?items.length+' work item'+(items.length>1?'s':'')+' cited'+(kind==='accomplishments'?' ('+done+' done)':''):'',quote?'engineer update quoted':''].filter(Boolean);
  return {n,basis:parts.join(' · ')};
 }
 function aiParse(out,e,evidence,loose){
  const raw=String(out&&(out.text||out.answer||out.message)||out||'').trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');
  let v;try{v=JSON.parse(raw);}catch(_){const m=/\{[\s\S]*\}/.exec(raw);try{v=m&&JSON.parse(m[0]);}catch(__){}}
  if(!v||typeof v!=='object')throw Error('The AI response could not be read.');
  const wis=new Map((e.workItems||[]).map(w=>[String(w.id),w])),comments=norm(plainTxt(e.comments||'')+' '+plainTxt(e.pathToGreen||'')),known=new Set(evidence.match(/\d+(?:[.,]\d+)*/g)||[]),ctoks=new Set(toks(comments));
  const cap={planned:2,accomplishments:4,inProgress:3,learnings:3,planForward:3},o={};let n=0;
  const item=x=>typeof x==='string'?{text:x}:x&&typeof x==='object'?x:{};
  for(const k of Object.keys(cap)){
   o[k]=(Array.isArray(v[k])?v[k]:[]).map(item).map(x=>{
    const text=noWid(String(x.text||'').replace(/^[\s\-*•]+/,'')),ids=[...new Set((Array.isArray(x.workItems)?x.workItems:[]).map(String).filter(i=>wis.has(i)))],quote=String(x.quote||'').trim(),qn=norm(quote),quoted=qn.length>=12&&(comments.includes(qn)||(qt=>qt.length>=3&&qt.every(w=>ctoks.has(w)))(toks(quote)));
    if(!text||text.split(/\s+/).length>40)return null;
    if((text.match(/\d+(?:[.,]\d+)*/g)||[]).some(t=>!known.has(t)&&t!==AI_REL))return null;
    const doneIds=ids.filter(i=>doneWi(wis.get(i)));
    if(!loose&&!supported(text,evidence+(doneIds.length?' completed delivered closed':'')))return null;
    if(loose&&CLAIM.test(text)&&!CLAIM.test(evidence))return null;
    if(k==='accomplishments'){
     const stated=quoted&&DONEWORD.test(quote)&&!NEG.test(quote);
     if(!doneIds.length&&!stated)return null;
     if(CLAIM.test(text)&&!(quoted&&CLAIM.test(quote)&&!NEG.test(quote)))return null;
    }else if(k==='planned'){
     if(!quoted&&!loose){const have=new Set(toks((e.goal||'')+' '+(e.project||'')+' '+(e.name||'')+' '+(e.workItems||[]).map(w=>w.subject).join(' ')+' '+comments)),t=toks(text);if(!t.length||t.filter(w=>!have.has(w)).length/t.length>0.6)return null;}
    }else if(k==='inProgress'){
     if(DONEWORD.test(text)||(!ids.length&&!quoted&&!loose))return null;
    }else{
     if(!ids.length&&!quoted&&!loose)return null;
     if(k==='learnings'&&!quoted&&!loose)return null;
    }
    const sc=score(k,text,ids.map(i=>wis.get(i)),quoted?quote:'',evidence,loose);
    return {text:text.slice(0,220),quote:quoted?quote.slice(0,200):'',refs:ids.slice(0,4),score:sc.n,basis:sc.basis};
   }).filter(Boolean).slice(0,cap[k]);n+=o[k].length;}
  const all=Object.keys(cap).flatMap(k=>o[k]).filter(x=>x&&x.score!=null);if(all.length)o.score=Math.round(all.reduce((a,x)=>a+x.score,0)/all.length);
  const hv=String(v.headline||'').replace(/\s+/g,' ').trim();
  if(hv&&hv.split(/\s+/).length<=40&&(hv.match(/\d+(?:[.,]\d+)*/g)||[]).every(t=>known.has(t)||t===AI_REL)&&(loose||supported(hv,evidence))&&!(CLAIM.test(hv)&&!CLAIM.test(evidence))){o.headline=hv.slice(0,260);n++;}
  if(!n)throw Error('Nothing could be confirmed from the work items and updates, so no summary is shown.');
  return o;
 }
 /** The part of the summary that needs no AI: progress facts, done and active work items by subject, and the newest engineer update as written. */
 function aiBase(e){
  const live=(e.workItems||[]).filter(w=>!isNever(w.status)),done=live.filter(doneWi),wip=live.filter(w=>!doneWi(w)&&isWip(w.status));
  const subj=w=>String(w.subject||'').replace(/^WS:\s*/i,'').replace(/\s+/g,' ').trim().slice(0,150),pg=e.progress;
  const line=w=>({text:subj(w),quote:'',refs:[String(w.id)],tool:1});
  const facts=[pg&&pg.total?`${pg.done} of ${pg.total} points done`:'',live.length?`${done.length} of ${live.length} work items done`:'',wip.length?`${wip.length} in progress`:''].filter(Boolean).join(' · ');
  const acc=done.slice(0,4).map(line);if(done.length>4)acc.push({text:`+${done.length-4} more done work items`,quote:'',refs:[]});
  const m=parseUpdates(e.comments||'',state&&state.asOf).months[0],eng=m?m.text.split('\n').map(l=>l.replace(/^[\s\-–—•*·]+/,'').trim()).filter(l=>l.length>=15).slice(0,3).map(l=>({text:l.slice(0,170),quote:'',refs:[]})):[];
  const gl=String(e.goal||e.project||'').replace(/\s+/g,' ').trim(),om=parseUpdates(e.comments||'',state&&state.asOf).outcome,pl=(gl?[{text:gl.length>200?gl.slice(0,197)+'…':gl,quote:'',refs:[]}]:[]);
  const left=[];
  return {facts,planned:pl,gapsBase:left,accomplishments:acc,inProgress:wip.slice(0,3).map(line),engineer:eng,engineerLabel:m?m.label:'',learnings:[],planForward:[]};
 }
 /** Base first, with the AI lines laid over it only where the AI confirmed something. */
 function aiView(e,sm){
  const b=aiBase(e);if(!sm)return {...b,ai:false};
  const has=k=>sm[k]&&sm[k].length;
  return {facts:b.facts,headline:sm.headline||'',planned:has('planned')?sm.planned:b.planned,gapsBase:b.gapsBase,accomplishments:has('accomplishments')?sm.accomplishments:b.accomplishments,inProgress:has('inProgress')?sm.inProgress:b.inProgress,engineer:has('accomplishments')?[]:b.engineer,engineerLabel:b.engineerLabel,learnings:sm.learnings||[],planForward:sm.planForward||[],ai:true,note:has('accomplishments')||has('inProgress')?'':sm.note};
 }
 /** The summary takes the room it needs; when it would run past the slide footer its text is scaled down in steps, and only then scrolls. */
 function aiFit(el){
  if(!el||el.hidden)return;el.style.fontSize='';el.style.maxHeight='';
  const sl=el.closest('.slide');if(!sl)return;const ft=sl.querySelector('.slide-footer'),limit=(ft?ft.offsetTop:sl.clientHeight)-24,top=()=>{let y=0;for(let n=el;n&&n!==sl;n=n.offsetParent)y+=n.offsetTop;return y;};
  const size=()=>{let px=13.5;el.style.fontSize=px+'px';const fits=()=>top()+el.scrollHeight<=limit;
   if(fits()){while(px<14.5&&(el.style.fontSize=(px+0.5)+'px',fits()))px+=0.5;el.style.fontSize=px+'px';} // spare room on the slide: grow the text to use it
   else while(!fits()&&px>10.5){px-=0.5;el.style.fontSize=px+'px';}
   return px;};
  // Achieved and Pending/Gaps sit side by side or one above the other, whichever lets the text be larger (side by side wins a tie: it reads best).
  const grid=el.querySelector('.aiu-grid');let px;
  if(grid){grid.dataset.l='side';const a=size();grid.dataset.l='stack';const b=size();grid.dataset.l=a>=b?'side':'stack';px=size();}else px=size();
  const room=limit-top();if(room>80&&el.scrollHeight>room)el.style.maxHeight=room+'px';
 }
 function aiRender(el,r,e){
  const sm=aiView(e,r&&r.summary),wis=new Map((e.workItems||[]).map(w=>[String(w.id),w]));
  const ref=x=>{const w=wis.get(String(x));return w&&w.url?`<a href="${esc(w.url)}" target="_blank" rel="noopener">${esc(x)}</a>`:esc(x);};
  const li=x=>{const it=typeof x==='string'?{text:x,refs:[]}:x,tip=it.tool?'Listed by the tool from GUS, not written by the AI':it.quote?'Engineer update: “'+it.quote+'”':'';return `<li${it.none?' class="aiu-none"':''}${tip?` title="${esc(tip)}"`:''}>${esc(noWid(it.text))}${it.tool?' <span class="aiu-tag tool">tool</span>':''}</li>`;};
  const gaps=[...(sm.inProgress||[]),...(sm.learnings||[])].slice(0,5),gapList=gaps.length?gaps:(sm.gapsBase||[]);
  const ach=sm.accomplishments&&sm.accomplishments.length?sm.accomplishments:[{text:r&&r.summary?'No completed work reported yet':r&&r.pending?'The AI summary is being prepared…':'No completed work items recorded',none:1,refs:[]}];
  const none={text:'None stated in the updates',none:1,refs:[]};
  const cols=[['Planned outcome',sm.planned],['Achieved',ach],['Pending / Gaps',gapList],['Next · '+AI_REL,sm.planForward]].map(([h,l])=>[h,l&&l.length?l:[none]]);
  if(cols.every(c=>c[1][0]===none||c[1][0].none)){const pg=e.progress,pct=pg&&pg.total?Math.round(pg.done/pg.total*100):pg&&pg.pct!=null?Math.round(pg.pct):null;return el.innerHTML=`<div class="aiu-msg">No engineer update, planned outcome or work item detail is available for this epic, so there is nothing to summarise.${pct!=null?` GUS shows it ${pct}% complete${e.health?` and ${esc(e.health)}`:''}.`:''} Add a monthly update in GUS and this tab fills in.</div>`;}
  const sx=r&&r.summary,kind=sx&&sx.fallback?'tool':sx&&sx.ai!==false&&sx&&sm.ai&&sx.filled?'mixed':sx&&sm.ai?'ai':r&&r.pending?'wait':'tool',badge=kind==='ai'?'<span class="aiu-flag ai" title="'+esc((sx.score!=null?'AI inference score '+sx.score+'% (average of the lines below). ':'')+'Written by the AI from the GUS work items and engineer updates')+'">✦ AI inferred'+(sx.score!=null?' · '+sx.score+'%':'')+(sx.loose?' · lightly checked':'')+'</span>':kind==='mixed'?'<span class="aiu-flag mix" title="Some lines are AI inferred; lines tagged tool are work item titles listed by the tool">✦ AI inferred + tool-listed</span>':kind==='wait'?'<span class="aiu-flag wait">AI is preparing this…</span>':'<span class="aiu-flag tool" title="No AI text is available for this epic yet; this list is built by the tool from GUS">⚙ Tool generated</span>';
  const when=r&&r.at&&!isNaN(Date.parse(r.at))?new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(new Date(r.at)):'';
  const card=([h,l],row)=>`<div class="aiu-c${row?' row':''}"><h4>${esc(h)}</h4><ul>${l.map(li).join('')}</ul></div>`;
  el.innerHTML=`<div class="aiu-stack">${card(cols[0],1)}<div class="aiu-grid" data-l="side">${card(cols[1])}${card(cols[2])}</div>${card(cols[3],1)}</div>`;{const tb=el.closest('[data-uwrap]')&&el.closest('[data-uwrap]').querySelector('.utabs');if(tb){let f=tb.querySelector('.utab-ai');if(!f){f=document.createElement('span');f.className='utab-ai aiu-flags';tb.appendChild(f);}f.innerHTML=badge+(when?`<span class="aiu-when" title="When this summary was generated">${kind==='tool'?'Listed':'Generated'} ${esc(when)}</span>`:'')+(state.api&&aiAvailable()&&(e.comments||(e.workItems||[]).length)?'<button type="button" class="aiu-rf" data-aiu-re title="Regenerate this summary from the latest GUS data">Refresh</button>':'');}}{const sl=el.closest('.slide'),ft=sl&&sl.querySelector('.slide-footer');if(ft){let f=ft.querySelector('.ft-ai');if(!f){f=document.createElement('span');f.className='ft-ai aiu-meta';ft.insertBefore(f,ft.querySelector('.pg'));}f.innerHTML=`<span>${esc(r&&r.summary&&sm.ai&&!r.summary.fallback&&!r.summary.filled?'AI-inferred from GUS work items and engineer updates'+(r.at?' · '+fmt(r.at):'')+'. No PR or deployment data is used.':r&&r.summary&&r.summary.fallback||r&&r.summary&&r.summary.filled?'Not AI-written: the AI lines could not be confirmed against GUS, so GUS work item titles are listed.'+(r.summary.note&&/AI result/.test(r.summary.note)?' ('+r.summary.note.split('AI result:')[1].trim()+')':'')+' Use Refresh to retry.':(r&&r.pending?'AI is condensing this in the background.':'Built from GUS work items and engineer updates only; no PR or deployment data is used.'))}</span>`;}}aiFit(el);
 }
 /** One quick request fetches every saved summary, so epics already in the shared cache show at once and nothing is regenerated. */
 const AIU={};/* kept for the whole session so reopening the deck never regenerates */
 let aiPre=null;
 /** The review page lists epics without their work items; they are read from GUS once per epic (kept for the session) so summaries can be inferred from them as well as from the engineer updates. */
 const WI=new Map();
 const applyWI=eps=>{for(const e of eps||[])if(e&&!(e.workItems||[]).length&&WI.has(e.gusId))e.workItems=WI.get(e.gusId);};
 async function hydrate(){
  if(!state||!state.api||state.mode!=='review')return;
  const todo=(state.epics||[]).filter(e=>e.gusId&&!(e.workItems||[]).length&&!WI.has(e.gusId));
  const worker=async()=>{for(let e;(e=todo.shift());){try{const r=await state.api('work-items',{epicId:e.gusId});WI.set(e.gusId,(r.items||[]).filter(w=>!w.parentId).map(w=>({id:w.number||w.id,subject:String(w.title||'').replace(/\s+/g,' ').trim(),status:w.status||'',assignee:w.assignee||'',days:0,url:''})).filter(w=>w.subject));}catch(_){/* summary falls back to the engineer updates */}}};
  await Promise.all([worker(),worker()]);applyWI(state.epics);
 }
 function aiPrefetch(){
  const cache=state.aiu||(state.aiu={});
  const items=(state.epics||[]).filter(e=>e.gusId&&(e.comments||(e.workItems||[]).length)&&!(cache[e.id]&&cache[e.id].fp===fpOf(e))).map(e=>({epicId:e.gusId,fingerprint:fpOf(e),key:e.id}));
  if(!state.api||!items.length)return aiPre=null;
  return aiPre=(async()=>{for(let i=0;i<items.length;i+=100){const part=items.slice(i,i+100),r=await state.api('epic-summary-get-many',{items:part.map(x=>({epicId:x.epicId,fingerprint:x.fingerprint}))});
   for(const x of part){const h=r&&r.found&&r.found[x.epicId];if(h&&h.summary)cache[x.key]={fp:x.fingerprint,summary:h.summary,at:h.generatedAt,saved:1};}}})().catch(()=>{});
 }
 const aiBusy=new Map();
 /** Every path (Present, Download, AI summary report) saves a summary to the shared store the same way, so all users reuse it; a summary whose save failed earlier is retried here, once more on a transient error. */
 async function aiSave(e,c){
  const id=e.gusId||'';if(!c||c.saved||!c.summary||c.summary.fallback||!id||!state.api)return;
  for(let i=0;i<2&&!c.saved;i++){try{await state.api('epic-summary-save',{epicId:id,fingerprint:c.fp,summary:c.summary});c.saved=1;}catch(_){/* retried once, then kept for this session */}}
 }
 /** The one routine that prepares every epic's summary (saved ones loaded, changed ones generated and saved); Present, Download and the report all run it. */
 async function aiAll(progress,onEach){
  await hydrate();aiPrefetch();if(aiPre)await aiPre;if(!aiAvailable())return;
  const queue=(state.epics||[]).filter(e=>e.gusId&&(e.comments||(e.workItems||[]).length)),tot=queue.length;let done=0;
  const worker=async()=>{for(let e;(e=queue.shift());){if(onEach&&onEach(e)===false)return;try{await aiResolve(e,false);}catch(_){/* that epic keeps the tool list */}done++;keepPlace();try{progress&&progress(done,tot);}catch(_){/* optional */}if(onEach)onEach(e,true);}};
  await Promise.all([worker(),worker()]);
 }
 /** The saved summary for an epic when its evidence is unchanged, else a new one (shared cache first). Returns null when nothing can be produced here. */
 async function aiResolve(e,force,say){
  const fp=fpOf(e),id=e.gusId||'',cache=state.aiu||(state.aiu={});
  if(!force&&cache[e.id]&&cache[e.id].fp===fp){await aiSave(e,cache[e.id]);return cache[e.id];}
  if(aiBusy.has(e.id))return aiBusy.get(e.id);
  const run=(async()=>{
   if(!force&&aiPre){try{await aiPre;}catch(_){/* generate instead */}if(cache[e.id]&&cache[e.id].fp===fp){await aiSave(e,cache[e.id]);return cache[e.id];}}
   if(!force&&state.api&&id&&!aiPre){try{const r=await state.api('epic-summary-get',{epicId:id,fingerprint:fp});if(r&&r.summary)return cache[e.id]={fp,summary:r.summary,at:r.generatedAt,saved:1};}catch(_){/* generate instead */}}
   if(!state.api||!aiAvailable())return null;
   say&&say('Summarising the updates and work items…');
   let why='';const ev=aiEvidence(e),out=await window.AppletAI.complete('release-summary',{message:'Summarise this epic for the executive review.\n\n'+ev,systemPromptOverride:AI_SYSTEM}),summary=aiMerge(e,(()=>{try{return aiParse(out,e,ev);}catch(_){try{const l=aiParse(out,e,ev,true);l.loose=1;return l;}catch(er){why=er&&er.message||'';return null;}}})());
   if(summary.fallback&&why)summary.note=(summary.note||'')+' AI result: '+why;
   cache[e.id]={fp,summary,at:new Date().toISOString()};
   await aiSave(e,cache[e.id]);
   return cache[e.id];
  })();
  aiBusy.set(e.id,run);try{return await run;}finally{aiBusy.delete(e.id);}
 }
 async function aiLoad(e,el,force){
  const cached=state.aiu&&state.aiu[e.id],fp=fpOf(e);
  if(!force&&cached&&(cached.fp===fp||(state.standalone&&cached.summary)))return aiRender(el,cached,e);
  aiRender(el,{pending:!!(e.comments||(e.workItems||[]).length)&&aiAvailable()&&!!state.api},e);
  if(!(e.comments||(e.workItems||[]).length)||!state.api)return;
  try{const r=await aiResolve(e,force);if(r&&el.isConnected)aiRender(el,r,e);}
  catch(_){aiRender(el,null,e);}
 }
 /** Opening the presentation prepares every epic's AI summary in the background, one after the other: saved ones load at once, only epics whose updates or work items changed are regenerated. */
 let aiRun=0;
 async function aiBackground(){
  const my=++aiRun;if(!state||!state.api||state.mode!=='review')return;
  await aiAll(null,(e,after)=>{
   if(my!==aiRun||(!state.headless&&!document.getElementById('dk')))return false;
   if(!after)return;
   const el=document.querySelector(`#dk [data-uwrap="${CSS_ESC(e.id)}"] [data-upanel=ai]`);
   if(el&&!el.hidden&&el.dataset.ready&&state.aiu&&state.aiu[e.id]&&state.aiu[e.id].fp===fpOf(e))aiRender(el,state.aiu[e.id],e);
  });
 }
 /** Called by the host as soon as its epics are loaded, before anyone clicks Present: saved summaries are fetched and changed epics generated, so the deck opens complete. */
 function prepare(data,api){
  if(document.getElementById('dk')||!data||!api||!(data.epics||[]).length)return;
  state=Object.assign({mode:'review',asOf:new Date().toISOString().slice(0,10)},data,{api,aiu:AIU,headless:true});applyWI(state.epics);
  return aiBackground();
 }
 const CSS_ESC=v=>String(v).replace(/["\\]/g,'\\$&');
 /** Tab clicks on the epic slides. The AI panel keeps the height of the GUS updates so nothing below it moves. */
 function wireTabs(st){
  st.addEventListener('click',ev=>{
   {const x=ev.target.closest('[data-ogx]');if(x){const sl=x.closest('.slide'),on=x.getAttribute('aria-pressed')!=='true';sl.querySelectorAll('details.ogw').forEach(d=>{d.open=on;});x.setAttribute('aria-pressed',String(on));x.textContent=on?'Collapse all workstreams':'Expand all workstreams';return;}}
   const t=ev.target.closest('[data-utab]'),re=ev.target.closest('[data-aiu-re]'),w=ev.target.closest('[data-uwrap]')||(re&&re.closest('.slide')&&re.closest('.slide').querySelector('[data-uwrap]'));if(!w)return;
   const e=state.epics.find(x=>String(x.id)===w.dataset.uwrap);if(!e)return;
   const ai=w.querySelector('[data-upanel=ai]'),gus=w.querySelector('[data-upanel=gus]');
   if(re)return aiLoad(e,ai,true);
   if(!t)return;const which=t.dataset.utab;
   
   w.querySelectorAll('[data-utab]').forEach(b=>{const on=b.dataset.utab===which;b.classList.toggle('on',on);b.setAttribute('aria-selected',String(on));});
   {const sl=w.closest('.slide');if(sl)sl.dataset.tab=which;}gus.hidden=which!=='gus';ai.hidden=which!=='ai';{const wp=w.querySelector('[data-upanel=ws]');if(wp)wp.hidden=which!=='ws';}if(which==='ai')aiFit(ai);
   if(which==='ai'&&!ai.dataset.ready){ai.dataset.ready='1';aiLoad(e,ai,false);}
  });
 }
 /** Re-reads the latest data through the host (state.refresh) and redraws in place: same slide, same view, and your notes and asks are kept. */
 async function refresh(btn){
  const note=document.getElementById('dk-rf');if(!state.refresh||btn.disabled)return;
  btn.disabled=true;btn.textContent='Refreshing…';if(note)note.textContent='';const hb=window.Hub&&Hub.busy?Hub.busy('Refreshing the deck from GUS…'):null;let bad=false;
  try{const nd=await state.refresh();
   if(nd&&nd.epics){const keep={mode:state.mode,edit:state.edit,notes:state.notes,asks:state.asks,api:state.api,refresh:state.refresh,onChange:state.onChange,standalone:state.standalone,prevOverflow:state.prevOverflow};
    const n=nd.epics.length,was=state.epics.length;
    Object.assign(state,nd,keep,{asOf:new Date().toISOString().slice(0,10)});applyWI(state.epics);
    paint();aiBackground();
    if(note)note.textContent='Updated '+new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})+(n!==was?` · ${n} epics`:'');}
   else if(note)note.textContent='Nothing to update';}
  catch(x){bad=true;if(note)note.textContent='Refresh failed: '+((x&&x.message)||'try again').slice(0,80);}
  finally{if(hb)hb(bad?'Deck refresh failed':'Deck refreshed',bad);btn.disabled=false;btn.textContent='Refresh';}
 }
 const FK=['health','owner','theme'],fval=(e,k)=>k==='health'?(e.health||'No status'):k==='owner'?(e.owner||'Unassigned'):(e.theme||'No theme');
 function filterActive(){const f=state&&state.flt;return !!f&&FK.some(k=>f[k]);}
 function view(){const f=state.flt||{};if(!filterActive())return state;const ep=state.epics.filter(e=>FK.every(k=>!f[k]||fval(e,k)===f[k]));if(!ep.length){state.flt={health:'',owner:'',theme:''};return state;}return Object.assign({},state,{epics:ep});}
 function setFilter(k,v){const f=state.flt=Object.assign({health:'',owner:'',theme:''},state.flt,{[k]:v});
  if(filterActive()&&!state.epics.some(e=>FK.every(x=>!f[x]||fval(e,x)===f[x]))){f[k]='';}
  cur=0;paint();}
 function clearFilters(){state.flt={health:'',owner:'',theme:''};cur=0;paint();}
 function toggleFilter(force){const p=document.getElementById('dk-flt'),b=document.getElementById('dk-fbtn');if(!p)return;const on=force!=null?force:p.hidden;p.hidden=!on;b.classList.toggle('on',on);b.setAttribute('aria-expanded',String(on));}
 /** Option lists narrow to what the other filters still allow, so a combination can never match nothing. */
 function syncFilterUi(){const p=document.getElementById('dk-flt');if(!p)return;const f=state.flt||{},open=!p.hidden,names={health:'Status',owner:'Owner',theme:'Theme'};
  p.innerHTML=FK.map(k=>{const pool=state.epics.filter(e=>FK.every(x=>x===k||!f[x]||fval(e,x)===f[x]));const vals=[...new Set(pool.map(e=>fval(e,k)))].sort();if(f[k]&&!vals.includes(f[k]))vals.push(f[k]);
   return `<label>${names[k]}<select data-f="${k}"><option value="">All</option>${vals.map(v=>`<option value="${esc(v)}"${f[k]===v?' selected':''}>${esc(v)}</option>`).join('')}</select></label>`;}).join('')+`<small>${filterActive()?`Showing ${view().epics.length} of ${state.epics.length} epics. `:''}Esc clears filters.</small>`;
  p.hidden=!open;const n=FK.filter(k=>f[k]).length,c=document.getElementById('dk-fcnt'),x=document.getElementById('dk-fclr');c.hidden=!n;c.textContent=n;x.hidden=!n;}
 function paint(){const st=document.querySelector('#dk .dk-stage'),b=build(view());st.innerHTML=b.html;slides=[...st.querySelectorAll('.slide')];
  slides.forEach(fitText);
  slides.forEach((s,i)=>{const pg=s.querySelector('.pg');if(pg)pg.textContent=`${i+1} / ${slides.length}`;});
  st.querySelectorAll('[data-goto]').forEach(r=>r.addEventListener('click',()=>go(Number(r.dataset.goto))));
  {const gb=document.getElementById('dk-grp');if(gb)gb.classList.toggle('on',state.group==='outcome');}
  document.querySelectorAll('#dk [data-mode]').forEach(x=>x.classList.toggle('on',x.dataset.mode===(state.mode==='review'?'review':'planning')));
  syncFilterUi();slides.forEach(s=>s.style.transition='none');fit();go(cur);requestAnimationFrame(()=>requestAnimationFrame(()=>slides.forEach(s=>s.style.transition='')));}
 function close(){aiRun++;const d=document.getElementById('dk');if(d)d.remove();const s=document.getElementById('dk-css');if(s)s.remove();
  removeEventListener('keydown',onKey,true);removeEventListener('resize',onResize);if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});document.body.style.overflow=state&&state.prevOverflow||'';}
 /** Tells the host (planner or review page) that notes or asks changed so it can save them. */
 function changed(){if(typeof state.onChange==='function')state.onChange({notes:state.notes||{},asks:(state.asks||[]).filter(a=>String(a.q).trim())});}
 function open(data,opts){
  close();state=Object.assign({mode:'planning',gusUrl:'https://gus.lightning.force.com/lightning/r/',asOf:new Date().toISOString().slice(0,10)},data,opts||{});state.prevOverflow=document.body.style.overflow;applyWI(state.epics);
  const st=document.createElement('style');st.id='dk-css';st.textContent=CSS;document.head.appendChild(st);
  const d=document.createElement('div');d.id='dk';d.setAttribute('data-nocf','');d.setAttribute('role','dialog');d.setAttribute('aria-label','Epic review presentation');
  d.innerHTML=(state.standalone?'':'')+'<div class="dk-prog" id="dk-prog"></div><div class="dk-stage"></div><div class="dk-flt" id="dk-flt" hidden></div><div class="dk-bar"><button type="button" data-a="prev" title="Previous (←)" aria-label="Previous slide">◀</button><span id="dk-count"></span><button type="button" data-a="next" title="Next (→)" aria-label="Next slide">▶</button><button type="button" data-a="home" title="Go to the first slide (Home)">⌂ Home</button><button type="button" data-a="index" title="Go to the epic list">☰ Epics</button><button type="button" data-a="filter" id="dk-fbtn" title="Show only some epics: by status, owner or theme" aria-expanded="false">⏷ Filter<span class="cnt" id="dk-fcnt" hidden></span></button><button type="button" data-a="clearf" id="dk-fclr" title="Clear all filters (Esc)" hidden>✕ Clear filters</button><button type="button" data-mode="planning" title="Planning view">Planning</button><button type="button" data-mode="review" title="Monthly review view: progress and risks">Monthly review</button><button type="button" data-group="outcome" id="dk-grp" title="Group the epics by outcome, each with its SMART goals">Group by outcome</button>'+(state.standalone?'':'<button type="button" data-a="edit" title="Add presenter notes and asks">Edit notes</button>')+'<button type="button" data-a="print" title="Print or save as PDF">Print</button>'+(state.standalone?'':'<button type="button" data-a="save" title="Download this deck as an HTML file">Download</button>')+(!state.standalone&&state.refresh?'<button type="button" data-a="refresh" title="Re-read the latest data from GUS">Refresh</button><span id="dk-rf" class="dk-rf" role="status"></span>':'')+(!state.standalone&&state.api?'<button type="button" data-a="share" title="Post a summary to Slack (you pick the channel)">Share to Slack</button>':'')+'<button type="button" data-a="full" title="Fullscreen (F)" aria-label="Fullscreen">⛶</button>'+(state.standalone?'':'<button type="button" data-a="close" title="Close (Esc)" aria-label="Close presentation">✕</button>')+'</div>';
  if(state.aiu&&state.aiu!==AIU)Object.assign(AIU,state.aiu);state.aiu=AIU;document.body.appendChild(d);document.body.style.overflow='hidden';cur=0;wireTabs(d.querySelector('.dk-stage'));
  d.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const a=b.dataset.a;
   if(a==='home')go(0);else if(a==='index')go(2);else if(a==='filter')toggleFilter();else if(a==='clearf')clearFilters();else if(a==='prev')go(cur-1);else if(a==='next')go(cur+1);else if(a==='close')close();else if(a==='edit'){state.edit=!state.edit;b.classList.toggle('on',state.edit);paint();}else if(a==='print')print();else if(a==='share')share();else if(a==='refresh')refresh(b);else if(b.dataset.askAdd){state.asks.push({type:'Ask',q:'',d:'',who:''});changed();paint();}else if(b.dataset.askDel!=null){state.asks.splice(Number(b.dataset.askDel),1);changed();paint();}else if(a==='save'){b.disabled=true;download(state).catch(err=>alert(err.message)).finally(()=>b.disabled=false);}
   else if(a==='full')fsToggle(d);
   else if(b.dataset.group){state.group=state.group==='outcome'?'':'outcome';cur=0;paint();}
   else if(b.dataset.mode){state.mode=b.dataset.mode;paint();}});
  d.addEventListener('input',e=>{const t=e.target;if(t.dataset.note!=null){(state.notes||(state.notes={}))[t.dataset.note]=t.value;changed();}else if(t.dataset.ask!=null){state.asks[Number(t.dataset.ask)][t.dataset.k]=t.value;changed();}});
  d.addEventListener('change',e=>{const t=e.target;if(t.dataset.f){setFilter(t.dataset.f,t.value);return;}if(t.dataset.ask!=null&&t.dataset.k==='type'){paint();}});
  onKey=e=>{if(e.key==='Escape'&&filterActive()){e.preventDefault();e.stopImmediatePropagation();clearFilters();return;}if(e.target&&!(/^Arrow(Left|Right)$/.test(e.key)&&e.target.closest&&e.target.closest('[data-utab],[data-aiu-re]'))&&(/INPUT|TEXTAREA|SELECT|BUTTON/.test(e.target.tagName)||(e.target.closest&&e.target.closest('.dk-share')))){if(e.key==='Escape'&&e.target.closest&&e.target.closest('#dk')){e.stopImmediatePropagation();if(e.target.closest('.dk-share')){const sh=e.target.closest('.dk-share');sh.remove();}else if(e.target.blur)e.target.blur();}return;}const k=e.key;
   if(['ArrowRight','PageDown',' ','Enter'].includes(k)){e.preventDefault();e.stopImmediatePropagation();go(cur+1);}
   else if(['ArrowLeft','PageUp','Backspace'].includes(k)){e.preventDefault();e.stopImmediatePropagation();go(cur-1);}
   else if(k==='Home')go(0);else if(k==='End')go(slides.length-1);
   else if(k==='Escape'){if(!document.fullscreenElement&&!state.standalone){e.preventDefault();e.stopImmediatePropagation();close();}}
   else if(k.toLowerCase()==='f')fsToggle(d);};
  onResize=fit;addEventListener('keydown',onKey,true);addEventListener('resize',onResize);paint();aiBackground();
 }
 /** Plain-text Slack summary of the deck: health counts, one line per epic, and the asks. */
 function summaryText(D){
  const E=D.epics||[],cnt={g:0,a:0,r:0,n:0};E.forEach(e=>cnt[tone(e.health)||'n']++);
  const dot={g:':large_green_circle:',a:':large_yellow_circle:',r:':red_circle:',n:':white_circle:'};
  const L=[`*${D.team} — ${D.release}* ${D.mode==='review'?'monthly review':'epic review'} (${D.asOf})`,`${E.length} epics: ${cnt.g} on track, ${cnt.a} watch, ${cnt.r} at risk${cnt.n?`, ${cnt.n} not set`:''}`,''];
  E.slice(0,40).forEach(e=>{const pr=e.progress&&e.progress.pct!=null?` — ${Math.round(e.progress.pct)}%`:'',lk=e.gusId?`[${String(e.name).replace(/[\[\]]/g,'')}](${D.gusUrl}ADM_Epic__c/${e.gusId}/view)`:String(e.name);
   L.push(`${dot[tone(e.health)||'n']} ${lk}${e.owner?' ('+e.owner+')':''}${pr}`);});
  if(E.length>40)L.push(`…and ${E.length-40} more`);
  const asks=(D.asks||[]).filter(x=>x.q);
  if(asks.length){L.push('','*Asks & decisions*');asks.forEach(x=>L.push(`• ${x.type||'Ask'}: ${x.q}${x.who?' — '+x.who:''}`));}
  return L.join('\n').slice(0,3900);
 }
 /** Share to Slack: the channel is chosen in this dialog on every use (a configured team channel or a pasted link/ID) and the post only happens on the explicit Post click. */
 async function share(){
  const api=state.api;if(!api)return;
  const dk=document.getElementById('dk');if(!dk||dk.querySelector('.dk-share'))return;
  const o=document.createElement('div');o.className='dk-share';o.innerHTML='<div class="dk-sh-box" role="dialog" aria-label="Share to Slack"><h3>Share to Slack</h3><label>Channel<select id="dk-sh-ch"><option value="">Loading channels…</option></select></label><label id="dk-sh-oth" hidden>Channel link or ID<input id="dk-sh-in" placeholder="https://…/archives/C0123ABCD"></label><label>Message<textarea id="dk-sh-tx" rows="10"></textarea></label><p class="dk-sh-note">The summary is posted through GUS MIYO, which must be invited to the channel. The HTML file itself is not attached; use Download to share it.</p><p id="dk-sh-err" class="dk-sh-err" role="alert"></p><div class="dk-sh-act"><button type="button" data-sh="cancel">Cancel</button><button type="button" data-sh="send" class="on" disabled>Post</button></div></div>';
  dk.appendChild(o);
  const $=i=>o.querySelector('#'+i),sel=$('dk-sh-ch'),oth=$('dk-sh-oth'),inp=$('dk-sh-in'),tx=$('dk-sh-tx'),err=$('dk-sh-err'),send=o.querySelector('[data-sh=send]');
  tx.value=summaryText(state);
  const label=()=>sel.value==='__other'?'the pasted channel':(sel.selectedOptions[0]||{}).textContent||'';
  const upd=()=>{oth.hidden=sel.value!=='__other';send.disabled=!(sel.value&&(sel.value!=='__other'||inp.value.trim())&&tx.value.trim());send.textContent=sel.value?'Post to '+(sel.value==='__other'?'channel':(sel.selectedOptions[0].dataset.nm||'channel')):'Post';};
  sel.onchange=upd;inp.oninput=upd;tx.oninput=upd;
  o.addEventListener('click',async e=>{const b=e.target.closest('[data-sh]');if(!b){if(e.target===o)o.remove();return;}
   if(b.dataset.sh==='cancel')return o.remove();
   if(!confirm('Post this summary to '+label()+'?'))return;
   send.disabled=true;err.textContent='';
   try{const body={text:tx.value};if(sel.value==='__other')body.channel=inp.value.trim();else body.teamId=sel.value;
    const r=await api('deck-slack-send',body);o.remove();if(window.toast)window.toast('Posted to '+(r.channel||'Slack'),false);}
   catch(x){err.textContent=(x&&x.message)||'Could not post.';upd();}});
  try{const r=await api('slack-channels'),T=(r.teams||[]).filter(t=>t.channel);
   sel.innerHTML='<option value="">Choose a channel…</option>'+T.map(t=>`<option value="${esc(t.teamId)}" data-nm="${esc(t.channel.name||t.channel.id)}">${esc((t.channel.name||t.channel.id)+' ('+t.name+')')}</option>`).join('')+'<option value="__other">Another channel (paste link or ID)…</option>';}
  catch(x){sel.innerHTML='<option value="">Choose a channel…</option><option value="__other">Another channel (paste link or ID)…</option>';}
  upd();sel.focus();
 }
 /** Saves the deck as one self-contained HTML file: the same template, with this data filled in. It opens offline with no ReleaseIQ session. */
/** Saves a file without ever navigating: an octet-stream blob is always downloaded (never opened or rendered as a page), and the click never reaches the hub's handlers. */
 function keepPlace(){let h=location.hash;try{const o=JSON.parse(sessionStorage.getItem('cfsReturn')||'null');if(o&&Date.now()-o.t<180000&&o.h&&/^#\/[a-z]/.test(o.h))h=o.h;}catch(_){/* first call keeps the address it started from */}const v=JSON.stringify({h,t:Date.now()});for(const st of ['sessionStorage','localStorage']){try{window[st].setItem('cfsReturn',v);}catch(_){/* storage may be unavailable */}}}
 function saveFile(name,text){
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:'application/octet-stream'}));a.download=name;a.rel='noopener';a.style.display='none';a.addEventListener('click',ev=>ev.stopPropagation());
  keepPlace();
  const H=window.Hub,page=H&&H.current,hash=location.hash;
  document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},1500);
  // if anything in the host sends the hub to another page while the file is being saved, put the user back on the page they were on
  if(H&&page&&typeof H.go==='function'){let n=0;const t=setInterval(()=>{if(++n>40)return clearInterval(t);if(H.current&&H.current!==page){clearInterval(t);H.go(page,{silent:true});try{history.replaceState(null,'',hash);}catch(_){/* keep the address */}}},150);}
  setTimeout(()=>{for(const st of ['sessionStorage','localStorage']){try{window[st].removeItem('cfsReturn');}catch(_){/* optional */}}},12000);
  return name;
 }
 /** The grouped report: every epic in one table (a row each) with its metadata and the four AI quadrants, as one standalone page. */
 const GEMINI_PROMPTS=[
  ['Rewrite as email / Slack','Rewrite these {release} executive updates into a concise, copy-pasteable email or Slack update tailored for senior engineering leadership.'],
  ['Generate executive updates','Generate executive updates for {release} ({team}) from the epic information below: a two-line headline, then one short bullet per epic covering what was planned, what is achieved, and what is next.'],
  ['Risks and asks','From the {release} epic updates below, list only the epics that are At Risk, Blocked or On Hold. For each give the risk in one sentence, the dependency or owner, and the specific ask or decision needed from leadership.'],
  ['RAG status table','Turn the {release} epic updates below into a table with the columns Epic, Owner, RAG status, Progress, Key outcome and Next step. Keep each cell under 15 words.'],
  ['One-slide summary','Summarise {release} for a single leadership slide: a headline, three to five highlights, the top risks, and the next milestones. Keep it under 120 words.'],
  ['Short Slack post','Write a Slack post of at most 100 words announcing the {release} status for {team}. Lead with the overall health, mention the two most important wins and the one biggest risk, and finish with a single clear call to action.'],
  ['Plan forward','Using the {release} epic updates below, write the plan-forward section for the next review: what each team commits to next, which dependencies could slip it, and what would signal early that it is slipping.'],
  ['Leadership Q&A prep','Based on the {release} epic updates below, list the ten questions senior engineering leadership is most likely to ask in the review, each with a short answer drawn only from the information provided and a note where the information is missing.']
];
 const GEMINI_RULES='\n\nRules: use only the facts provided below; do not infer, assume or invent anything. "Closed" does not mean released; say something is deployed only if it is stated. Write in third person, present tense, as a TPM status update. If something is unknown, say so.';

 /** Runs inside the downloaded report: the Gemini prompts dialog and "Copy summaries", using the epic facts embedded in the page. */
 const GP_SCRIPT=`(function(){var D=__DATA__,fill=function(t){return t.replace(/\\{release\\}/g,D.release||"the release").replace(/\\{team\\}/g,D.team||"the team")},E=function(s){return String(s).replace(/[&<>"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]})};
function copy(t,b,l){function ok(){b.textContent="Copied ✓";setTimeout(function(){b.textContent=l},1800)}function fb(){var a=document.createElement("textarea");a.value=t;a.style.cssText="position:fixed;opacity:0";document.body.appendChild(a);a.select();try{document.execCommand("copy");ok()}catch(e){b.textContent="Copy failed"}a.remove()}if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(t).then(ok,fb);else fb()}
document.getElementById("cps").onclick=function(){copy(D.team+" — "+D.release+" epic summaries\\n\\n"+D.facts,this,"Copy summaries")};
document.getElementById("gp").onclick=function(){var d=document.createElement("dialog");d.setAttribute("aria-label","Gemini prompts for leadership updates");
d.innerHTML='<div class="gh"><h3>Gemini prompts for leadership updates</h3><button type="button" data-x aria-label="Close">✕</button></div><p>Copy a prompt, then paste it into Gemini. Tick the box to append every epic and its AI summary so Gemini has the facts.</p><label><input type="checkbox" data-inc checked> Include the epics in this report</label><div class="gl">'+D.prompts.map(function(p,i){return'<div class="gc"><div><b>'+E(p[0])+'</b><button type="button" data-c="'+i+'">Copy</button></div><span>'+E(fill(p[1]))+'</span></div>'}).join("")+'</div><a href="https://gemini.google.com/app" target="_blank" rel="noopener">Open Gemini ↗</a>';
document.body.appendChild(d);d.addEventListener("click",function(e){if(e.target===d||e.target.closest("[data-x]")){d.close();d.remove();return}var b=e.target.closest("[data-c]");if(!b)return;copy(fill(D.prompts[+b.dataset.c][1])+D.rules+(d.querySelector("[data-inc]").checked?"\\n\\nEpics:\\n"+D.facts:""),b,"Copy")});d.addEventListener("close",function(){d.remove()});d.showModal()}})()`;
 function aiTablePage(d,aiu,fonts){
  const li=x=>{const it=typeof x==='string'?{text:x}:x;return `<li>${esc(noWid(it.text))}${it.tool?' <i class="t">tool</i>':''}</li>`;};
  const col=l=>`<ul>${(l&&l.length?l:[{text:'None stated in the updates'}]).map(li).join('')}</ul>`;
  const HC={'On Track':'#0b7a53','Watch':'#b45f06','At Risk':'#c0392b'};
  const facts=[];
  const rows=(d.epics||[]).map((e,i)=>{
   const c=aiu[e.id]||null,sm=aiView(e,c&&c.summary),gaps=[...(sm.inProgress||[]),...(sm.learnings||[])].slice(0,5),pg=e.progress,pct=pg&&pg.pct!=null?Math.round(pg.pct):null,hc=HC[e.health]||'#667085';
   const ach=sm.accomplishments&&sm.accomplishments.length?sm.accomplishments:[{text:'No completed work reported yet'}];
   const kind=!c||!c.summary||c.summary.fallback?'Tool-listed':'AI inferred'+(c.summary.score!=null?' · '+c.summary.score+'%':'');
   const when=c&&c.at&&!isNaN(Date.parse(c.at))?new Intl.DateTimeFormat('en',{dateStyle:'medium',timeStyle:'short'}).format(new Date(c.at)):'';
   const meta=[['Measure / project',e.project],['V2MOM method (HRP)',e.hrp],['Owner',e.owner],['Quality Lead (reviewer)',e.qualityLead],['Priority',e.priority!==''&&e.priority!=null?'P'+e.priority:''],['Planned end',e.end?fmt(e.end):''],['Progress',pct!=null?pct+'%':'']].filter(m=>m[1]).map(m=>`<div><small>${esc(m[0])}</small> ${esc(m[1])}</div>`).join('');
   const L=l=>(l&&l.length?l:[{text:'None stated'}]).map(x=>noWid(typeof x==='string'?x:x.text)).join('; ');
   facts.push(`${i+1}. ${e.name} | Health: ${e.health||'not set'} | Owner: ${e.owner||'n/a'}${pct!=null?' | Progress: '+pct+'%':''}${e.project?' | Measure: '+e.project:''}\n   Planned outcome: ${e.goal?String(e.goal).slice(0,300):L(sm.planned)}\n   Achieved: ${L(ach)}\n   Gaps: ${L(gaps.length?gaps:sm.gapsBase)}\n   Next: ${L(sm.planForward)}`);
   const url=e.gusId?`${d.gusUrl||'https://gus.lightning.force.com/lightning/r/'}ADM_Epic__c/${e.gusId}/view`:'';
   return `<tr><td class="n">${i+1}</td><td class="e"><b>${url?`<a href="${esc(url)}" target="_blank" rel="noopener">${esc(e.name)}</a>`:esc(e.name)}</b><span class="h" style="background:${hc}">${esc(e.health||'Not set')}</span>${meta}<div class="k">${esc(kind)}${when?'<br>'+esc(when):''}</div></td><td>${e.goal?`<p class="g">${esc(String(e.goal).slice(0,300))}</p>`:''}${col(sm.planned)}</td><td>${col(ach)}</td><td>${col(gaps.length?gaps:sm.gapsBase)}</td><td>${col(sm.planForward)}</td></tr>`;
  }).join('');
  const gpData=JSON.stringify({prompts:GEMINI_PROMPTS,rules:GEMINI_RULES,release:d.release,team:d.team,facts:facts.join('\n')}).replace(/</g,'\\u003c'),gpScript=GP_SCRIPT.replace('__DATA__',()=>gpData);
  return '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(d.team+' — '+d.release+' AI summary report')+'</title><style>'+(fonts||'')+'*{font-family:\'Salesforce Sans\',sans-serif!important}body{margin:0;font-size:14px;line-height:1.4;color:#1b2430;background:#f4f6f9}header{padding:18px 24px;background:#032d60;color:#fff}h1{margin:0;font-size:20px}header p{margin:4px 0 0;opacity:.8;font-size:12.5px}main{padding:16px 24px 32px;overflow-x:auto}table{border-collapse:collapse;width:100%;min-width:1100px;background:#fff;box-shadow:0 1px 3px #0002}th{position:sticky;top:0;background:#e8edf3;text-align:left;font-size:12px;text-transform:uppercase;letter-spacing:.6px;padding:8px 10px}td{vertical-align:top;padding:10px;border-top:1px solid #dde3ea}td.n{color:#667085;width:28px}td.e{width:230px}tr.f th{top:33px;padding:4px 6px;background:#f1f4f8}tr.f input{width:100%;box-sizing:border-box;padding:4px 6px;border:1px solid #c9d2dd;border-radius:4px;font-size:12px;text-transform:none;letter-spacing:0}header button{border:1px solid #fff8;background:transparent;color:#fff;border-radius:4px;padding:1px 8px;cursor:pointer;font-size:12px}#none{padding:14px;color:#667085}dialog{border:1px solid #c9d2dd;border-radius:10px;padding:16px 18px;width:min(640px,92vw);max-height:80vh;overflow:auto}.gh{display:flex;justify-content:space-between;align-items:center}.gh h3{margin:0}dialog p{color:#667085;margin:6px 0 10px}.gc{border:1px solid #e1e5ea;border-radius:8px;padding:8px 10px;margin:8px 0}.gc div{display:flex;justify-content:space-between;align-items:center;gap:8px}.gc span{display:block;color:#475467;font-size:13px;margin-top:4px}dialog button{border:1px solid #c9d2dd;background:#fff;border-radius:4px;padding:2px 10px;cursor:pointer;font-size:12px}tr[hidden]{display:none}td ul{margin:0;padding-left:16px}td li{margin:0 0 4px}small{color:#667085;font-size:10.5px;text-transform:uppercase;letter-spacing:.5px}td.e div{font-size:12.5px;margin-top:3px}.h{display:inline-block;margin:6px 0 2px;padding:1px 8px;border-radius:10px;color:#fff;font-size:11.5px}.k{color:#667085}.g{margin:0 0 6px;font-size:12.5px;color:#475467;border-left:3px solid #c9d2dd;padding-left:8px}i.t{font-size:10px;color:#667085;border:1px solid #c9d2dd;border-radius:3px;padding:0 3px}a{color:#0b5cab}@media print{header{background:#fff;color:#000}th{position:static}}</style></head><body><header><h1>'+esc(d.team)+' — '+esc(d.release)+' AI summary report</h1><p>'+(d.epics||[]).length+' epics · generated '+esc(new Date().toISOString().slice(0,10))+' · AI inferred from GUS work items and engineer updates; “tool” lines are listed from GUS, not written by the AI · <span id="cnt"></span> · <button type="button" id="clr">Clear filters</button> <button type="button" id="gp" title="Gemini prompts for leadership updates" aria-label="Gemini prompts for leadership updates" aria-haspopup="dialog" style="font-size:15px;padding:0 8px">✦</button> <button type="button" id="cps" title="Copy every epic and its AI summary as text">Copy summaries</button></p></header><main><table><thead><tr><th>#</th><th>Epic</th><th>Planned outcome</th><th>Achieved</th><th>Gaps</th><th>Next · '+esc(AI_REL)+'</th></tr><tr class="f"><th></th>'+['Filter epic, owner, measure…','Filter planned outcome…','Filter achieved…','Filter gaps…','Filter next…'].map((t,i)=>'<th><input type="search" data-c="'+(i+1)+'" placeholder="'+t+'" aria-label="'+t+'"></th>').join('')+'</tr></thead><tbody>'+rows+'</tbody></table><p id="none" hidden>No epics match the filters.</p></main><script>(function(){var ins=[].slice.call(document.querySelectorAll("thead input")),rs=[].slice.call(document.querySelectorAll("tbody tr")),cnt=document.getElementById("cnt");function go(){var q=ins.map(function(i){return i.value.trim().toLowerCase()}),n=0;rs.forEach(function(r){var ok=q.every(function(v,i){return!v||r.cells[i+1].textContent.toLowerCase().indexOf(v)>=0});r.hidden=!ok;if(ok)n++});cnt.textContent=n+" of "+rs.length+" epics";document.getElementById("none").hidden=n>0}ins.forEach(function(i){i.addEventListener("input",go)});document.getElementById("clr").onclick=function(){ins.forEach(function(i){i.value=""});go()};go()})()</script><script>'+gpScript+'</script></body></html>';
 }
 async function download(data,opts){
  if(data&&data.flt){data=Object.assign({},data);delete data.flt;}
  let src='';try{src=SRC?await (await fetch(SRC)).text():'';}catch(_){}
  if(!src)throw new Error('The presentation template could not be loaded.');
  const d=Object.assign({mode:'planning'},data,opts||{},{edit:false,onChange:undefined,prevOverflow:undefined});
  // The file carries every epic's AI summary: read the work items and make any missing summary first (as the open deck does), then store each under the fingerprint of the epic as embedded.
  const api=(opts&&opts.api)||(data&&data.api)||(state&&state.api);
  if(d.mode==='review'&&api){
   const prev=state;state=Object.assign({mode:'review',asOf:d.asOf||new Date().toISOString().slice(0,10)},d,{api,aiu:AIU,headless:true});
   try{await aiAll(d.progress);
   }catch(_){/* the file is still written */}
   d.epics=state.epics;state=prev;
  }
  applyWI(d.epics);
  const aiu={};for(const e of d.epics||[]){const c=(AIU[e.id]||(state&&state.aiu&&state.aiu[e.id])||(data&&data.aiu&&data.aiu[e.id]));if(c&&c.summary)aiu[e.id]={...c,fp:fpOf(e)};}
  d.aiu=aiu;
  if(d.aiReport==='table'){
   const prev3=state;state=Object.assign({mode:'review',api:null,aiu,standalone:true},d);let fonts='';try{const b64=async f=>{const r=await fetch(new URL(f,document.baseURI).href);if(!r.ok)throw 0;const u=new Uint8Array(await r.arrayBuffer());let t='';for(let i=0;i<u.length;i+=8192)t+=String.fromCharCode.apply(null,u.subarray(i,i+8192));return btoa(t);};
    fonts=`@font-face{font-family:'Salesforce Sans';src:url(data:font/woff;base64,${await b64('SalesforceSans-Regular.woff')}) format('woff');font-weight:400 600}@font-face{font-family:'Salesforce Sans';src:url(data:font/woff;base64,${await b64('SalesforceSans-Bold.woff')}) format('woff');font-weight:700 900}`;}catch(_){/* the file then uses a Salesforce Sans already installed on the reader's machine */}
   let page;try{page=aiTablePage(d,aiu,fonts);}finally{state=prev3;}
   return saveFile((d.team+'-'+d.release+'-ai-summary-table').replace(/[^A-Za-z0-9]+/g,'-').replace(/^-|-$/g,'').toLowerCase()+'.html',page);
  }
  if(d.aiReport){ // render each epic's four quadrants once, so the single-page file needs no AI or GUS access
   const prev2=state;state=Object.assign({mode:'review',api:null,aiu,standalone:true},d);
   try{for(const e of d.epics||[]){const box=document.createElement('div');aiRender(box,aiu[e.id]||null,e);e.aiHtml=box.innerHTML;}}finally{state=prev2;}
  }
  delete d.api;delete d.refresh;delete d.progress;
  const json=JSON.stringify(d).replace(/</g,'\\u003c');
  const html='<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(d.team+' — '+d.release+' epic review')+'</title></head><body style="margin:0;background:#1b1f24"><script>'+src.replace(/<\/script/gi,'<\\/script')+'<\/script><script>EpicDeck.open('+json+',{standalone:true});<\/script></body></html>';
  const name=(d.team+'-'+d.release+'-'+(d.aiReport?'ai-summary-report':d.mode==='review'?'monthly-review':'epic-review')).replace(/[^A-Za-z0-9]+/g,'-').replace(/^-|-$/g,'').toLowerCase()+'.html';
  return saveFile(name,html);
 }
 root.EpicDeck={open,close,download,keepPlace,aiTablePage,build,flagsFor,summaryText,parseUpdates,aiParse,aiFallback,aiMerge,aiBase,aiView,prepare};
})(typeof window!=='undefined'?window:globalThis);
