"""MUST (r115.39, multi-select r115.42): the Product Tag filter (phase 1) and the side-menu handle animation.
User: "This slider bar/arrow animation must be improved so that users know there is a sidebar.. Show some cool floating or dragging animation".
Product Tag: with one team, a PRODUCT TAG select sits beside TEAM; picking a tag sends tagId on the tagged Hub/Sprint reads (never on sprint
history, which is team-wide and says so); several teams hide it and send no tag; the tag is this user's saved setting per team (r115.44: browser + backend copy, survives a reload) and comes back
when the team is picked again. The fixture GUS stub has no product tags, so hub-tags is answered at the network layer. Fixture backend only."""
import json, os, socket, subprocess, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parent.parent
fails = []
def check(ok, what):
    print(('PASS ' if ok else 'FAIL ') + what)
    if not ok: fails.append(what)
TAGS = [{'id': 'a1Bxx0000000001AAA', 'name': 'Kafka'}, {'id': 'a1Bxx0000000002AAA', 'name': 'Pulsar'}]
LIVE = {'tags': TAGS}
PREF = {'tags': {}}
ROSTER = {'hidden': [], 'hiddenRev': None, 'hiddenBy': '', 'hiddenAt': ''}
SPRINTS = [{'Id': 'a0Sxx0000000001AAA', 'Name': '2026.12a'}, {'Id': 'a0Sxx0000000002AAA', 'Name': '2026.11b'}]  # what hub-tags answers; the inactive-tag check swaps it
with socket.socket() as s: s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]
srv = subprocess.Popen(['node', 'server.js', '--fixture'], cwd=ROOT, env={**os.environ, 'PORT': str(port)}, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
try:
    srv.stdout.readline()
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1500, 'height': 950}); pg = ctx.new_page(); errs, sent = [], []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        def route(r):
            d = json.loads(r.request.post_data or '{}'); sent.append(d)
            if d.get('action') == 'pref-set' and 'tagTeam' in d:  # r115.44: the fixture has no signed-in user, so the per-user backend copy is answered here (one team merged, like backend/pref.js)
                if d.get('tag'): PREF['tags'][d['tagTeam']] = d['tag']
                else: PREF['tags'].pop(d['tagTeam'], None)
                return r.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'payload': {'defaultTeam': None, 'planView': None, 'tags': PREF['tags']}}))
            if d.get('action') == 'pref-get':
                return r.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'payload': {'defaultTeam': None, 'planView': None, 'tags': PREF['tags']}}))
            if d.get('action') == 'hub-tags' and LIVE.get('fail'): return r.fulfill(status=500, content_type='application/json', body=json.dumps({'ok': False, 'error': 'GUS read failed'}))
            if d.get('action') == 'hub-tags': return r.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'payload': {'tags': LIVE['tags']}}))
            if d.get('action') == 'sprint-initial':  # the fixture team has no sprints: give it two so a tag change can keep a non-default one
                return r.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'payload': {'sprints': SPRINTS, 'defaultSprintId': SPRINTS[0]['Id'], 'sprint': SPRINTS[0], 'members': []}}))
            if d.get('action') == 'sprint-data':
                sp = next((x for x in SPRINTS if x['Id'] == d.get('sprintId')), SPRINTS[0])
                return r.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'payload': {'sprint': sp, 'members': []}}))
            if d.get('action') == 'hub-people':  # r115.40 (user, 22 Dec 2026): the Team Hub roster follows the tag; leadership stays
                return r.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'payload': {'name': 'T', 'people': [
                    {'id': '005xx0000000001AAA', 'name': 'Tagged Engineer', 'role': 'SMTS'}, {'id': '005xx0000000002AAA', 'name': 'Other Engineer', 'role': 'MTS'},
                    {'id': '005xx0000000003AAA', 'name': 'Team Leader', 'role': 'Director', 'lead': True}], **ROSTER}}))
            if d.get('action') == 'hub-roster-save':  # r115.40 roster setting: shared hidden list, revision-checked
                ROSTER.update({'hidden': d.get('hidden', []), 'hiddenRev': 'rev-2', 'hiddenBy': 'Test User', 'hiddenAt': '2026-12-22T10:00:00Z'})
                return r.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'payload': ROSTER}))
            if d.get('action') == 'hub-members' and d.get('tagId'):
                return r.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'payload': {'members': [{'id': '005xx0000000001AAA', 'name': 'Tagged Engineer'}]}}))
            r.continue_()
        pg.route('**/api/handler', route)
        pg.goto(f'http://127.0.0.1:{port}/#/home'); pg.wait_for_function('window.Hub && Hub.teams && Hub.teams.length>=2', timeout=20000)
        ids = pg.evaluate("Hub.teams.filter(t=>t.Id!=='all').slice(0,2).map(t=>t.Id)")
        pg.evaluate("Hub.setTeam(%s)" % json.dumps(ids[0])); pg.wait_for_selector('#hub-tagl:not([hidden])', timeout=10000)
        opts = pg.evaluate("[...document.querySelectorAll('#hub-tag option')].map(o=>o.textContent)")
        check(opts == ['All product tags', 'Kafka', 'Pulsar'], f'one team: the PRODUCT TAG select lists the team tags ({opts})')
        check(pg.evaluate("document.getElementById('hub-tagl').previousElementSibling===document.querySelector('label.hub-team')"), 'the tag select sits right after TEAM')
        # r115.40 (user, 22 Dec 2026): shown after the Team dropdown, before Onboard Team, with the Team dropdown's size and fonts
        box = "(s)=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect(),c=getComputedStyle(e);return [r.x,Math.round(r.height),c.fontSize,c.fontWeight]}"
        tm, tg, ob = pg.evaluate(box, '.topbar-right .hub-team .cs-btn'), pg.evaluate(box, '.topbar-right .hub-tagl .cs-btn'), pg.evaluate(box, '.topbar-right .tm-open')
        check(bool(tm and tg) and tm[0] < tg[0] and (not ob or tg[0] < ob[0]) and tm[1:] == tg[1:], f'PRODUCT TAG shows after TEAM, before Onboard Team, same height and font as TEAM ({tm}, {tg}, {ob and ob[0]})')
        # review r115.40: the custom button and menu people actually click; the button names its purpose
        sent.clear(); pg.click('.hub-tagl .cs-btn'); pg.click('.hub-tagl .cs-menu li[data-i="2"]'); pg.wait_for_timeout(800)
        al = pg.get_attribute('.hub-tagl .cs-btn', 'aria-label')
        check(pg.input_value('#hub-tag') == TAGS[1]['id'] and any(d.get('action') == 'hub-home' and d.get('tagId') == TAGS[1]['id'] for d in sent) and al == 'Product tag: Pulsar', f'picking a tag in the custom dropdown applies it and the button says "Product tag: …" ({al})')
        pg.select_option('#hub-tag', ''); pg.wait_for_timeout(600)
        # r115.42 (user, 22 Dec 2026): searchable multi-select like TEAM, compact (28px, 12px text, 1px border, no ring, small list rows)
        check(tm and tm[1] <= 30 and tm[2] == '12px', f'TEAM and PRODUCT TAG are compact ({tm})')
        pg.click('.hub-tagl .cs-btn'); pg.wait_for_timeout(200)
        check(pg.evaluate("document.activeElement&&document.activeElement.matches('.hub-tagl .cs-search')"), 'opening the tag list focuses its search box')
        li = pg.evaluate("(()=>{const l=document.querySelector('.hub-tagl .cs-menu li[data-i=\"1\"]'),c=getComputedStyle(l);return [Math.round(l.getBoundingClientRect().height),c.fontSize]})()")
        check(24 <= li[0] <= 26 and li[1] == '12px', f'tag list rows are small but at least 24px (WCAG 2.5.8) ({li})')
        pg.keyboard.type('puls'); pg.wait_for_timeout(100)
        vis = pg.evaluate("[...document.querySelectorAll('.hub-tagl .cs-menu li[data-i]')].filter(l=>!l.hidden).map(l=>l.textContent.replace('✓',''))")
        check(vis == ['All product tags', 'Pulsar'], f'search filters the tag list ({vis})')
        pg.fill('.hub-tagl .cs-search', ''); pg.dispatch_event('.hub-tagl .cs-search', 'input')
        pg.click('.hub-tagl .cs-menu [data-ck="1"]'); pg.click('.hub-tagl .cs-menu [data-ck="2"]')
        ml = pg.text_content('.hub-tagl .cs-menu .cs-ml span')
        sent.clear(); pg.click('.hub-tagl .cs-menu [data-cs-apply]'); pg.wait_for_timeout(900)
        both = ','.join(sorted(t['id'] for t in TAGS)); al = pg.get_attribute('.hub-tagl .cs-btn', 'aria-label')
        check(ml == '2 tags ticked' and pg.evaluate('Hub.tagId') == both and any(d.get('action') == 'hub-home' and d.get('tagId') == both for d in sent) and al == 'Product tag: Kafka + Pulsar', f'ticking two tags and Apply filters by both ({ml}, {al}, {[d.get("tagId") for d in sent if d.get("action") == "hub-home"]})')
        if pg.evaluate("!!document.querySelector('#hub-people')"):
            pg.wait_for_function("document.querySelectorAll('#hub-people li').length>0", timeout=10000); pg.wait_for_timeout(300)
            h3 = pg.evaluate("document.querySelector('#hub-people h3').textContent")
            check('Kafka + Pulsar' in h3, f'the roster heading names both tags ({h3!r})')
        check(pg.evaluate("[...document.getElementById('hub-tag').selectedOptions].map(o=>o.value).join(',')") == both, 'the hidden native select holds both tags')
        pg.select_option('#hub-tag', ''); pg.wait_for_timeout(600)
        # review r115.42: keyboard multi-select: Space ticks, Enter applies the ticked tags
        pg.focus('.hub-tagl .cs-btn'); pg.keyboard.press('ArrowDown'); pg.wait_for_timeout(200); pg.focus('.hub-tagl .cs-btn')
        for k in ('ArrowDown', 'Space', 'ArrowDown', 'Space', 'Enter'): pg.keyboard.press(k); pg.wait_for_timeout(80)
        pg.wait_for_timeout(600)
        check(pg.evaluate('Hub.tagId') == both, f'keyboard: Space ticks two tags and Enter applies both ({pg.evaluate("Hub.tagId")})')
        pg.select_option('#hub-tag', ''); pg.wait_for_timeout(600)
        sent.clear(); pg.select_option('#hub-tag', TAGS[0]['id']); pg.wait_for_timeout(800)
        home = [d for d in sent if d.get('action') == 'hub-home']
        check(home and all(d.get('tagId') == TAGS[0]['id'] for d in home), f'picking a tag reloads Team Hub with tagId ({[d.get("tagId") for d in home]})')
        check(pg.evaluate("document.getElementById('hub-tagl').classList.contains('on')"), 'an active tag is highlighted')
        roster = "[...document.querySelectorAll('#hub-people li b')].map(b=>b.textContent)"
        if pg.evaluate("!!document.querySelector('#hub-people')&&!!Hub.team.key"):
            pg.wait_for_function("document.querySelectorAll('#hub-people li').length>0", timeout=10000); pg.wait_for_timeout(300)
            got = pg.evaluate(roster); h3 = pg.evaluate("document.querySelector('#hub-people h3').textContent")
            check(got == ['Tagged Engineer', 'Team Leader'] and 'Kafka' in h3 and '2 of 3' in h3, f'with a tag the Team Hub roster shows only people with tagged work, plus leaders ({got}, {h3!r})')
            pg.select_option('#hub-tag', ''); pg.wait_for_timeout(800)
            got = pg.evaluate(roster)
            check(len(got) == 3, f'All product tags shows the whole roster again ({got})')
            pg.select_option('#hub-tag', TAGS[0]['id']); pg.wait_for_timeout(800)
            # r115.40 (user, 22 Dec 2026): Edit roster hides people on the Team Hub card only; the tag filter runs after it
            pg.click('#hub-people [data-ros-ed]'); pg.wait_for_selector('.hub-ros-ov', timeout=5000)
            n = pg.evaluate("document.querySelectorAll('.hub-ros-ov [data-ros-id]:checked').length")
            check(n == 3 and pg.evaluate("document.activeElement&&document.activeElement.matches('.hub-ros-ov [data-ros-id]')"), f'Edit roster lists everyone ticked and takes focus ({n})')
            pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
            check(pg.is_hidden('.hub-ros-ov') if pg.query_selector('.hub-ros-ov') else True, 'Escape closes Edit roster without saving')
            sent.clear(); pg.click('#hub-people [data-ros-ed]'); pg.wait_for_selector('.hub-ros-ov')
            pg.uncheck('.hub-ros-ov [data-ros-id="005xx0000000001"]'); pg.click('.hub-ros-ov [data-ros-ok]'); pg.wait_for_timeout(800)
            sv = [d for d in sent if d.get('action') == 'hub-roster-save']
            check(len(sv) == 1 and sv[0].get('hidden') == ['005xx0000000001'] and 'revision' in sv[0] and sv[0].get('revision') is None and sv[0].get('group'), f'Save sends the hidden ids with the revision ({sv})')
            got = pg.evaluate(roster); h3 = pg.evaluate("document.querySelector('#hub-people h3').textContent")
            check(got == ['Team Leader'] and '1 of 2' in h3 and '1 hidden' in h3, f'a hidden person leaves the card before the tag filter; N of M counts the shown people ({got}, {h3!r})')
            pg.click('#hub-people [data-ros-all]'); pg.wait_for_timeout(500)
            got = pg.evaluate(roster); off = pg.evaluate("[...document.querySelectorAll('#hub-people li.hub-ros-off b')].map(b=>b.textContent)")
            check(got == ['Tagged Engineer', 'Team Leader'] and off == ['Tagged Engineer'], f'Show all brings hidden people back, dimmed ({got}, {off})')
            pg.click('#hub-people [data-ros-all]'); pg.wait_for_timeout(300)
            pg.select_option('#hub-tag', ''); pg.wait_for_timeout(800)
            got = pg.evaluate(roster)
            check(got == ['Other Engineer', 'Team Leader'], f'with All product tags the hidden person stays off the card ({got})')
            check(not pg.evaluate("Object.keys(localStorage).some(k=>/ros|showall/i.test(k))"), 'Show all is session-only: nothing new in localStorage')
            pg.click('#hub-people [data-ros-ed]'); pg.wait_for_selector('.hub-ros-ov'); pg.click('.hub-ros-ov [data-ros-set="1"]'); pg.click('.hub-ros-ov [data-ros-ok]'); pg.wait_for_timeout(800)
            check(len(pg.evaluate(roster)) == 3 and ROSTER['hidden'] == [], 'Show everyone and Save clears the setting')
            pg.select_option('#hub-tag', TAGS[0]['id']); pg.wait_for_timeout(800)
        else:
            check(False, 'the fixture team has a Team Hub roster (#hub-people with a group key)')
        sent.clear(); pg.evaluate("Hub.go('sprints')"); pg.wait_for_timeout(1500)
        si = [d for d in sent if d.get('action') in ('sprint-initial', 'sprint-data')]; sh = [d for d in sent if d.get('action') == 'sprint-history']
        check(si and all(d.get('tagId') == TAGS[0]['id'] for d in si), f'Sprints reads carry the tag ({[(d["action"], d.get("tagId")) for d in si]})')
        check(all('tagId' not in d for d in sh), 'sprint history is never sent a tag (it is team-wide)')
        # r115.44 (user, 22 Dec 2026: "Keep this as user saved configuration"): the tag is this user's saved setting per team (browser + backend copy)
        pg.wait_for_timeout(700); k15 = ids[0][:15]
        saved = pg.evaluate("JSON.parse(localStorage.getItem('cfs.hub.tags')||'null')")
        check(saved == {k15: TAGS[0]['id']} and PREF['tags'] == {k15: TAGS[0]['id']}, f'the tag is saved for this user and team, in the browser and the backend copy ({saved}, {PREF["tags"]})')
        check(not pg.evaluate("Object.keys(localStorage).some(k=>k.startsWith('cfs.hub.tag')&&k!=='cfs.hub.tags')"), 'only the one tag setting is stored in the browser')
        pg.reload(); pg.wait_for_function('window.Hub && Hub.teams && Hub.teams.length>=2', timeout=20000)
        pg.evaluate("Hub.setTeam(%s)" % json.dumps(ids[0])); pg.wait_for_function("document.getElementById('hub-tag')&&document.getElementById('hub-tag').value===%s" % json.dumps(TAGS[0]['id']), timeout=10000)
        check(pg.evaluate('Hub.tagId') == TAGS[0]['id'], 'after a reload the saved tag comes back for that team')
        pg.evaluate("localStorage.removeItem('cfs.hub.tags')"); sent.clear(); pg.reload(); pg.wait_for_function('window.Hub && Hub.teams && Hub.teams.length>=2', timeout=20000)
        pg.evaluate("Hub.setTeam(%s)" % json.dumps(ids[0]))
        try: pg.wait_for_function("Hub.tagId===%s" % json.dumps(TAGS[0]['id']), timeout=10000); ok = True
        except Exception: ok = False
        pg.wait_for_timeout(800)
        rd = [(d.get('action'), d.get('tagId')) for d in sent if d.get('action') in ('sprint-initial', 'sprint-data')]
        check(ok and rd and rd[-1][1] == TAGS[0]['id'], f'with browser storage cleared, the backend copy brings the tag back and the page (Sprints) reloads filtered ({rd})')
        # review r115.44: a pick made with only the backend copy never wipes another team's saved tag (the backend merges one team at a time)
        PREF['tags']['0TEEE0000000099'] = TAGS[1]['id']; pg.evaluate("localStorage.removeItem('cfs.hub.tags')"); pg.reload(); pg.wait_for_function('window.Hub && Hub.teams && Hub.teams.length>=2', timeout=20000)
        pg.evaluate("Hub.setTeam(%s)" % json.dumps(ids[0])); pg.wait_for_selector('#hub-tagl:not([hidden])', timeout=10000)
        pg.select_option('#hub-tag', TAGS[1]['id']); pg.wait_for_timeout(900)
        saved = pg.evaluate("JSON.parse(localStorage.getItem('cfs.hub.tags')||'null')")
        check(PREF['tags'] == {k15: TAGS[1]['id'], '0TEEE0000000099': TAGS[1]['id']} and saved == PREF['tags'], f'a new pick is merged: the other team keeps its saved tag ({PREF["tags"]}, {saved})')
        # review r115.44: when the team's tag list cannot be read, the hidden picker never leaves a saved filter on
        LIVE['fail'] = True; pg.evaluate("Hub.setTeam(%s)" % json.dumps(ids[1])); pg.wait_for_timeout(500); sent.clear()
        pg.evaluate("Hub.setTeam(%s)" % json.dumps(ids[0])); pg.wait_for_timeout(1800)
        rd = [(d.get('action'), d.get('tagId')) for d in sent if d.get('action') in ('sprint-initial', 'sprint-data')]
        check(pg.evaluate('Hub.tagId') == '' and pg.is_hidden('#hub-tagl') and rd and rd[-1][1] is None and PREF['tags'].get(k15) == TAGS[1]['id'], f'a failed tag list read clears the filter for now and keeps the saved choice ({rd})')
        LIVE['fail'] = False; pg.evaluate("Hub.setTeam(%s)" % json.dumps(ids[1])); pg.wait_for_timeout(500)
        pg.evaluate("Hub.setTeam(%s)" % json.dumps(ids[0])); pg.wait_for_function("Hub.tagId===%s" % json.dumps(TAGS[1]['id']), timeout=10000)
        pg.select_option('#hub-tag', TAGS[0]['id']); pg.wait_for_timeout(600)
        for page, act in (('sprints', ('sprint-initial', 'sprint-data')), ('bugs', ('hub-bugs',)), ('tds', ('hub-tds',)), ('tests', ('hub-tests',))):
            pg.evaluate("Hub.go('%s')" % page); pg.wait_for_timeout(900); pg.wait_for_selector('#hub-tagl:not([hidden])', timeout=5000)
            pick = None
            if page == 'sprints':  # r115.39 review: a tag change keeps the sprint being viewed, not the default one
                pick = pg.evaluate("(()=>{const s=document.getElementById('sp-sprint');if(!s||!s.options.length)return null;if(s.options.length>1){s.value=s.options[1].value;s.dispatchEvent(new Event('change',{bubbles:true}));}return s.value;})()"); pg.wait_for_timeout(900)
            sent.clear(); pg.select_option('#hub-tag', TAGS[1]['id']); pg.wait_for_timeout(1200)
            got = [d.get('tagId') for d in sent if d.get('action') in act]
            if page == 'sprints':
                check(bool(pick) and (any(d.get('action') == 'sprint-data' and d.get('sprintId') == pick for d in sent) and not any(d.get('action') == 'sprint-initial' for d in sent) and pg.input_value('#sp-sprint') == pick), f'a tag change on Sprints reloads the sprint being viewed ({pick})')
            check(got and all(g == TAGS[1]['id'] for g in got), f'changing the tag on {page} reloads it with the new tag ({got})')
            pg.select_option('#hub-tag', TAGS[0]['id']); pg.wait_for_timeout(600)
        # r115.39 review: a saved tag found inactive on the team check also reloads Sprints, without the tag
        pg.evaluate("Hub.go('sprints')"); pg.wait_for_timeout(900)
        pg.evaluate("Hub.setTeam(%s)" % json.dumps(ids[1])); pg.wait_for_timeout(900)
        LIVE['tags'] = TAGS[1:]; sent.clear()
        pg.evaluate("Hub.setTeam(%s)" % json.dumps(ids[0])); pg.wait_for_timeout(1800)
        sd = [d for d in sent if d.get('action') in ('sprint-initial', 'sprint-data')]
        check(sd and 'tagId' not in sd[-1] and pg.input_value('#hub-tag') == '', f'an inactive saved tag is dropped and Sprints reloads without it ({[(d["action"], d.get("tagId")) for d in sd]})')
        LIVE['tags'] = TAGS; pg.evaluate("Hub.setTeam(%s)" % json.dumps(ids[1])); pg.wait_for_timeout(500)
        pg.evaluate("Hub.setTeam(%s)" % json.dumps(ids[0])); pg.wait_for_selector('#hub-tag option[value="%s"]' % TAGS[0]['id'], state='attached', timeout=10000)
        pg.select_option('#hub-tag', TAGS[0]['id']); pg.wait_for_timeout(600)
        pg.evaluate("Hub.go('home')"); pg.wait_for_timeout(400)
        pg.evaluate("Hub.setTeam(%s)" % json.dumps(ids)); pg.wait_for_timeout(600)
        check(pg.is_hidden('#hub-tagl'), 'several teams: the tag select is hidden')
        sent.clear(); pg.evaluate("Hub.bust()"); pg.evaluate("Hub.setTeam(%s)" % json.dumps(ids)); pg.wait_for_timeout(600)
        check(all('tagId' not in d for d in sent), 'several teams: no tag is sent')
        pg.evaluate("Hub.setTeam(%s)" % json.dumps(ids[0])); pg.wait_for_selector('#hub-tagl:not([hidden])', timeout=10000)
        check(pg.input_value('#hub-tag') == TAGS[0]['id'], 'picking the team again brings its tag back for this session')
        pg.select_option('#hub-tag', ''); pg.wait_for_timeout(300)
        check(pg.input_value('#hub-tag') == '' and not pg.evaluate("document.getElementById('hub-tagl').classList.contains('on')"), 'All product tags clears the filter')
        # side-menu handle: floats/pulls while idle, stops on hover and with reduced motion
        has = pg.evaluate("!!document.querySelector('.rail-tab')")
        if has:
            an = pg.evaluate("getComputedStyle(document.querySelector('.rail-tab')).animationName")
            check(an == 'railPull', f'the side-menu handle runs the pull animation ({an})')
            pg.wait_for_timeout(1400); pg.screenshot(path=str(Path('/tmp') / 'r115.39-rail.png'))
            it = pg.evaluate("[getComputedStyle(document.querySelector('.rail-tab')).animationIterationCount, getComputedStyle(document.querySelector('.rail-tab'),'::after').animationIterationCount]")
            check(it == ['4', '4'], f'the handle animation runs a few times and then stops (WCAG 2.2.2) ({it})')
            pg.evaluate("document.querySelector('.rail-edge').dispatchEvent(new MouseEvent('mouseenter'))"); pg.wait_for_timeout(150)
            check(pg.evaluate("document.querySelector('.rail-edge').classList.contains('gone') && getComputedStyle(document.querySelector('.rail-tab')).animationName") == 'none', 'once the side menu opens (rail-edge.gone) the handle stops animating')
            check(pg.evaluate("getComputedStyle(document.querySelector('.rail-tab'),'::after').opacity") == '0', 'with the animation off the ring is hidden, not a solid outline')
        else:
            check(False, 'the side-menu handle (.rail-tab) is on the page')
        # r115.41 (user, 22 Dec 2026: "broken bar floating, it must be seamless"): while it animates the handle stays attached to the left edge
        fp = b.new_context(viewport={'width': 1500, 'height': 950}).new_page()
        fp.goto(f'http://127.0.0.1:{port}/#/home'); fp.wait_for_selector('.rail-tab', timeout=20000)
        smp = fp.evaluate("""new Promise(r=>{const t=document.querySelector('.rail-tab'),edge=()=>document.querySelector('.rail-edge').getBoundingClientRect().left,out=[];const s=performance.now();
          (function f(){const b=t.getBoundingClientRect(),c=getComputedStyle(t),a=getComputedStyle(t,'::after');out.push([Math.round((b.left-edge())*10)/10,Math.round(b.width),c.transform,a.borderTopWidth]);performance.now()-s<4200?setTimeout(f,60):r(out);})();})""")
        widths = sorted({w for _, w, _, _ in smp})
        check(all(abs(l) <= 0.5 and tr == 'none' and bw == '0px' for l, _, tr, bw in smp) and widths[-1] > widths[0], f'the handle stays flush with the left edge while it pulls (it widens, never moves or shows an outline) (left {sorted({x[0] for x in smp})}, widths {widths[0]}-{widths[-1]}, {sorted({x[2] for x in smp})[:2]}, {sorted({x[3] for x in smp})})')
        fp.screenshot(path='/tmp/r115.41-rail.png', clip={'x': 0, 'y': 0, 'width': 120, 'height': 950})
        fp.context.close()
        rm = b.new_context(viewport={'width': 1500, 'height': 950}, reduced_motion='reduce').new_page()
        rm.goto(f'http://127.0.0.1:{port}/#/home'); rm.wait_for_function('window.Hub && Hub.teams && Hub.teams.length>=2', timeout=20000)
        check(rm.evaluate("(()=>{const t=document.querySelector('.rail-tab');return !t||getComputedStyle(t).animationName==='none';})()"), 'reduced motion: no handle animation')
        check(rm.evaluate("(()=>{const t=document.querySelector('.rail-tab');return !t||getComputedStyle(t,'::after').opacity==='0';})()"), 'reduced motion: no static ring outline')
        check(not errs, f'no page errors ({errs[:1]})')
        b.close()
finally:
    srv.kill()
sys.exit(1 if fails else 0)
