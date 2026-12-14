/* Executive Slides, format V2 "Executive review": the layout of the executive review HTML deck the user supplied (title slide with agenda,
 * accomplishment cards per team, dark "recent issue" slides, priorities with a flagship card), authored on a 1600 x 900 design grid.
 * Only the layout and styling are reproduced here; every word on the slides comes from GUS / the planner or from what the user types.
 *   window.XS_V2_INIT(ctx) -> {css, slideHtml(s,i,deck,ro), draft(teams, notes, note), exportHtml(deck)}
 * Slide kinds (backend/exec-slides.js cleanDeck keeps exactly these fields):
 *   x2title  {kicker,title,subtitle,agenda:[],meta}
 *   x2cards  {teamId,title,subtitle,cards:[{tone:blue|green|orange|red|flag,icon,title,tag,statV,statL,body(html)}]}
 *   x2issue  {kicker,headline,steps:[{e,h,p}],fix(html),next(html),lesson(html)}
 * AI drafts use only the supplied evidence; a stat is kept only when its numbers appear in that evidence. Without AI the draft is built
 * from the same evidence (no invented numbers). */
(function(){
'use strict';
const U=s=>s.replace(/(-?\d*\.?\d+)U\b/g,'calc($1*var(--u))');
/* Every colour carries !important: lite.css forces #000 on text elements (body :where(div,span,...)). */
const CSS=U(`
html body .xs-slide.x2{background:#fff;border-radius:6px}
html body .x2-in{position:absolute;inset:0;--u:calc(100cqw/1600);display:flex;flex-direction:column;padding:52U 72U 0;background:#fff;color:#181818;font-family:"SF Sans","Salesforce Sans",-apple-system,"Helvetica Neue",Arial,sans-serif;overflow:hidden;line-height:1.25;text-align:left}
html body .x2-in *{color:inherit!important;box-sizing:border-box}
html body .x2-in .xs-ed,html body .x2-in .xs-ed1{outline:none;min-width:12U}
html body .x2-in .xs-ed1:empty::before{content:attr(data-ph);opacity:.45}
html body .x2-logo{object-fit:contain;position:absolute;right:64U;top:58U;width:92U;height:64U}
html body .x2-in h1{margin:0;font-size:50U;font-weight:700;color:#032D60!important;line-height:1.1;letter-spacing:-.01em;max-width:1300U}
html body .x2-sub{font-size:25U;font-weight:700;color:#014486!important;margin-top:8U}
html body .x2-body{flex:1;margin-top:30U;min-height:0;padding-bottom:6U;display:flex}
html body .x2-use-t{position:absolute;left:0;right:0;bottom:28U;color:#9FB3CC!important;text-align:center}html body .x2-use{font-size:10U;opacity:.75;text-align:center;flex:1}html body .x2-foot{height:48U;flex:0 0 48U;display:flex;justify-content:space-between;align-items:center;font-size:13U;color:#706E6B!important}
html body .x2-grid{display:grid;gap:20U;flex:1;min-height:0;min-width:0;grid-auto-rows:minmax(0,1fr)}
html body .x2-grid.n1{grid-template-columns:1fr}html body .x2-grid.n2{grid-template-columns:1fr 1fr}html body .x2-grid.n3{grid-template-columns:repeat(3,1fr)}
html body .x2-grid.n4{grid-template-columns:1fr 1fr}html body .x2-grid.n5{grid-template-columns:repeat(6,1fr)}html body .x2-grid.n5>:nth-child(-n+3){grid-column:span 2}html body .x2-grid.n5>:nth-child(n+4){grid-column:span 3}
html body .x2-grid.n6{grid-template-columns:repeat(3,1fr)}html body .x2-grid.n7,html body .x2-grid.n8{grid-template-columns:repeat(4,1fr)}
html body .x2-grid.fl{grid-template-columns:400U 1fr}html body .x2-grid.fl>.x2-grid{grid-column:2}
html body .x2-card{--k:1;--ac:#0176D3;position:relative;overflow:hidden;min-height:0;background:#F8FAFD;border:1px solid #DDE3EA;border-radius:14U;padding:calc(22U*var(--k)) 26U 18U 34U}
html body .x2-card::before{content:"";position:absolute;left:0;top:20U;bottom:20U;width:7U;border-radius:0 4U 4U 0;background:var(--ac)}
html body .x2-card.green{--ac:#2E844A}html body .x2-card.orange{--ac:#DD7A01}html body .x2-card.red{--ac:#C23934}
html body .x2-card h3{margin:0;display:flex;gap:10U;align-items:baseline;font-size:calc(23U*var(--k));font-weight:700;color:#032D60!important;line-height:1.2}
html body .x2-card h3 .x2-ic{flex:0 0 auto}html body .x2-card h3 .x2-t{flex:1}
html body .x2-tag{display:inline-block;margin-top:calc(8U*var(--k));font-size:calc(13U*var(--k));font-weight:700;color:var(--ac)!important;background:color-mix(in srgb,var(--ac) 12%,white);padding:4U 11U;border-radius:999px}
html body .x2-tag.xs-ed1:empty{display:none}html body .x2-card:hover .x2-tag.xs-ed1:empty,html body .x2-tag.xs-ed1:empty:focus{display:inline-block}
html body .x2-stat{display:flex;align-items:baseline;gap:14U;margin-top:calc(14U*var(--k));padding:calc(12U*var(--k)) 18U;border-radius:10U;background:color-mix(in srgb,var(--ac) 9%,white)}
html body .x2-stat .x2-v{font-size:calc(42U*var(--k));font-weight:700;color:var(--ac)!important;line-height:1;white-space:nowrap}
html body .x2-stat .x2-l{font-size:calc(17U*var(--k));line-height:1.3}
html body .x2-b{margin-top:calc(12U*var(--k));font-size:calc(17U*var(--k));line-height:1.42}
html body .x2-b ul{list-style:none;margin:0;padding:0}html body .x2-b li{margin:0 0 calc(8U*var(--k));padding-left:4U}
html body .x2-b ul ul{margin-top:calc(6U*var(--k));padding-left:30U;list-style:circle}html body .x2-b ul ul li{font-size:.91em;color:#3a3a3a!important;margin-bottom:5U}
html body .x2-b b,html body .x2-b strong{color:inherit!important}
html body .x2-card{display:flex;flex-direction:column}
html body .x2-card .x2-b{flex:1;min-height:0;display:flex;flex-direction:column;justify-content:flex-start;margin-top:calc(14U*var(--k));font-size:calc(19U*var(--k));line-height:1.4}
html body .x2-card .x2-b>ul{display:flex;flex-direction:column;gap:calc(18U*var(--k))}
html body .x2-b>ul>li{display:flex;align-items:flex-start;gap:12U;padding-left:0!important;margin:0!important}
html body .x2-b>ul>li>span:first-child{flex:0 0 1.7em;text-align:left;line-height:1.4}html body .x2-b>ul>li>span:last-child{flex:1;min-width:0}
html body .x2-card.flag .x2-b{font-size:calc(21U*var(--k))}
html body .x2-card.flag{background:#032D60;border:0;border-radius:18U;padding:34U 34U 28U;color:#fff!important;display:flex;flex-direction:column}
html body .x2-card.flag::before{display:none}
html body .x2-card.flag .x2-pill{align-self:flex-start;background:#0176D3;color:#fff!important;font-size:14U;font-weight:700;letter-spacing:.05em;padding:6U 16U;border-radius:999px}
html body .x2-card.flag h3{color:#fff!important;font-size:calc(38U*var(--k));margin-top:22U;line-height:1.12}
html body .x2-card.flag .x2-tag{background:none;padding:0;font-size:calc(20U*var(--k));font-style:italic;font-weight:400;color:#C7E1FF!important;margin-top:10U}
html body .x2-card.flag .x2-b{margin-top:calc(24U*var(--k));font-size:calc(19U*var(--k))}html body .x2-card.flag .x2-b li{margin-bottom:calc(14U*var(--k))}
html body .x2-card.flag .x2-b ul ul li{color:#D8E8F8!important}
html body .x2-card.flag .x2-stat{background:rgba(255,255,255,.1)}html body .x2-card.flag .x2-stat .x2-v{color:#9FD4FF!important}
html body .x2-title .x2-in{background:#032D60;color:#fff!important;justify-content:center;padding:0 120U}
html body .x2-title .x2-logo{top:70U;right:90U;width:120U;height:84U}
html body .x2-kicker{font-size:22U;font-weight:700;color:#9FD4FF!important;letter-spacing:.08em;text-transform:uppercase}
html body .x2-big{font-size:64U;font-weight:700;margin-top:16U;line-height:1.12;max-width:1250U}
html body .x2-tsub{font-size:27U;margin-top:22U;opacity:.92}
html body .x2-agenda{display:flex;gap:14U;margin-top:28U;flex-wrap:wrap}html body .x2-agenda>div{border:1.5px solid rgba(255,255,255,.4);border-radius:999px;padding:8U 18U;font-size:17U}
html body .x2-bar{height:10U;background:#0176D3;margin:64U -120U 32U}
html body .x2-meta{font-size:20U;line-height:1.6}
html body .x2-issue .x2-in{--k:1;background:radial-gradient(1200px 600px at 85% -10%,#0B4A8F 0%,#032D60 55%,#021B3A 100%);color:#fff!important}
html body .x2-chip{display:inline-flex;align-items:center;gap:10U;align-self:flex-start;background:#C23934;color:#fff!important;font-size:15U;font-weight:700;letter-spacing:.1em;padding:7U 16U;border-radius:999px;text-transform:uppercase}
html body .x2-chip .x2-dot{width:9U;height:9U;border-radius:50%;background:#fff}
html body .x2-hl{font-size:calc(46U*var(--k));font-weight:700;line-height:1.12;margin-top:18U;max-width:1340U}
html body .x2-chain{display:flex;align-items:stretch;margin-top:calc(28U*var(--k))}
html body .x2-step{flex:1;min-width:0;padding:calc(22U*var(--k)) 28U;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.16);border-radius:16U}
html body .x2-step:last-child{background:linear-gradient(160deg,rgba(194,57,52,.55),rgba(194,57,52,.25));border-color:#FF8A80;box-shadow:0 0 40U rgba(255,90,80,.35)}
html body .x2-step .x2-n{font-size:13U;font-weight:700;letter-spacing:.12em;color:#9FD4FF!important}
html body .x2-step .x2-e{font-size:calc(44U*var(--k));margin-top:6U;line-height:1.1}
html body .x2-step .x2-h{font-size:calc(28U*var(--k));font-weight:700;margin-top:6U}
html body .x2-step .x2-p{font-size:calc(20U*var(--k));line-height:1.4;color:#D8E8F8!important;margin-top:10U}
html body .x2-arrow{flex:0 0 54U;display:flex;align-items:center;justify-content:center;font-size:34U;color:#FF8A80!important}
html body .x2-lower{display:grid;grid-template-columns:1fr 1.4fr;gap:22U;margin-top:calc(20U*var(--k))}
html body .x2-panel{border-radius:16U;padding:calc(22U*var(--k)) 26U}
html body .x2-panel h3{margin:0 0 4U;font-size:calc(22U*var(--k));font-weight:700;letter-spacing:.04em;text-transform:uppercase}
html body .x2-panel.fix{background:rgba(46,132,74,.22);border:1px solid rgba(120,220,150,.45)}html body .x2-panel.fix h3{color:#8FE3A8!important}
html body .x2-panel.next{background:#fff;color:#181818!important}html body .x2-panel.next h3{color:#0176D3!important}
html body .x2-panel .x2-b{font-size:calc(21U*var(--k));margin-top:calc(16U*var(--k))}html body .x2-panel .x2-b li{margin-bottom:calc(14U*var(--k))}
html body .x2-lesson{margin-top:calc(18U*var(--k));display:flex;align-items:center;gap:18U;background:linear-gradient(90deg,rgba(27,150,255,.30),rgba(27,150,255,.06));border-left:6U solid #1B96FF;border-radius:12U;padding:calc(18U*var(--k)) 26U;font-size:calc(22U*var(--k));line-height:1.35}
html body .x2-lesson .x2-lic{font-size:34U}html body .x2-lesson b,html body .x2-lesson strong{color:#9FD4FF!important}html body .x2-lesson .xs-ed{flex:1}
html body .x2-issue .x2-spacer{flex:1}html body .x2-issue .x2-foot{color:#9FB3CC!important}
html body .x2-in .xs-ed:hover,html body .x2-in .xs-ed1:hover{background:rgba(27,150,255,.10);border-radius:3px}
html body .x2-in .xs-ed:focus,html body .x2-in .xs-ed1:focus{box-shadow:0 0 0 2px #1B96FF;border-radius:3px}
html body .x2-in .xs-fit.xs-over,html body .x2-card.xs-over{box-shadow:inset 0 -4px 0 #C23934}
html body .xs-deck.xs-show .xs-over,body.xs-printing .xs-over{box-shadow:none!important}
html body .xs-fmt{display:inline-flex;border:1px solid #c9d6e2;border-radius:8px;overflow:hidden}
html body .xs-fmt button{border:0;background:#fff;padding:6px 10px;font:inherit;font-size:13px;cursor:pointer;color:#16324a!important}
html body .xs-fmt button[aria-pressed=true]{background:#e8f4fd;font-weight:700;color:#014486!important}
html body .xs-pick{width:min(620px,100%)}html body .xs-pick label.xs-opt{display:flex;gap:10px;align-items:flex-start;border:1px solid #c9d6e2;border-radius:10px;padding:10px 12px;margin:0 0 8px;cursor:pointer}
html body .xs-pick label.xs-opt:has(input:checked){border-color:#0176D3;background:#f3f9fe}html body .xs-pick .xs-opt b{display:block;font-size:14px;color:#032d60!important}
html body .xs-pick .xs-opt span{font-size:12.5px;line-height:1.4;color:#16324a!important}
html body .xs-pick textarea{width:100%;min-height:130px;font:inherit;font-size:13px;padding:8px;border:1px solid #c9d6e2;border-radius:8px;resize:vertical}
html body .xs-pick .xs-hint{font-size:12px;color:#475569!important;margin:4px 0 0}
`);
/* The Salesforce cloud logo from the CFS readout template (xs-image5.png), embedded so the exported HTML stays one standalone file. */
const LOGO='<img class="x2-logo" alt="Salesforce" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAHwAAABXCAYAAADGdSFLAAAABGdBTUEAALGPC/xhBQAAACBjSFJNAAB6JgAAgIQAAPoAAACA6AAAdTAAAOpgAAA6mAAAF3CculE8AAAARGVYSWZNTQAqAAAACAABh2kABAAAAAEAAAAaAAAAAAADoAEAAwAAAAEAAQAAoAIABAAAAAEAAAB8oAMABAAAAAEAAABXAAAAADh7yvQAABwsSURBVHgB7V0JYFTV1T5vmZnsCYQAsi8BWUSoQlttXVCpCsVWa22rrUsAba3b39YqXf5Sav+2v7WCbVWEsLhUxdatVbEoKohWoAoUREhYA7IkJGTP7P2+O/OGyTCTmZCdzIXJ2+5y7vnuOfec8+57T5P2Sq8WOWSPd4iYxuli6ueK33+2iDZQxJ+OfSf2P8X+f0Q3V4thbpNDtbvlnlHV7UVed2lHa9OO/qEkVXp5zxGfb6r45AsAdBgAzcDWBMiG+L34kQKQoWk+/LyiGx7xuRvE5y8RTV+HfCvEdL0tN4w+2qa0dpPK2wbwZdtyxWu/BgBeByQniGGzidcDkL16iK9+hXToUO1oYeRohk8M3Qvg3eLz7gLwfxW/tlRmDtvbuFArHD0E7ZPutYvHBvoq3KjRLbdM5PaUS2EcboW+LdhgE1vOtSLGXWKaowCUHUDrAD5QeTSQYzVrleF1gm+abnG7Dor4FuH4z3LT0GOxijZ5nuBmmqOhWT4HzTNedBmMQdUH21S2hIHlxeaY6PoB8fuKoZk2iD3tQ7m+374m6+0iF1sP8Ee3jhF7yn2Q5ssAtAPMCkhzc0COxTQLfF33i25zice5EcDMlhn5b8UqcsL5RVvzxUi7GuWmYUo5Q2x20CgmQNdBK/kQxgsN7eg+/Lzi9eLnOYpB+y8M5OXir39dZnRd2yKskyewKPETS3ZeBWbcDykcJG6nqQq2BtDRKCD4uukDSJUYWL+WkuEPyhzM/7HS4r3DRPPcjstfF9ORKx6PvdHUYpULp9caYNY1nQPA5PTiwmDZhAHwGGyNZ6BlGqwsXWXbcsAXFt8hNuM+dDgD0kKV2PZ9V4CAdNNsEJdrkRjG3Scwn9OLmfNdAPM/0Dr9xeOyA6wAbSdDozUIdEwvmu4Un2eNeOt/LjPHrmv7DrdeCy0DvHDH3WLY5wLoFMXMk2FkS/qiY9aw2V0A/XGo3NtDoD9UNADz9O8hlV8Rv8fRqgPRAt6wQeK9ZZD2uTJzxMMt6UZ7lj15wBfsuEXstnkgNgUdb0+aG7dFAEy7G/P6w1KQf5cs2TkO4C8W3T4B5+j+Nc7fWkdsV8OA040G8bofkRrfbLljBOIJnTudHOCLd14Cg+Y5dC0HRk3H95CM1zQXpO3P2E7BABgDEGCMtRHY4T1m20rLNCwD+HeEtEx4nk60bzSblke29xdDexqdG9gpwFYdALAM5NgciN5JH2ic9gHbatuHAJLdcSbshCw5K3elvP12O4y0ZiOnCgQs6sTLamI3fgH3axSs8cRLtVdOrxsWeAfwmm163DASHbfKgG/vFJnzp7hdXr7VLtWGQ3QHhC4HWqLMJ+XibOtpoXkqffGei0Tzvwqm0s+O26dul8GA/PgBm6dumswaA789mFSwRx8pmu9M8RrjkWkoAki9YQNkgY80eIEDLH+RKvzKEBHYCxdwC65vFFvNNrl+fK1VVUu3iQNON8fIfgVqcwpUV0vbPXXLm/D+vK53xK19Rez6UHgIX4VdcTFAHQXbIh0dh0T7dQAKFzY84ANfn2jQ7cPIwL4XWhSM1oqwvxq/l8RZ/n5LQ76JA64MNeM1dACWb1K6Y45YWu9+gCW+DdiOEHtqOnx2m7IrohWypiDL3YvMoyHiZ9g8EDLE9v3rMHiWSF39C/L9sTWRWRM5homZYPL7CzD6kmDHY5cCEAakbk6CJ9MTriHiAEEjktcif1Z9kedDxwj9epy0TdJR5/n4LZCUlNekcNcVVtHmbBOT8EUfDxbNvgkdyIaEN6f+ZN624ACnDWpZn/9Z/O5pzh3ExCRcs0/G3J0Euy3AO5k6aUMx/mGzfwMu8tuycPvURKtJDHA/jI5Yc0yiLSXztTIHMD246mHk6VhFZH9eFhfflkgD8QFf8lYK7hWP79DwaSI96a55PFynATdZN/8oi3b8LB4b4gNeNzAPBsOgJODxWNmB12lX8WdL+ZUsLLq3KUriA56m9UUFCBB0QASrKcqT1xpzgEac18N5/ddSWHxj44vHj+ID7vX2hjuGIMHxQsm9TsoBgs6VRpr+kCze/bloVMYH3K9nwDBA2STi0RjY6c7xVrVhywTwC+TBjxCkb5ziA26oe4+NSyWPOjcHPAjLO1LGS1bmTyIJjQ+41+tMhlIj2dYFjl0AXdO/L49s/Uw4tfEB1/WKgIWeWFAuvPLkfgdygPO5zZ4mdjulPAReAoAbByHh7uNFOrATyaabxwGuWdCNK7Dsa6JVMD7gXvMIMh/G4n+rTHLbVThAV9p04GEQ380WyfEBnzmgQt2TNToAcDoGXvzhr70T2/RALbrp33ZA+63VX8bdNQ1SvpXxFDx5ETfhxrx/x1qohslxs7ZmBvB4UIYpZ/dyyDGXT945VI8bQ63ZQIy6IBWGrslFg9LknLwUSUEIYssxlzy7q6Zr4k43zebojQUZF6PHTyUAuGLMSqy+wORPF609uI42IVVfBtP/fE6eFFe5ZcKLJVLrRtsh8yMGYC05jeqz8Txh4fm95WtD8JBrMK0vc8rynVhvwK63ZftWg629VYsy8ARvwoBnpa6XaudWOPTjsPy3tcmJWZ8VzfVYOzFzttIFqJB7J/RUYFdBlS/8pEoqoF3+DcA9VC+Q/C6ZGHIVPDz5+KH0xCT8moH1UrjzTTzSkxjglAQrNcWjRPNZdUXbWnU01Q7LWfm4Hy0vruemGXJ9fhZzyOwNR+XhjXhAlaYLgQ4H26orWj2qdDP+WHWxSKz6rDyxrsdrjjdWNG2AeGuHxQecD/VnO2cD7BviLk0mYZAEh12XdFMTCIfUOLm8C+cxF6oOBfOQRjvUZyryeZnPHZaPF+MlGlKoMg1tGVBZ1WyMUsh2wpNFE9pKt2nKBquORhMkeuxpKdIPoFeiruf3YKEoTVoDf1gl62GboDcLbVLr1LFNng9vM9gezh4vx+s8z2SRF6Q/HXXZMJicOK6ngUj1a+Vhf/DfAdodqKMWRqSX0xrrs/IEam36L31yE0/LuurHNA34ol2DsXp2MRbiXSSM3DSlWkFcnzRT7j4zR77UP016pehqzt1e6Zbn99bI33bXgpFeybQZcsXgNJk+KF1GZdskx26IC53dVeOWJ4ur5SnMlRZvYvYCbU0fki4FI7NkdI4dDBPZU+2RJ3dWy9Ki6gCZZAjy5aYYiqbLB6RLXqoudWBYEWyCF/bWynO7a6Si3isT+6TIrz7TU/rDSGSyg6HLMI+TjnlbK2UF8mWmGnLzuBy5cnC6GhQNoHlzhUseg9pftb8uAAL4MzDDJvM/3wsDyy8PbqmUq4emy+dh/BHfX2+qkH/uw0ACbVNRT8HITBnbwy5pGFTVAHMn6JrzYYV8VIaHUpF/Qp5DbhuTLZN6pahBVlrvkVdK6mQ+aDrGQRuudRTlTf1BhZp+fmzAF+46EyPpWTFTR4kTKyuaSqgrG+vpn7+kj5zbOxWd80spGNkPAyA/yybTBqZJufOQvAgwJvZzyJMX9FG1kQkctWmQmhEA/1IMlGGZNpn77/LYrYGRcyfmys8n9FB5qiEVHIcsd1G/VMXAuz84qs6lYyQsv7ivXHRaqhJ+MqwvaBoOmi4bkAat4pO/bKuU8/umyGWg0UqpAJyDlumB/xyTbAyaF6acJpNRDxPL0XrnYLsKwP1o3VF5CPkIZA+HrgYF803pl6aOuc90z/qARrhvUq78BPRbQsr6+qcbMhb1zd0ILxiMuTI/U5ac11uyoQE4eNjPIRkpMgmD53zQ8bWVh+QYzoUqCTQR+29ArU+KDvijRWOgul7Ey3WGqmU0sasJXAGBX0XHCfa+Go9c+eYh2VnpkhwMgs9ilJK57x/BqAWwHx11YglWlbx7uEE2lDZImdMneejUD8fnyE0jsuTOsTnq+kGM9hMS2pkKySbYBHnuxnJ5bFuVGmAzRmXL3LN6yg/PyJHXIAVvQoKnDstSYB+sC9D0CSQyCzRNgqvHQbj6MAYyBgXV94ZSp/zp3DwZB4lbWlQlhajXD1DXg+4HILEEm6r+tvdLZdWBegXEvaDjegDz/wCQ/VsfdB2psaglCH4h+voypLoO59YdqZer8zPkpyjH9BQ00rz/VMrBBo/SdHnQIhthIA4E8I9+IU+1Qdp+sv6oHG7wqgH9GM5zAN9xBvq7AYIBniaUqNbxjp0TAX+8mD7b07DIhwrerZNY8itJZl76zFvBWCdUTiXA3AuV/hxdGjCAKojXb16N4J0HiJFWnDuCSfzH68vlmqGZ0hNMorQfPNYYcORWc+qto7O5J69Bjc6BJFsj/P8gZef2TlFAXj00Q96EGs7PDHSvGmp8C2iqhdYhTSWcZuBXWzTtweA6iGsZJidtkRX76+XdTzEYQNtpWaZcNyzgos3bekyexEDgIPm01iO3vleq1PVI0Ev1vP5gY03IKWrmO+grE7sPHtw5JnDHci0G/E3gg5t8QDsHIChqDsHhtWivN7TKAbRx45ojUs1rMB6fR9vUThxgV2Hg/3bzMTUdWjwINBTjLyXEL9mNAV++HBaL/4+SmnpmXDUeXi8MjU3lmOORzuxpl7Vf7i9LdlTJ6wfqpBjMVR2x8mOg2WE8TUOnOFL7wkiCxpJ6dBz9VimVhlJEYp4cMGE86mfiwLkCdZhgIi5hEadfGT68NibHpsDcVI4oExIBeXcaaaqWFaBpBwIpjWhCnuGYEmiwcTriHK8kBxWzvR7QCqgeAyE4V5NOtFuLwbPqYB3qz5bPYp7F68gC1Qb7sRyDTiVKITrQD04R52ymv0C63TTALAmlscaEfOfCpmAqhVRPxnRjgjHsow/XMmmwIA2CrUANcrgOc3miCW/Jagx49Vnfwd2Va8SZqGQHW0LnX4YKfWRbpXwXqpXRsbN75al55w2ov99urpB1GNFElAA/fkFvmRKcIxOlVQEO1c85jena4RnqF618FpkC5v8TANFwumNstkzIdcj8cxxq/n0Lkvg7SMdaqGA1ysDNEZBkWsKHMM+XQLKUtYxG81ICLGqAFiptiJgzMTgO1AYYTuPQhvJEhtBRoEppWAVxJJ3UXln2wAk1qMKuWf2gFugD1c5Eml+C7RAtZUJoHJaERMsQeU7FzHylxwGnKvdovwzc++Z4al6CwEHFlcnfMOd8k9ILA4qG1JVQPZOxP33lQXkXANw3MU+BvR9MnfNhuXyAuZMuzgioqqcu7BMawdFaJ+iciZj+CulZe6ghsBgncCrwF0ykxc5EbfmDD8rkJXgJ3xqeKReDDhqR9BAuhHa5CrbGG5jvic64Hg5VpqTGK2WQLAsoLxtFwroh5aGpg7A/wVkAgokIdEC+1VWWIuhWPTxJ95OaguOCrlisFGxSPoS98wQM3XBPTZVB0Tp07kgYnbHqCp3nqiWPb/txwJ3+WyUldVBCRlqolrAd1TuRNwEqf7TaL+6fKr//bC8Zirn0+5h7PzjiDFm/nH8Kt8CypTSCCSTeiZ5mhlUZvksmlUNiyiFlDH9ug1E4j9Z8UGJCeclkMjMobeT6O5iP+cuChBHo+0ET1fwdcHneAK1EZUxQ1X6Cev0WKiBtHwYmq0yB6h0MlbwjOE2o9oDE6dkBFc0B7AEIlmZW18P/4AJVdAWmAUrwWdCCr1Llk86w5EMdrIuJlvk8Wu3MEp6NBLEhazpg5nhJp9ZwrkWXkJbtzwWTCk46bAqgTgfDPgOXQXEHBFUCHBoZL+0LzGMMVnCQWf2jRKhecIMfedxUYv9qAPYaWtZI34HEDu0NqVTlLI6QCcFGUD8NnIkw5FRCviow++Xt1fLcngBNgflQw5JuTcUEmO/j8PkdjW4GwLurA8sBvg2LXLVH1QEwhsOavgRag+kNGnk8HyuBtCPwFpS3gjwFIzJlOO0RulYsxx+ZgP+vYxpk+hz4OQ1TVyCF9ZE2jsXI4NW4Gx8GkU/+FZBwT8M03FEZGDeSFqtWEPnT8T3katxwoKvBuXM/jAnOizzHRPXrxAj/sMwl/QaZMhv5mWg9p6ADZ/SwIQDBTjUezOqEdQ6X/wB/9wqo5CGYLt64vJ88DpXHmys0bCi19GVnri2VMgRy7h6XLTfA1XsGFvmK/bVwGb1K21hWNy1l6tk+6TYVMGFbpCckTWivCjQ/CE30R9zE+Q4Ap3G5oqRWGXJ3wjXqhbmbrmghDEKlWSyCY2yp2aZA8w0F/asu7y+Pw5JnwCUDc/KYoB++HDz87ulZMhEu7TOY5pbC3qHbyKmvP7TMeX1T5TcI4rxn2SAx2gqd5vzt8dRAIwRVuiZXxdZFoWKxd1DfDrhRLkj6TBDKX3haiRH7KAw6MuRexKiHQcVThT4MvzcykaH1QXG3BjGNKZVQfhP81G+sOiQPndNLqdM58L0j0/yPK+UtAF5c5cFc55MbIU38hafVMNzmw81ivwcjwkaDitGzE4wptP3Ix1VyGgI29PFvGZWlflZdjCQWwHU6AC3AUCwpteZnaqVGCfR/AJBugKv2h8/3Urd/fxb0ya187yM28QTa++Zbh2XBF/OU3cFoW2Rah3zvKdcx8kqUY65l8HmLxD2iRJMFn/YSs24LnES+GyVK7gRPAeyhkLBLEV2idUkVXgVLbg06yDAmGa8GFfLlYg6bilDnWb3skoVQKwcKgyNboU63YeDsqMLLFgE8pwkGPGhEsY6Q2sdOT9RxKQI6EzEX5qAtasZ9tW6h1K6DNKhBg3yDQdOXQBPbykYYl1EtBn2eh1qvoaWJ/wWjs6QQUa1dAG3Ci/sDcflwsKDBaAucRRWLgA0HCGPfGzD4GFQ5SteIgxL5cjBwvgZDVcO/FzGdldWz3xE8RNnTUAcDUuQVNRuDOpsqnPImhONT1of2aPXT4D2vTyoGHN5DjPpp67Dd1eDr0UivIaKZ0KED046rfj7fcqXJY0UXoOa3UBucPfasBQnAhcxodpLVcYuR3ajTPM+8qr2wjNy18mNXXecY5DkyNDw1VUd43hBNKECRYzkm5mGVGIiLoDZnIC7/d4B3xT/xOlfSGy2F6uJFVoR8Vj1Wfp4GoCpFXrPycBueT52PUh9PKT6pDME/OMl+RPI0PEvkvmH68Z7aS2XWyJUm3tnyRUTVcBspEDiJzNusYxIBtRY3kZ8KFO4wWdvAUegvO3bcjwidVjuJ1hGiKawNi9kYcH1h2F0OSWN6hRY7BDJmH0J1MXdYfTy0Ek8nYj2fkC9KfTyl+GRVzm2UfOGXI/dNBKE8ru3SN2MtLwFwLH0J3CCPzHpqHgPsHriTdyfmxXpEur4C9cubPHS/XuAt0RMY3MXZoENi/O6nZHo/+p8K8DHd6kEDqFvO6b/A7VArHcScOevdI3KE/u+pBDh9b1d9GTTWMquvfDVlrnXQLbYAlHfseEuTYdoSGHr0IvYw5n8qgU0wbfDzG+oWyowRJRa2VOkM68SaKa18p84WUyBvnjwQHjGj3XGqgc13xjkb9uLO57xw8NjVErUYNfzsqb5P44uGlfXj8amWaPBqvp/J9/KD92cDHcQL4vCJBxVnPdV63I37Q7/b43xabsp/KpILCHDLCuXXRV5JHndNDthwf8HVgNd2anfiRwe0UcLyS/dH8NOcSdAb8aVrHiif23MYKyWux92Z0mid0PFm5CI4ajtxyyja9eS5rsIBgu33l+Pe7rfwhYaPYpGtqxe6a9pKLFiMlSd5vrNzgGrc54Nke74e70tPViB0Oe6Fwz07Ba3Vzg5Wi+gDXnYYaF7PVuEt7oL8VfGqCwCeMfwDAL5WOerxSiSvdw4OUCNTjbsbnkM0bYrMGv3vRAg7LtJLiqbjwzAv4b4kzp1g3CVSVzJPe3CAy4aowj3O/XCpf4kpuTCaNR6LFEuli6R/9CrWzb4KIy5W3uT5juQAJZr+NT6OigjaPPHVnisFw/BZzhNdr6bIPC7hzLUYT5xo5hrs9WzRYoimWuz218jyBDSouucNkAk072b6PDtRcDlc6KVy8+gdJ8vGxoCzloVFMzCXL0IDNPNPtt5kuWgcoDomS/Egp0rkr8VihQT+EGj1emxPA/aLceI92NL/EJd/tdwyHOvEWpZOBJz1LSq+Hy92+5FaFJEEvWUctkpzqnTW/wUAPoFT+VixMgCuFBb1aVh9gdVGmlYPYI/i+ABWuezG/Y1tUmnbJz/As/mtmKAvoqT9JbNl4MAszOc3J0GPwp/mnjJgTbsa9kOa75FZ+fubW7w18x832sJrnTPZI5kf3goi71c3VpI3V8K507x9qnF8ABVT5G0ya0SHgk3Co6v08C4VFs+C4fAb/HLVSwFCk054puR+VA5wPTiNLrfzXoQ7fxc1TzufjC7h4UTMyF+IuWcyVj3+XT06Qh+QhkUyNc0BakWC7XH9qrOATYKbgRwMi8Li6ShyFwyK82Bpmspd4MdW1MPmTfe/W11lBMznc4I/swH2g52p780APES2Jou2T0JYbzrWX18Iac/HSM7EFkOaoo+BEUj80p4PkTu8k8NLtcD1c6FKOt2OpbVOhkarrK7jrX42FwJYW+A8/ziR2HZ788EC5+Ta5ecpU3rgtSCefDHNIXhOqw/cjTRoAHybz1uD97MexEhHwABawWGf3ipr30+O0jilwAbDqIeBircT8CuC6hORgTLRBoAFsFWrhs9HmqYb0x7uQfuWivvYfHwyssy63Jm2LQM80Z4sKb4Mkf5/QNIDz8skWq498tGwEh993bvg/07AIL0M4PXBoDURbQS9+KQEn8oJJWgp9XlIk88QedVdRr8PARJ8G9TmfwJPHHK/0yZYFe2Q0p2r8N3cNYjgXaiiSO3QZMJN0Ef2uFbIjOGPqTL8PjreuiGG/wsAdDRAH4iZCh/54Rp+/PVpeHbYU47ze2HEbkKZNZIh6+SalkfBEqa5BRnDRm4Lakmk6OJtl4qe8hKkBd/i5PM8nSDRkvb7aqDGL8Yjr+tOoGgOvgI8piJTjpZmiM2TKnoGvvrrqxOfs1ZmjMLzwV0vtR/gNOYKdy1E9O4m3MOlmuxYbnEetqX4pKH2ATxk9+OOJab9Wo/vh7caLbiNV+f+X3HVfdLh6+cItmnDa5/q10ma4zet1sUuUFE7Ag5u3D7qU0j29/Ar7bC18ASbhprXvx+W+ffkusF4iUr3Se0LOPk6c+Rq8bvuxF61Aj3SxWlL3ltg61qZ+BpuwWqRjW3ZXGesu/0BJxcKRj4NF+12WL8VsHSbePVRK7KMYOsGDYfDeP3hLJlx+mutWHuXqapjACd7CvKX4W7cjeLXdyM65VVBurZgm5JqGmgOrOiQT7AW7FqZmf9iWzTVFeoEJzo4Ldg8ThyZv4MhNxnuEV22lr96hF0i0GrLcKfRgLj2q4iT3IO3+3CpULdNHQ84Wb8cL+Gvdt0C9X4rrOdBePzJDv84QFtz3bcQ0Ah3GqYLg2gnQr7zpaR+mcwZi3dyde/UOQC3MFhcjKiWUYDDayDxQxDZskEycdOlidi2BTDrYAzfMPHqRHxYj6+p8vmfwSBaCuPskNVEd992LsAtNPjeV6/vEtzRmIp4zdkIh/XDPG8PxLb9vOuGNWC0v3REvhDPNgy899IN6YWrJdo6BEBfwbsyV3U3l8tiX1Pbzgl4OMUPb+4hZjpuweLGhvjPAaBnAPBcAO3GPu5I+T/GvP8+3oa3WcweRfLtXLzQPJliceC/lcC4RVy+XHEAAAAASUVORK5CYII=">';
const TONES=['blue','green','orange'];

/* Rough AI usage of one Generate: tokens are estimated from text length (about 4 characters per token); the cost uses assumed Sonnet-class rates ($3 / $15 per million input / output tokens). Not billing data. */
window.XS_USE=(()=>{let u={calls:0,inC:0,outC:0};const k=n=>n>=1000?(n/1000).toFixed(n>=10000?0:1)+'k':String(n);
  return {reset(){u={calls:0,inC:0,outC:0};},rec(i,o){u.calls++;u.inC+=String(i||'').length;u.outC+=String(o||'').length;},
    get(){return {calls:u.calls,inTok:Math.round(u.inC/4),outTok:Math.round(u.outC/4)};},
    line(d){const x=d&&d.usage;if(!x)return '';if(!x.calls)return 'AI: not used (GUS evidence only)';const c=x.inTok*3/1e6+x.outTok*15/1e6;return `AI: ${x.calls} call${x.calls===1?'':'s'} · ~${k(x.inTok)} in / ~${k(x.outTok)} out tokens · ≈ $${c<0.01?'<0.01':c.toFixed(2)} (estimate, Sonnet-class rates)`;}};})();
window.XS_V2_INIT=function(ctx){
  const {esc,strip,firstSentence,LABEL}=ctx;
  /* Cut at a sentence or word boundary so a bullet never ends mid-thought; an ellipsis only when words were dropped. */
  const clip=(t,n)=>{t=String(t==null?'':t).replace(/\s+/g,' ').trim();if(t.length<=n)return t;const c=t.slice(0,n),se=Math.max(c.lastIndexOf('. '),c.lastIndexOf('; '));if(se>n*0.5)return c.slice(0,se+1).replace(/;$/,'.');const sp=c.lastIndexOf(' ');return (sp>n*0.5?c.slice(0,sp):c).replace(/[,;:\s-]+$/,'');};   // never an ellipsis (user, 14 Dec 2026)
  if(!document.getElementById('xs-v2-css')){const st=document.createElement('style');st.id='xs-v2-css';st.textContent=CSS;document.head.appendChild(st);}
  /* ro = read-only (HTML export): plain elements instead of editable boxes. */
  const E=ro=>({
    t:(f,txt,cls,ph)=>ro?`<div class="${cls||''}">${esc(txt||'')}</div>`:`<div class="xs-ed1 ${cls||''}" contenteditable="true" spellcheck="true" data-xf="${f}" role="textbox" aria-label="${esc(ph||f)}" data-ph="${esc(ph||'')}">${esc(txt||'')}</div>`,
    h:(f,html,cls,ph)=>ro?`<div class="${cls||''}">${html||''}</div>`:`<div class="xs-ed ${cls||''}" contenteditable="true" spellcheck="true" data-xf="${f}" role="textbox" aria-multiline="true" aria-label="${esc(ph||f)}">${html||''}</div>`});
  const footer=(deck,i)=>{const t=(deck.slides||[]).find(x=>x.kind==='x2title');const ul=window.XS_USE?window.XS_USE.line(deck):'';return `<div class="x2-foot"><span>${esc(clip((t&&t.title)||'Executive review',140))} | Salesforce Internal</span>${ul?`<span class="x2-use">${esc(ul)}</span>`:''}<span>${i+1}</span></div>`;};
  function card(c,p,e){
    const fl=c.tone==='flag';
    return `<div class="x2-card ${esc(c.tone||'blue')} xs-fit" data-kmin="0.55" data-kmax="1">${fl?'<span class="x2-pill">FLAGSHIP</span>':''}
      <h3>${fl?'':`<span class="x2-ic">${e.t(p+'.icon',c.icon,'','icon')}</span>`}${e.t(p+'.title',c.title,'x2-t','Card title')}</h3>
      ${e.t(p+'.tag',c.tag,'x2-tag','tag')}
      ${c.statV?`<div class="x2-stat"><div class="x2-v">${e.t(p+'.statV',c.statV,'','stat')}</div><div class="x2-l">${e.t(p+'.statL',c.statL,'','stat label')}</div></div>`:''}
      ${e.h(p+'.body',c.body,'x2-b','card text')}</div>`;
  }
  function slideHtml(s,i,deck,ro){
    const e=E(ro),xi=ro?'':` data-xi="${i}"`;
    if(s.kind==='x2title')return `<section class="xs-slide x2 x2-title"${xi}><div class="x2-in">${LOGO}${e.t('kicker',s.kicker,'x2-kicker','kicker')}${e.t('title',s.title,'x2-big','title')}${e.t('subtitle',s.subtitle,'x2-tsub','subtitle')}
      <div class="x2-agenda">${(s.agenda||[]).map((a,j)=>e.t('agenda.'+j,a,'','agenda item')).join('')}</div><div class="x2-bar"></div>${e.t('meta',s.meta,'x2-meta','team')}${window.XS_USE&&window.XS_USE.line(deck)?`<div class="x2-use x2-use-t">${esc(window.XS_USE.line(deck))}</div>`:''}</div></section>`;
    if(s.kind==='x2issue'){
      const st=(s.steps||[]).slice(0,3).filter(x=>!ro||(x&&(x.h||x.p)));   /* the export drops empty steps */
      return `<section class="xs-slide x2 x2-issue"${xi}><div class="x2-in xs-fit" data-kmin="0.6" data-kmax="1">${LOGO}<span class="x2-chip"><span class="x2-dot"></span>Recent issue ·&nbsp;${e.t('kicker',s.kicker,'','customer / severity')}</span>
        ${e.t('headline',s.headline,'x2-hl','headline')}
        <div class="x2-chain">${st.map((x,j)=>`${j?'<div class="x2-arrow">➜</div>':''}<div class="x2-step"><div class="x2-n">STEP ${j+1}</div>${e.t(`steps.${j}.e`,x.e,'x2-e','icon')}${e.t(`steps.${j}.h`,x.h,'x2-h','step')}${e.t(`steps.${j}.p`,x.p,'x2-p','what happened')}</div>`).join('')}</div>
        <div class="x2-lower"><div class="x2-panel fix"><h3>🧯 Stabilized</h3>${e.h('fix',s.fix,'x2-b','stabilized')}</div><div class="x2-panel next"><h3>🎯 Next steps</h3>${e.h('next',s.next,'x2-b','next steps')}</div></div>
        ${s.lesson||!ro?`<div class="x2-lesson"><span class="x2-lic">💡</span>${e.h('lesson',s.lesson,'','bottom line')}</div>`:''}<div class="x2-spacer"></div>${footer(deck,i)}</div></section>`;
    }
    const cs=s.cards||[],fl=cs.length>1&&cs[0].tone==='flag';
    const grid=fl?`<div class="x2-grid fl">${card(cs[0],'cards.0',e)}<div class="x2-grid n${Math.min(cs.length-1,8)}">${cs.slice(1).map((c,j)=>card(c,'cards.'+(j+1),e)).join('')}</div></div>`
      :`<div class="x2-grid n${Math.min(cs.length,8)||1}">${cs.map((c,j)=>card(c,'cards.'+j,e)).join('')}</div>`;
    return `<section class="xs-slide x2 x2-cards"${xi}><div class="x2-in">${LOGO}${e.t('title',s.title,'','slide title').replace('<div','<h1').replace(/<\/div>$/,'</h1>')}${e.t('subtitle',s.subtitle,'x2-sub','subtitle')}
      <div class="x2-body">${grid}</div>${footer(deck,i)}</div></section>`;
  }

  /* ---------- drafting ---------- */
  const ul=items=>'<ul>'+items.map(x=>`<li class="x2-li">${x.ic?`<span class="x2-bi">${esc(x.ic)}</span>`:''}<span class="x2-bt">${x.lead?`<b>${esc(x.lead)}:</b> `:''}${esc(x.text||'')}${x.sub&&x.sub.length?'<ul>'+x.sub.map(t=>`<li>${esc(t)}</li>`).join('')+'</ul>':''}</span></li>`).join('')+'</ul>';
  const tone=h=>/complete/i.test(h)?'green':/watch|risk|yellow/i.test(h)?'orange':/block|red/i.test(h)?'red':'blue';
  /* Sentences of GUS text; run-on text (no full stops) is split before an action verb, and a fragment under 4 words (a cut-off tail) is dropped. */
  const sentences=s=>ctx.segments(s).filter(x=>x.length>15&&x.split(' ').length>=4);
  /* One crisp bullet: goal-driven, at most 24 words, no ellipsis (user, 14 Dec 2026). */
  const line=(x,ic)=>({ic:ic||'',text:brief(ctx.crisp(noLine(x),24),180)});
  /* Executive wording (user, 14 Dec 2026: "updates are still based on workitems and status ... I want updates like in v1"): a sentence that reports
     work-item counts or tracker status (DONE, closed as, awaiting review, "six of ten …") is never put on a tile; work-item lines read in the third person. */
  const statusy=t=>{t=String(t||'');return /\bDONE\b/.test(t)||/\bwork[\s-]?items?\b|\bclosed (?:as|out)\b|\bawait(?:s|ing)? (?:code )?review\b/i.test(t)||(/\b(?:stor(?:y|ies)|tasks?|tickets?|items?)\b/i.test(t)&&/\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|all|both)\s+(?:of\s+(?:the\s+)?(?:\d+|two|three|four|five|six|seven|eight|nine|ten|twelve)\s+)?[\w\s-]{0,40}?\b(?:are|were|is)\s+(?:now\s+)?(?:done|closed|complete[d]?|in progress|open)\b/i.test(t));};   /* DONE only in capitals (the tracker status), so "the team has done the migration" stays (review r115.35) */
  /* A work-item title that starts with a verb reads as a sentence: "Ship the cache tier" -> "The team shipped the cache tier", "Tune limits" -> "The team is now tuning limits". */
  const WV='add|allow|automate|build|change|create|define|deliver|delete|design|enable|enhance|ensure|expand|extend|fix|implement|improve|increase|integrate|introduce|investigate|launch|migrate|monitor|move|onboard|optimi[sz]e|provide|publish|reduce|refactor|remove|replace|review|run|ship|show|support|test|track|trigger|tune|update|upgrade|validate|write';
  const IRR={build:['built','building'],run:['ran','running'],ship:['shipped','shipping'],write:['wrote','writing'],show:['showed','showing']};
  const vform=(v,ing)=>{const w=v.toLowerCase();if(IRR[w])return IRR[w][ing?1:0];if(ing)return /[^e]e$/.test(w)?w.slice(0,-1)+'ing':w+'ing';return /e$/.test(w)?w+'d':/[^aeiou]y$/.test(w)?w.slice(0,-1)+'ied':w+'ed';};
  const workSay=(t,ing)=>{const m=String(t).match(new RegExp('^('+WV+')\\b\\s*(.*)$','i'));return m?`The team ${ing?'is now ':''}${vform(m[1],ing)} ${m[2]}`.trim():ing?'The team is now working on '+t:'The team delivered '+t;};
  const third=t=>{t=String(t||'');let m=t.match(/^Delivered\s+(.*)$/);if(m)return workSay(m[1],false);m=t.match(/^In progress:\s*(.*)$/);return m?workSay(m[1],true):t;};
  const evLine=(x,ic)=>statusy(x)?null:line(third(x),ic);
  function winCardsNoAi(src){
    const done=e=>/complete/i.test(e.health),ok=e=>/on track|complete/i.test(e.health);
    return src.winsEpics.filter(ctx.hasEv).sort((a,b)=>(done(b)-done(a))||(ok(b)-ok(a))).slice(0,8).map((e,j)=>{
      const items=[];
      const add=it=>{if(it&&it.text&&items.length<3&&!items.some(y=>y.text===it.text))items.push(it);};
      if(e.ai&&e.ai.headline)add(evLine(e.ai.headline,'💡'));
      for(const a of (e.ai&&e.ai.accomplishments)||[])add(evLine(a,'✅'));
      if(items.length<2)for(const x of sentences(e.update))add(evLine(x,'📌'));
      if(items.length<2&&e.work)for(const x of [ctx.workText(e.work),...(e.work.openTitles.length&&e.work.closedTitles.length?['In progress: '+e.work.openTitles.slice(0,2).join('; ')]:[])].filter(Boolean))add(evLine(x,items.length||!e.work.closedTitles.length?'⏳':'✅'));   // no update or AI summary: what the GUS work items deliver (user, 13 Dec 2026), in the third person
      if(!items.length)items.push({ic:'✏️',text:'The outcome is not written in GUS yet: add a short update on what this delivered.'});   // every evidence line was status wording: never an empty tile (review r115.35)
      return {tone:TONES[j%3],icon:'🎯',title:clip(strip(e.name),70),tag:'',statV:'',statL:'',body:ul(distinct(strip(e.name),items))};});
  }
  function planCardsNoAi(src){
    return src.planEpics.slice(0,11).map((e,j)=>({tone:j===0?'flag':TONES[(j-1)%3],icon:'🎯',title:clip(strip(e.name),80),
      tag:'',statV:'',statL:'',
      body:ul(distinct(strip(e.name),planLines(e)).slice(0,3))}));   // up to 3 sentences of the outcome and SMART goal, never a single line when GUS has more
  }
  const SYS='You write slides of an executive review deck for VP / SVP leadership. Use ONLY the supplied evidence; never invent work, numbers, dates, customers, teams or people. '+
    'Reply with one JSON object only: {"wins":[{"theme":"","cards":[CARD]}],"priorities":[{"theme":"","cards":[CARD]}]} where CARD is '+
    '{"icon":"one emoji","title":"","tag":"","stat":{"v":"","l":""},"bullets":[{"ic":"one emoji","lead":"","text":"","sub":[""]}]}. '+
    'wins: 1-2 slides, each with a short theme (e.g. "Powering the Platform") and 3-4 cards (never more than 4 on a slide), one card per significant delivered or near-delivered result of the wins release (prefer Completed / On Track epics and AI summarised accomplishments; each card states the OUTCOME and IMPACT and the actual work delivered, inferred from the epic goal, its updates and the titles and details of its delivered work items; NEVER report counts of work items or tracker status (no "N of M", "all four work items are DONE", "closed as DONE", "awaiting review"): the AI headline and accomplishments in the evidence may be written that way, so restate them as what now works and for whom (in the form "<feature> moved from pilot to GA, giving <users> <benefit>.", using only names from the evidence), and never list work-item titles verbatim as the result); every wins CARD also has "epic": the name of the wins epic it is about, copied exactly; merge small related results into one card instead of making thin cards. '+
    'priorities: 1-2 slides of 3-5 cards from the plans list, KEEPING THE GIVEN ORDER; each priority bullet is GOAL-DRIVEN: what this initiative will achieve and why it matters (e.g. "The goal is to…", "This initiative will…" or a strong verb), inferred from its goal, outcome and workstreams; never write "This epic covers/involves", never use the word epic, and never copy the description verbatim; the first card of the first slide is the top-ranked item (shown as the flagship); every priority CARD also has "rank": the number of its line in the plans list, and "epic": that line\'s epic name copied exactly (without the number or the [ATL P0] part). '+
    '"title" 3-6 words; "tag" is always an empty string: NEVER report a status or health (no Completed, On Track, Watch, At Risk, Not Started, Green, Yellow, Red) anywhere on a slide, state what was delivered or what will be delivered instead; "stat" only when the evidence states that number (copy it exactly), else {"v":"","l":""}; '+
    'OUTCOME-DRIVEN: every bullet states a result or impact (what is delivered, what improves, for whom, by when) and never restates the goal or the card title; no two bullets or cards repeat the same content; use a different fitting emoji for each bullet (e.g. 🚀 delivered, 📈 measured gain, 🛡️ security, 👥 customers, ⚠️ risk). THIRD PERSON: write inferred updates as an executive briefing about the team ("The team delivered…", "Large payloads up to 1 MB are now supported…"), never first person, never status labels. QUARTER VIEW: the evidence holds monthly updates; synthesise them into ONE view of the whole quarter and never name a month or write labels such as "Sept:"; merge repeated updates into a single outcome. QUALITY: write each bullet as a complete, polished sentence in the voice of a senior TPM briefing executives (a strong verb, the result delivered or the impact, never a fragment, never cut off, no ellipsis, never trailing off with "and…" or "as…"; short, crisp and fact-based: only facts, updates and summaries from the evidence), inferring only what the evidence directly supports (for example work stated as completed and delivered is done; never add facts). BALANCED WORDING: every card has 2-3 bullets (never just one), no "lead" and no "sub"; each "text" is ONE short, crisp, complete sentence of 10-20 words that fits the tile that says what was delivered (or will be) and why it matters, with the concrete detail from the evidence (never a bare label or fragment, never a paragraph); a card "title" of at most 6 words and a "tag" of at most 3 words; a slide "theme" of at most 4 words. Cover every significant result in the evidence, in fewer words. Never mention ABL, BTL or ATL, priority labels (P0, P1) or line labels. PEOPLE: never name a person (no engineers, owners, assignees, @mentions or initials); credit "the team". No markdown.';
  /* Wins only, with the V1 rules: asked when the full V2 reply gave no usable wins, so the wins are never the raw GUS summary text (user, 14 Dec 2026: "I want updates like in v1"). */
  const SYS_WINS='You write the wins of an executive release review for VP / SVP leadership. Use ONLY the supplied evidence; never invent work, numbers, dates, customers, teams or people. '+
    'Reply with one JSON object only: {"wins":[{"epic":"","icon":"one emoji","title":"","bullets":[{"ic":"one emoji","text":""}]}]}. '+
    '3-8 cards, one per significant delivered or near-delivered result of the wins release (prefer Completed / On Track epics and AI summarised accomplishments); "epic" is the wins epic name copied exactly; "title" 3-6 words naming the result. '+
    'Every card has 2-3 bullets; each "text" is ONE complete third-person sentence of 10-20 words stating the OUTCOME and IMPACT (what now works, for whom, what improved) and the actual work delivered, in the form "<feature> moved from pilot to GA, giving <users> <benefit>." (only names from the evidence; the form is not content). '+
    'NEVER report counts of work items or tracker status (no "N of M", "work items are DONE", "closed as DONE", "awaiting review", Completed, On Track); the AI headline and accomplishments may be written that way, so restate them as outcomes. '+
    'Never name a person (credit "the team"), never name a month, never mention ABL, BTL, ATL or P0/P1, no first person, no ellipsis, no markdown.';
  const SYS_ISSUE='You turn the user\'s notes about recent production issues into executive "recent issue" slides. Use ONLY the notes; never add facts, numbers, customers or causes. '+
    'Reply with one JSON object only: {"issues":[{"kicker":"","headline":"one short sentence, at most 14 words","steps":[{"e":"emoji","h":"2-3 words","p":"one short sentence, at most 18 words"}],"stabilized":[{"ic":"emoji","text":""}],"next":[{"ic":"emoji","text":""}],"lesson":"one short sentence, may be empty"}]}. '+
    '"kicker": the customer and severity exactly as the notes name them, else "". One issue per issue described in the notes (at most 4); 1-3 steps that tell how it happened (the last one the impact), only what the notes say. No markdown.';
  /* Draft cache version (changes with the prompt or the card rules): an older cached reply is never reused. */
  const RV2=ctx.tag(SYS+SYS_WINS+'|cards-4');
  /* Grounding text: only the evidence prose (names, AI summaries, updates, goals): no record IDs, ranks, timestamps or release lists. */
  const evText=src=>[...src.winsEpics.flatMap(e=>[e.name,e.ai&&e.ai.headline,...((e.ai&&e.ai.accomplishments)||[]),e.update,e.pathToGreen,e.goal,...((e.work&&[...e.work.closedTitles,...e.work.openTitles,...(e.work.closedDetails||[]),...(e.work.openDetails||[])])||[])]),...src.planEpics.flatMap(e=>[e.name,e.smartGoal,e.outcome,...(e.ws||[])])].filter(Boolean).join(' \n ').toLowerCase();
  const words=s=>String(s||'').toLowerCase().match(/[a-z]{4,}/g)||[];
  const nums=s=>String(s||'').match(/\d+(?:[.,]\d+)*/g)||[];
  const hasNum=(n,h)=>new RegExp('(^|[^\\d.,])'+n.replace(/[.,]/g,'[.,]')+'(?!\\d|[.,]\\d)').test(h);
  /* Every number (whole, on number boundaries) of a text appears in h. */
  const numsIn=(t,h)=>nums(t).every(n=>hasNum(n,h));
  /* A stat is kept only when it has a number, every number of it is in the evidence and every word of its value and label is too. */
  const grounded=(v,h,l)=>{v=String(v||'').trim();if(!v||!nums(v).length)return false;return numsIn(v,h)&&numsIn(l,h)&&[...words(v),...words(l)].every(w=>h.includes(w));};
  const MON='(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
  /* A bullet is always a complete statement: text is never cut (a cut can drop a caveat); it is only tidied and ends with a full stop. Card shrink-to-fit handles long text. The n argument is kept for callers. */
  const brief=(t,n)=>{t=String(t==null?'':t).replace(/\s+/g,' ').trim().replace(/[\s,;:–—-]+$/,'');return /[.!?)…"”]$/.test(t)||!t?t:t+'.';};
  const noMonth=t=>String(t==null?'':t).replace(new RegExp('^(?:\\s*(?:'+MON+'\\.?(?:\\s+\\d{4})?|Q[1-4](?:\\s+\\d{4})?)\\s*[:\\u2013-]\\s*)+','i'),'').replace(new RegExp('\\s*\\((?:'+MON+'\\.?(?:\\s+\\d{4})?)\\)','gi'),'');   /* the deck summarises the whole quarter: no month call-outs */
  const noLine=t=>ctx.noCounts(noMonth(String(t==null?'':t))).replace(/[,;]?\s*\b(?:thanks|thank you|kudos|shout-?outs?)\b(?:\s+to)?(?:\s*(?:,|and)?\s*(?:@\[[^\]]*\]|@[\w.-]+))+/gi,'').replace(/@\[[^\]]*\]|(^|\s)@[\w.-]+/g,'$1the team').replace(/\[?\b(?:ABL|BTL|ATL)\b(?:\s*[,·-]?\s*P\d+)?\]?/g,'').replace(/\s{2,}/g,' ').replace(/^[\s·,:;-]+|[\s·,:;-]+$/g,'');   /* ABL / BTL / ATL labels are not shown on slides */
  /* Outcome-driven, non-repeating text: a bullet that restates the card title or another bullet is dropped, and each bullet gets an icon that fits its meaning. */
  const wset=t=>new Set((String(t||'').toLowerCase().match(/[a-z0-9]{4,}/g)||[]));
  const similar=(a,b)=>{const x=wset(a),y=wset(b);if(!x.size||!y.size)return false;let n=0;x.forEach(w=>{if(y.has(w))n++;});return n/x.size>=0.8&&x.size>=3;};   /* a (the bullet) adds almost nothing beyond b */
  const iconFor=t=>/\b(risk|block|delay|slip|depend|wait)/i.test(t)?'⚠️':/\b(\d+\s?%|\d+x|latency|throughput|faster|reduc|improv|cost|scal|capacity)/i.test(t)?'📈':/\b(ga\b|launch|releas|ship|deliver|live\b|rollout|complet)/i.test(t)?'🚀':/\b(secur|vulnerab|cve|complian|patch)/i.test(t)?'🛡️':/\b(customer|user|adopt|onboard|partner)/i.test(t)?'👥':/\b(automat|self-serve|simplif|streamlin)/i.test(t)?'⚙️':'🎯';
  const distinct=(title,items)=>{const out=[],all=items.filter(it=>it.text);for(const it of all){if(similar(it.text,title)||out.some(o=>similar(o.text,it.text)||similar(it.text,o.text)))continue;out.push(it.ic?it:{...it,ic:iconFor(it.text)});}return out.length||!all.length?out:[all[0].ic?all[0]:{...all[0],ic:iconFor(all[0].text)}];};   /* never leaves a card empty */
  /* A card with fewer than 2 bullets is topped up from its own epic's GUS evidence (user, 13 Dec 2026: "not just 1-liners in tiles"); more(c) gives those lines. */
  function aiCards(list,h,fallbackTone,more){
    return (Array.isArray(list)?list:[]).slice(0,8).map((c,j)=>{const st=c&&c.stat||{},keep=grounded(st.v,h,st.l),title=noLine(c&&c.title);
      let items=distinct(title,(Array.isArray(c&&c.bullets)?c.bullets:[]).slice(0,4).map(b=>({ic:clip(b&&b.ic,8),lead:clip(noLine(b&&b.lead),24),text:line(b&&b.text).text,sub:[]})).filter(b=>b.text)).slice(0,3);
      if(more&&items.length<2){const ex=more(c)||[];if(ex.length)items=distinct(title,items.concat(ex)).slice(0,3);}
      return {rank:c&&c.rank,epic:clip(c&&c.epic,200),tone:fallbackTone(j),icon:clip(c&&c.icon,8),title:clip(title,70),tag:'',statV:keep?clip(st.v,30):'',statL:keep?clip(st.l,90):'',body:ul(items)};}).filter(c=>c.title);
  }
  const nrm=x=>String(x||'').toLowerCase().replace(/\s+/g,' ').trim();
  /* GUS evidence lines of one epic for a card: AI summary, update sentences, what its work items show (already free of names, backend noNames). */
  const winLines=e=>e?[...(e.ai&&e.ai.headline?[e.ai.headline]:[]),...((e.ai&&e.ai.accomplishments)||[]),...sentences(e.update),ctx.workText(e.work)].filter(Boolean).map(x=>evLine(x)).filter(Boolean):[];
  /* Priority lines: the outcome and SMART goal sentences, then the planned workstreams; a plan with none of them gets a review line,
     never an empty tile (user, 14 Dec 2026: Scale Center priorities came out as titles only). */
  const planLines=e=>{if(!e)return [];let segs=[...sentences(e.outcome),...sentences(e.smartGoal)];if(!segs.length)segs=[e.outcome,e.smartGoal].filter(Boolean);
    const out=segs.map(x=>line(x)).filter(x=>x.text),ws=(e.ws||[]).filter(Boolean);
    if(out.length<2&&ws.length)out.push(line('Planned work: '+ctx.andList(ws.slice(0,3)),'🧩'));
    if(!out.length)out.push({ic:'✏️',text:'No goal, outcome or workstreams in the plan yet: add the SMART goal in ReleaseIQ.'});
    return out;};
  const epicFor=(list,c)=>list.find(e=>nrm(strip(e.name))===nrm(c&&c.epic))||list.find(e=>nrm(strip(e.name))===nrm(c&&c.title));
  const parseJson=out=>{const t=String(out&&(out.text||out.content||out.message)||out||''),m=t.match(/\{[\s\S]*\}/);if(!m)throw Error('no JSON');return JSON.parse(m[0]);};
  async function ask(sys,msg){let last;for(let n=0;n<2;n++){try{const m=msg+(n?'\n\nYour previous reply was not valid JSON. Reply with the JSON object only.':''),out=await window.AppletAI.complete('release-summary',{message:m,systemPromptOverride:sys});window.XS_USE&&window.XS_USE.rec(sys+m,String(out&&(out.text||out.content||out.message)||out||''));return parseJson(out);}catch(e){last=e;}}throw last||Error('AI failed');}
  /* AI priority cards are put back in plan order by their "rank" (unknown or repeated ranks are dropped); the flagship is always the
     rank-1 plan epic. If the AI left that one out, null: the caller uses the no-AI priorities, which follow the plan exactly. */
  function aiPriorities(list,src,h){
    const ranks=src.planEpics.slice(0,11).map(e=>String(e.rank)),seen=new Set(),themes=[];
    /* A card must name its ranked epic: the AI copies the epic name of its plans line into "epic", and it has to equal the plan epic at that rank
       (case and spacing aside). A card naming another epic, or none, is dropped, never relabelled. */
    const norm=x=>String(x||'').toLowerCase().replace(/\s+/g,' ').trim(),names=(c,j)=>!!norm(c.epic)&&norm(c.epic)===norm(strip(src.planEpics[j].name));
    const cs=(Array.isArray(list)?list:[]).slice(0,2).flatMap(w=>{themes.push(clip(w&&w.theme,80));return aiCards(w&&w.cards,h,()=>'blue',c=>planLines(epicFor(src.planEpics,c)));})
      .map(c=>({c,j:ranks.indexOf(String(c.rank).replace(/\D/g,''))})).filter(x=>x.j>=0&&names(x.c,x.j)&&!seen.has(x.j)&&seen.add(x.j)).sort((a,b)=>a.j-b.j);
    if(!cs.length||cs[0].j!==0)return null;
    const out=cs.map(({c,j},k)=>{const {rank,epic,...rest}=c;return {...rest,title:clip(strip(src.planEpics[j].name),80)||rest.title,tone:k===0?'flag':TONES[(k-1)%3]};});   // matched cards show the plan epic's own name
    return [{theme:themes[0]||'',cards:out.slice(0,5)}].concat(out.length>5?[{theme:themes[1]||'',cards:out.slice(5,11)}]:[]);
  }
  const chunk=(a,n)=>{const out=[];for(let j=0;j<a.length;j+=n)out.push(a.slice(j,j+n));return out;};
  async function teamSlides(t,src,useAi,note){
    const name=LABEL(t);let wins=null,pri=null,aiPri=null,answered=false,how='draft';
    // reuse the last AI reply for this team when its GUS evidence is unchanged (any user); it goes through the same checks as a new reply
    const hit=useAi&&!ctx.S.fresh&&src.cached&&src.cached.draft&&typeof src.cached.draft==='object'?src.cached.draft:null;
    if(useAi){if(hit)note(`${name}: no GUS change since the AI draft of ${ctx.when(src.cached.at)}${src.cached.by?' by '+src.cached.by:''}, reusing it (no AI call).`);else note(`${name}: writing the V2 slides with AI…`);try{const j=hit||await ask(SYS,ctx.evidence(name,src)),h=evText(src);answered=true;
      wins=(Array.isArray(j.wins)?j.wins:[]).slice(0,2).map(w=>({theme:clip(w&&w.theme,80),cards:aiCards(w&&w.cards,h,k=>TONES[k%3],c=>winLines(epicFor(src.winsEpics,c))).slice(0,4).map(({rank,epic,...c})=>c)})).filter(w=>w.cards.length);
      pri=aiPri=aiPriorities(j.priorities,src,h);
      // cache only a reply that passed the checks (wins cards and plan-ordered priorities), never one the slides fell back from (review r115.33)
      if(!hit&&wins.length&&pri&&src.complete&&src.fp)ctx.call('xs-draft-put',{fmt:'v2',teamId:t.Id,wins:ctx.S.wins,plans:ctx.S.plans,fp:src.fp,rv:RV2,draft:j}).catch(()=>{/* not cached: written again next time */});
      if(wins.length||pri)how=hit?'cache':'ai';}catch(_){wins=pri=null;}}
    if(useAi&&!hit&&(!wins||!wins.length)&&src.winsEpics.some(ctx.hasEv)){note(`${name}: writing the wins again with the V1 rules…`);
      try{const j2=await ask(SYS_WINS,ctx.evidence(name,src)),h=evText(src);
        const cs=aiCards(j2.wins,h,k=>TONES[k%3],c=>winLines(epicFor(src.winsEpics,c))).map(({rank,epic,...c})=>c);
        wins=chunk(cs,4).slice(0,2).map(cs=>({theme:'',cards:cs}));if(wins.length&&how==='draft')how='ai';}catch(_){wins=null;}}
    if(!wins||!wins.length){const c=winCardsNoAi(src);wins=chunk(c,4).slice(0,2).map(cs=>({theme:'',cards:cs}));}
    // epics with no evidence: one "Review and update in GUS" card, never a win (user, 13 Dec 2026)
    const nr=ctx.needsReview(src);
    if(nr.length){const its=nr.slice(0,2).map(e=>({ic:'⚠️',text:clip(strip(e.name),90)+(e.health?` (GUS health ${e.health})`:'')}));
      its.push({ic:'✏️',text:(nr.length>2?`${nr.length-2} more: ${clip(nr.slice(2).map(e=>strip(e.name)).join('; '),120)}. `:'')+'No GUS update or work-item movement yet; review and update if required.'});
      const card={tone:'orange',icon:'⚠️',title:`Review and update in GUS (${nr.length})`,tag:'',statV:'',statL:'',body:ul(its)},last=wins[wins.length-1];
      if(last&&last.cards.length<4)last.cards.push(card);else wins.push({theme:'',cards:[card]});}   // never replaces a win card (review r115.32)
    if(!pri||!pri.length){const c=planCardsNoAi(src);pri=c.length?[{theme:'',cards:c.slice(0,5)}].concat(c.length>5?[{theme:'',cards:c.slice(5,11)}]:[]):[];}
    const projects=cs=>[...new Set(cs.map(c=>(c.tag||'').split(' · ')[1]).filter(Boolean))].slice(0,2).join(' · ');
    const acc=wins.map((w,k)=>({kind:'x2cards',teamId:t.Id,title:`${name} ${ctx.S.wins} Accomplishments`,subtitle:w.theme||projects(w.cards)||(wins.length>1?`Highlights (${k+1} of ${wins.length})`:'Highlights'),cards:w.cards}));
    const pr=pri.map((w,k)=>({kind:'x2cards',teamId:t.Id,title:`${ctx.S.plans} Priorities`,subtitle:w.theme||(pri.length>1?`${name} (${k+1} of ${pri.length})`:name),cards:w.cards}));
    if(!acc.length)acc.push({kind:'x2cards',teamId:t.Id,title:`${name} ${ctx.S.wins} Accomplishments`,subtitle:'Highlights',cards:[{tone:'blue',icon:'ℹ️',title:'No updates found',tag:'',statV:'',statL:'',body:ul([{text:`No GUS epic updates in ${src.winReleases.join(', ')||'a '+ctx.S.wins+' release'} yet.`}])}]});
    return {acc,pr,how,priFb:answered&&!aiPri&&src.planEpics.length>0};
  }
  /* Notes -> issue slides without AI: one paragraph per issue; "Stabilized:", "Next:" and "Bottom line:" / "Lesson:" lines are recognised. */
  function issuesNoAi(notes){
    return String(notes||'').split(/\n\s*\n/).map(p=>p.trim()).filter(Boolean).slice(0,4).map(p=>{
      const lines=p.split(/\n/).map(x=>x.trim()).filter(Boolean),pick=re=>{const out=[];for(const l of lines){const m=l.match(re);if(m)out.push(...m[1].split(/\s*;\s*|(?<=[.!?])\s+/).filter(Boolean));}return out;};
      const fix=pick(/^(?:stabili[sz]ed|mitigat\w*|fix)\s*:\s*(.+)$/i),next=pick(/^(?:next(?: steps)?)\s*:\s*(.+)$/i),lesson=pick(/^(?:bottom line|lesson|takeaway)\s*:\s*(.+)$/i).join(' ');
      const rest=lines.filter(l=>!/^(?:stabili[sz]ed|mitigat\w*|fix|next(?: steps)?|bottom line|lesson|takeaway)\s*:/i.test(l));
      /* "Kicker: text" only when the colon is followed by a space and the kicker is not a URL scheme ("At 10:30 ..." is not a kicker) */
      const head=rest.shift()||'',m0=head.match(/^([^:]{2,60}):\s+(.+)$/),m=m0&&!/^https?$/i.test(m0[1].trim())?m0:null,kicker=m?m[1]:'',all=((m?m[2]:head)+' '+rest.join(' ')).split(/(?<=[.!?])\s+/).map(x=>x.trim()).filter(Boolean);
      /* the first sentence is the headline, the rest fill the three steps (anything past the third goes into the third); the user's words only */
      const headline=all.shift()||'',st=all.length>3?[all[0],all[1],all.slice(2).join(' ')]:all;
      return {kind:'x2issue',kicker:clip(kicker,60),headline:clip(headline,110),steps:[0,1,2].map(j=>({e:['📈','⚙️','🚨'][j],h:'',p:clip(st[j]||'',st[j]&&j===2?200:130)})),
        fix:ul(fix.slice(0,3).map(x=>({ic:'🧯',text:clip(x,100)}))),next:ul(next.slice(0,3).map(x=>({ic:'🎯',text:clip(x,100)}))),lesson:lesson?`<b>Bottom line:</b> ${esc(clip(lesson,140))}`:''};});
  }
  async function issueSlides(notes,useAi,note){
    notes=String(notes||'').trim();if(!notes)return [];
    if(useAi){note('Recent issues: writing with AI from your notes…');try{const j=await ask(SYS_ISSUE,'NOTES:\n'+notes.slice(0,4000));
      /* Checked against the notes: any text with a number the notes do not have is dropped; the kicker is kept only if the notes name every word of it. */
      const nt=notes.toLowerCase(),ok=t=>numsIn(t,nt),okK=t=>ok(t)&&words(t).every(w=>nt.includes(w)),tx=(v,n)=>{const t=clip(v,n);return ok(t)?t:'';};
      const L=a=>ul((Array.isArray(a)?a:[]).slice(0,3).map(b=>({ic:clip(b&&b.ic,8),text:tx(b&&b.text,100)})).filter(b=>b.text));
      const out=(Array.isArray(j.issues)?j.issues:[]).slice(0,4).map(x=>{const st=(Array.isArray(x&&x.steps)?x.steps:[]).slice(0,3).map(s=>({e:clip(s&&s.e,8),h:tx(s&&s.h,40),p:tx(s&&s.p,140)})).filter(s=>s.p);
        while(st.length<3)st.push({e:'',h:'',p:''});const k=clip(x&&x.kicker,60),ls=tx(x&&x.lesson,140);
        return {kind:'x2issue',kicker:okK(k)?k:'',headline:tx(x&&x.headline,110),steps:st,fix:L(x&&x.stabilized),next:L(x&&x.next),lesson:ls?`<b>Bottom line:</b> ${esc(ls)}`:''};}).filter(x=>x.headline);
      if(out.length)return out;}catch(_){/* draft below */}}
    return issuesNoAi(notes);
  }
  /* Whole deck: title, every team's accomplishments, recent issues (from the user's notes), every team's priorities. */
  async function draft(pick,notes,useAi,note,title,reads){
    const acc=[],pr=[],fails=[];let nAi=0,nCache=0,priFb=0;
    for(const t of pick){try{const pre=reads&&reads.get(t.Id);if(pre&&pre.err)throw pre.err;if(!pre)note(`${LABEL(t)}: reading GUS and the planner…`);const src=pre&&pre.src||await ctx.call('xs-source',{teamId:t.Id,wins:ctx.S.wins,plans:ctx.S.plans,fmt:'v2',rv:RV2});
      if(src.summaryNote)note(LABEL(t)+': '+src.summaryNote);const r=await teamSlides(t,src,useAi,note);if(r.how==='ai')nAi++;if(r.how==='cache')nCache++;if(r.priFb)priFb++;acc.push(...r.acc);pr.push(...r.pr);}
      catch(e){fails.push(LABEL(t)+': '+e.message);}}
    const iss=await issueSlides(notes,useAi,note),names=pick.map(LABEL),W=ctx.S.wins,P=ctx.S.plans;
    const agenda=[`🏆 ${W} Accomplishments`,...(iss.length?['🔥 Recent Issues']:[]),`🎯 ${P} Priorities`];
    /* Regenerate keeps the user's title slide text (like V1); the agenda follows the new deck */
    const t0=title?{...title,kind:'x2title',agenda}:{kind:'x2title',kicker:names.join(' · '),title:`${names.length===1?names[0].replace(/\s*\(.*\)$/,'')+' ':''}${W} Accomplishments${iss.length?', Recent Issues':''} & ${P} Top Priorities`,
      subtitle:'Executive review',agenda,meta:names.join(', ')};
    return {slides:[t0,...acc,...iss,...pr],nAi,nCache,priFb,fails,teams:pick.length,issues:iss.length};
  }

  /* ---------- standalone HTML (one file: the slides, this CSS, keyboard / click navigation, print = one slide per page) ---------- */
  function exportHtml(deck){
    const t=(deck.slides||[]).find(x=>x.kind==='x2title'),title=esc((t&&t.title)||'Executive review');
    const base='*{box-sizing:border-box;margin:0;padding:0}html,body{height:100%;background:#1b1b1b;overflow:hidden}#deck{position:absolute;left:50%;top:50%;width:1600px;height:900px;transform-origin:center center}'+
      'html body .xs-slide{position:absolute;inset:0;container-type:inline-size;display:none;overflow:hidden}html body .xs-slide.on{display:block}'+
      '#progress{position:fixed;left:0;bottom:0;height:4px;background:#0176D3;z-index:5}@media print{@page{size:1600px 900px;margin:0}html,body{background:#fff;overflow:visible;height:auto}#deck{position:static;transform:none!important}'+
      'html body .xs-slide{display:block!important;position:relative;width:1600px;height:900px;break-after:page}#progress{display:none}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}';
    const js='const d=document.getElementById("deck"),s=[...d.querySelectorAll(".xs-slide")],pr=document.getElementById("progress");let c=Math.min(Math.max(parseInt(location.hash.slice(1),10)||1,1),s.length)-1;'+
      'function fit(){const k=Math.min(innerWidth/1600,innerHeight/900);d.style.transform="translate(-50%,-50%) scale("+k+")";}'+
      /* shrink-to-fit, as in the app: each .xs-fit box steps --k down from data-kmax to data-kmin until its text fits */
      'function fitText(){s.forEach(x=>{const was=x.classList.contains("on");x.classList.add("on");x.querySelectorAll(".xs-fit").forEach(n=>{const a=+n.dataset.kmax||1,b=+n.dataset.kmin||0.6;let k=a;n.style.setProperty("--k",String(k));'+
      'while(n.scrollHeight>n.clientHeight+1&&k>b+0.01){k=Math.round((k-0.05)*100)/100;n.style.setProperty("--k",String(k));}});if(!was)x.classList.remove("on");});}'+
      'function show(i){c=Math.min(Math.max(i,0),s.length-1);s.forEach((x,j)=>x.classList.toggle("on",j===c));pr.style.width=((c+1)/s.length*100)+"%";history.replaceState(null,"","#"+(c+1));}'+
      'addEventListener("resize",fit);addEventListener("keydown",e=>{if(["ArrowRight","ArrowDown","PageDown"," "].includes(e.key)){e.preventDefault();show(c+1);}else if(["ArrowLeft","ArrowUp","PageUp"].includes(e.key)){e.preventDefault();show(c-1);}'+
      'else if(e.key==="Home")show(0);else if(e.key==="End")show(s.length-1);else if(e.key==="f"||e.key==="F"){document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen();}});'+
      'addEventListener("click",e=>show(e.clientX>innerWidth/2?c+1:c-1));fit();fitText();show(c);if(document.fonts)document.fonts.ready.then(fitText);';
    return `<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>
<!-- Generated by ReleaseIQ Executive Slides (V2 executive review). Navigate: arrows / Space / PageUp / PageDown / Home / End, click left or right half, F = fullscreen. Print (landscape, no margins) gives one slide per page. -->
<style>${base}${CSS}</style></head><body><div id="deck">
${(deck.slides||[]).map((s,i)=>slideHtml(s,i,deck,true)).join('\n')}
</div><div id="progress"></div><script>${js}</script></body></html>`;
  }
  return {css:CSS,slideHtml,draft,exportHtml,issuesNoAi,grounded,rv:RV2};
};
})();
