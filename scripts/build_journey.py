"""Build public/journey.html (About deck slide 7) from docs/slides/ReleaseIQ-Journey.html.
The in-app copy uses the generic role characters only: the game-character look, its names, fun facts and the
look toggle are removed, and the Open dashboard link is hidden (the user is already in the dashboard).
Usage: python3 scripts/build_journey.py [--check]   (--check exits 1 when public/journey.html is stale)"""
import re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC, OUT = ROOT / 'docs/slides/ReleaseIQ-Journey.html', ROOT / 'public/journey.html'
BANNED = re.compile(r'(?i)mario|peach|luigi|mushroom|toadstool|princess|\btoad\b|nintendo')

def build():
    lines = SRC.read_text().split('\n'); out = []; skip_until = None
    for ln in lines:
        if skip_until:
            if ln.startswith(skip_until): skip_until = None
            else: continue
        if ln.startswith('function spritePO('): skip_until = 'function spriteEng('; continue
        if ln.startswith('function spriteMario('): skip_until = 'const W=423'; continue
        if ln.startswith('function newCastMario('): continue
        if ln.lstrip().startswith('//') and BANNED.search(ln): continue
        if ln.startswith('avt.onclick='): continue
        if ln.startswith('function newCast('): ln = 'function newCast(){newCastEng();}'
        elif ln.startswith("const AVK='ri.avatarStyle'"): ln = "let avatar='engineer';"
        elif ln.startswith('const sprite=(r,crop)=>'): ln = 'const sprite=(r,crop)=>spriteEng(r,crop);'
        elif ln.startswith('const MNAME='): ln = re.sub(r"^const MNAME=\{[^}]*\}", "const MNAME={PO:'PO',Engineer:'Engineer',EM:'EM',TPM:'TPM'}", ln)
        elif ln.startswith('const FACT='): ln = 'const FACT={};'
        elif ln.startswith('function syncAvt('): ln = 'function syncAvt(){}'
        ln = ln.replace('Space pause ·</span>', 'Space pause</span>')
        out.append(ln)
    if skip_until: raise SystemExit('build_journey: end marker not found: ' + skip_until)
    html = '\n'.join(out).replace("const mario=avatar==='mario'", 'const gm=false').replace(':mario?', ':gm?').replace("avatar==='mario'", 'false').replace('<span id="avl">Mario</span>', '<span id="avl">Engineer</span>')
    fwd = "['ArrowRight','ArrowLeft','PageDown','PageUp','Home','End'].includes(e.key)"
    if fwd not in html: raise SystemExit('build_journey: key forwarder not found')
    html = html.replace(fwd, fwd.replace("'End']", "'End','Escape']"), 1)   # Esc ends the About deck presentation
    html = html.replace("else if(e.key==='f'||e.key==='F'){e.stopImmediatePropagation();parent.postMessage", "else if((e.key==='f'||e.key==='F')&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.stopImmediatePropagation();parent.postMessage", 1)   # Ctrl/Cmd+F stays the browser's find
    html = html.replace("parent.postMessage({riq:e.key},'*')", "parent.postMessage({riq:e.key},location.origin)").replace("parent.postMessage({riq:'f'},'*')", "parent.postMessage({riq:'f'},location.origin)").replace("parent.postMessage({riq:'theme',t},'*')", "parent.postMessage({riq:'theme',t},location.origin)")
    html, n = re.subn(r'<a class="dash"[^>]*>.*?</a>', '', html, count=1, flags=re.S)   # the Open dashboard link: the user is already in the dashboard
    if n != 1 or "'*')" in html: raise SystemExit('build_journey: dashboard link or a * postMessage target left')
    html = html.replace('</style>', '/* in-app copy (scripts/build_journey.py) */\n.top .dash,#avt,.rfact{display:none!important}\n</style>', 1)
    bad = BANNED.findall(html)
    if bad: raise SystemExit('build_journey: game-character text left in output: %s' % sorted(set(bad)))
    for need in ('function spriteEng(', 'function newCastEng(', "let avatar='engineer';"):
        if need not in html: raise SystemExit('build_journey: source changed, missing ' + need)
    return html

if __name__ == '__main__':
    html = build()
    if '--check' in sys.argv:
        ok = OUT.exists() and OUT.read_text() == html
        print('journey.html up to date' if ok else 'public/journey.html is stale: run python3 scripts/build_journey.py'); sys.exit(0 if ok else 1)
    OUT.write_text(html); print('wrote', OUT.relative_to(ROOT), len(html), 'bytes')
