#!/usr/bin/env python3
"""Build the Executive Slides PowerPoint template from the readout deck (run once per template change).

    python3 -I scripts/build_xs_template.py "<path to the readout .pptx>"   [--embed-sfdc-fonts: also embed Avant Garde Demi SFDC;
                                                                              off by default because the repo is public]

Keeps only what the export needs from the source deck: the slide master, theme, the title / team / closing layouts,
their pictures and the embedded fonts they use, plus the title, team and "Thank you" slides as token templates.
Every position is scaled to PowerPoint widescreen (13.333 x 7.5 in): the source is 10 x 5.625 in and both are 16:9,
so the factor is 4/3 on both axes. Text sizes are not scaled, so each panel holds about a third more text.

Writes (public/ is flat, everything is prefixed xs-):
  public/xs-template.js   window.XS_TPL: package parts (XML strings; fonts base64), loaded only when exporting
  public/xs-layouts.js    window.XS_LAYOUTS: the layout art (pictures + freeform shapes) for the in-app slides
  public/xs-<image>.png   layout pictures, downscaled to what a 13.333 in slide needs (shared by both)
No GUS or user data is read; the source deck is only parsed (python -I, stdlib only; images resized with macOS sips).
"""
import base64, json, re, shutil, subprocess, sys, tempfile, zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
PUB = ROOT / 'public'
K = 4 / 3                      # 9144000 x 5143500 -> 12192000 x 6858000
W, H = 12192000, 6858000
NS = {'a': 'http://schemas.openxmlformats.org/drawingml/2006/main',
      'p': 'http://schemas.openxmlformats.org/presentationml/2006/main',
      'r': 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'}
RID = '{%s}embed' % NS['r']
MAXPX = 1400                   # longest edge kept for layout pictures


def scale_xml(s):
    """Scale every position/size in DrawingML transforms (off/ext/chOff/chExt) and the slide size by 4/3."""
    def num(m):
        return '%s="%d"' % (m.group(1), round(int(m.group(2)) * K))
    def tag(m):
        return re.sub(r'\b(x|y|cx|cy)="(-?\d+)"', num, m.group(0))
    s = re.sub(r'<a:(?:off|ext|chOff|chExt)\b[^>]*/>', tag, s)
    s = re.sub(r'<p:sldSz\b[^>]*/>', tag, s)
    return s


def rels_of(z, part):
    p = Path(part)
    rp = str(p.parent / '_rels' / (p.name + '.rels'))
    if rp not in z.namelist():
        return rp, {}
    out = {}
    for r in ET.fromstring(z.read(rp)).iter('{http://schemas.openxmlformats.org/package/2006/relationships}Relationship'):
        out[r.get('Id')] = (r.get('Type').rsplit('/', 1)[-1], r.get('Target'))
    return rp, out


def norm(base, target):
    parts = []
    for seg in (str(Path(base).parent) + '/' + target).split('/'):
        if seg == '..':
            parts.pop()
        elif seg and seg != '.':
            parts.append(seg)
    return '/'.join(parts)


def theme_colors(xml):
    t = ET.fromstring(xml)
    out = {}
    cs = t.find('.//a:clrScheme', NS)
    for c in list(cs):
        name = c.tag.split('}')[1]
        v = c.find('a:srgbClr', NS)
        s = c.find('a:sysClr', NS)
        out[name] = (v.get('val') if v is not None else (s.get('lastClr') if s is not None else '000000'))
    out['lt1'] = out.get('lt1', 'FFFFFF'); out['dk1'] = out.get('dk1', '000000')
    out['bg1'] = out['lt1']; out['tx1'] = out['dk1']; out['bg2'] = out.get('lt2', 'FFFFFF'); out['tx2'] = out.get('dk2', '000000')
    return out


def fill_of(sppr, colors):
    sf = sppr.find('a:solidFill', NS)
    if sf is None:
        return None
    c = sf.find('a:srgbClr', NS)
    if c is not None:
        return '#' + c.get('val')
    c = sf.find('a:schemeClr', NS)
    if c is not None:
        return '#' + colors.get(c.get('val'), 'FFFFFF')
    return None


def path_d(path, ox, oy, sx, sy, flipH, flipV, wbox, hbox):
    """custGeom path -> SVG path in slide EMU."""
    pw = float(path.get('w') or 1); ph = float(path.get('h') or 1)
    def pt(p):
        x = float(p.get('x')) / pw; y = float(p.get('y')) / ph
        if flipH: x = 1 - x
        if flipV: y = 1 - y
        return '%d %d' % (round(ox + x * wbox), round(oy + y * hbox))
    d = []
    for c in list(path):
        n = c.tag.split('}')[1]
        pts = c.findall('a:pt', NS)
        if n == 'moveTo': d.append('M' + pt(pts[0]))
        elif n == 'lnTo': d.append('L' + pt(pts[0]))
        elif n == 'cubicBezTo': d.append('C' + ','.join(pt(p) for p in pts))
        elif n == 'quadBezTo': d.append('Q' + ','.join(pt(p) for p in pts))
        elif n == 'close': d.append('Z')
    return ''.join(d)


def layout_art(xml, rels, media_name, colors):
    """Pictures and freeforms of a layout (placeholders and text are skipped), in scaled slide EMU, paint order."""
    root = ET.fromstring(xml)
    tree = root.find('.//p:cSld/p:spTree', NS)
    art = []
    def walk(node, tf):
        for el in list(node):
            n = el.tag.split('}')[1]
            if n == 'grpSp':
                x = el.find('p:grpSpPr/a:xfrm', NS)
                o, e, co, ce = (x.find('a:' + k, NS) for k in ('off', 'ext', 'chOff', 'chExt'))
                ox, oy, ex, ey = (int(o.get('x')), int(o.get('y')), int(e.get('cx')), int(e.get('cy')))
                cx0, cy0, cex, cey = (int(co.get('x')), int(co.get('y')), int(ce.get('cx')) or 1, int(ce.get('cy')) or 1)
                def child(px, py, pw, ph, tf=tf, ox=ox, oy=oy, ex=ex, ey=ey, cx0=cx0, cy0=cy0, cex=cex, cey=cey):
                    return tf(ox + (px - cx0) * ex / cex, oy + (py - cy0) * ey / cey, pw * ex / cex, ph * ey / cey)
                walk(el, child)
            elif n in ('pic', 'sp'):
                if el.find('.//p:nvPr/p:ph', NS) is not None:
                    continue
                sppr = el.find('p:spPr', NS)
                x = sppr.find('a:xfrm', NS) if sppr is not None else None
                if x is None:
                    continue
                o, e = x.find('a:off', NS), x.find('a:ext', NS)
                X, Y, Wd, Ht = tf(int(o.get('x')), int(o.get('y')), int(e.get('cx')), int(e.get('cy')))
                X, Y, Wd, Ht = X * K, Y * K, Wd * K, Ht * K
                if X >= W or Y >= H or X + Wd <= 0 or Y + Ht <= 0:
                    continue
                fh, fv = x.get('flipH') == '1', x.get('flipV') == '1'
                if n == 'pic':
                    b = el.find('.//a:blip', NS)
                    target = rels.get(b.get(RID), (None, None))[1] if b is not None else None
                    if not target:
                        continue
                    art.append({'t': 'img', 'src': media_name(target), 'x': round(X), 'y': round(Y), 'w': round(Wd), 'h': round(Ht), 'fh': fh})
                else:
                    geo = sppr.find('a:custGeom', NS)
                    fill = fill_of(sppr, colors)
                    if geo is None or not fill:
                        continue
                    d = ''.join(path_d(p, X, Y, 1, 1, fh, fv, Wd, Ht) for p in geo.findall('.//a:path', NS))
                    art.append({'t': 'path', 'd': d, 'fill': fill})
    walk(tree, lambda x, y, w, h: (x, y, w, h))
    bg = root.find('.//p:bg//a:srgbClr', NS)
    return {'bg': '#' + (bg.get('val') if bg is not None else 'FFFFFF'), 'art': art}


def boxes(xml, ids):
    """Scaled slide-EMU rectangles of the named shapes (Google Shape;<id>;...), through any group transforms."""
    root = ET.fromstring(xml); out = {}
    def walk(node, tf):
        for el in list(node):
            n = el.tag.split('}')[1]
            if n == 'grpSp':
                x = el.find('p:grpSpPr/a:xfrm', NS)
                o, e, co, ce = (x.find('a:' + k, NS) for k in ('off', 'ext', 'chOff', 'chExt'))
                v = [int(o.get('x')), int(o.get('y')), int(e.get('cx')), int(e.get('cy')), int(co.get('x')), int(co.get('y')), int(ce.get('cx')) or 1, int(ce.get('cy')) or 1]
                walk(el, lambda px, py, pw, ph, tf=tf, v=v: tf(v[0] + (px - v[4]) * v[2] / v[6], v[1] + (py - v[5]) * v[3] / v[7], pw * v[2] / v[6], ph * v[3] / v[7]))
            elif n == 'sp':
                nm = el.find('p:nvSpPr/p:cNvPr', NS).get('name') or ''
                m = re.match(r'Google Shape;(\d+);', nm)
                if not m or m.group(1) not in ids:
                    continue
                x = el.find('p:spPr/a:xfrm', NS); o, e = x.find('a:off', NS), x.find('a:ext', NS)
                X, Y, Wd, Ht = tf(int(o.get('x')), int(o.get('y')), int(e.get('cx')), int(e.get('cy')))
                out[ids[m.group(1)]] = [round(X * K), round(Y * K), round(Wd * K), round(Ht * K)]
    walk(root.find('.//p:cSld/p:spTree', NS), lambda x, y, w, h: (x, y, w, h))
    return out


def resize(src_bytes, out, disp_w_emu, disp_h_emu):
    """Keep enough pixels for the largest on-slide use at ~120 dpi, capped at MAXPX."""
    tmp = Path(tempfile.mkdtemp()) / 'i.png'
    tmp.write_bytes(src_bytes)
    need = max(disp_w_emu, disp_h_emu) / 914400 * 120
    info = subprocess.check_output(['sips', '-g', 'pixelWidth', '-g', 'pixelHeight', str(tmp)], text=True)
    pw = int(re.search(r'pixelWidth: (\d+)', info).group(1)); ph = int(re.search(r'pixelHeight: (\d+)', info).group(1))
    edge = max(pw, ph); target = int(min(MAXPX, max(64, need * edge / max(pw if disp_w_emu >= disp_h_emu else ph, 1))))
    if target < edge:
        subprocess.check_call(['sips', '-Z', str(target), str(tmp), '--out', str(out)], stdout=subprocess.DEVNULL)
    else:
        shutil.copy(tmp, out)
    if out.stat().st_size > len(src_bytes):   # sips re-encodes larger at times: keep the original then
        out.write_bytes(src_bytes)
    shutil.rmtree(tmp.parent, ignore_errors=True)


def tokenise_team(xml):
    """Team slide (source slide 2): visible again, panel texts replaced by tokens the browser fills."""
    xml = xml.replace(' show="0"', '')
    def body(xml, shape_id, token):
        i = xml.index('name="Google Shape;%s;' % shape_id)
        a = xml.index('<p:txBody>', i); b = xml.index('</p:txBody>', a)
        seg = xml[a:b]
        bp = seg.index('<a:lstStyle/>') + len('<a:lstStyle/>')
        return xml[:a] + seg[:bp] + token + xml[b:]
    def runs(xml, shape_id, token):
        i = xml.index('name="Google Shape;%s;' % shape_id)
        a = xml.index('<a:p>', i); b = xml.index('</p:txBody>', a)
        return xml[:a] + token + xml[b:]
    title_i = xml.index('<a:t>Team</a:t>')
    xml = xml[:title_i] + '<a:t>{{TITLE}}</a:t>' + xml[title_i + len('<a:t>Team</a:t>'):]
    # the body text boxes: wins 110, risks 113, plans 116; headers: wins 111, risks 114, plans 117
    for sid, tok in (('110', '{{WINS}}'), ('113', '{{RISKS}}'), ('116', '{{PLANS}}')):
        xml = body(xml, sid, tok)
    for sid, tok in (('111', '{{WINS_T}}'), ('114', '{{RISK_T}}'), ('117', '{{PLANS_T}}')):
        xml = runs(xml, sid, tok)
    # headers keep the template run format: capture it from the source before replacing
    return xml


HEAD_RUN = ('<a:r><a:rPr lang="en" sz="{sz}"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:latin typeface="Avant Garde Demi SFDC"/>'
            '<a:ea typeface="Avant Garde Demi SFDC"/><a:cs typeface="Avant Garde Demi SFDC"/><a:sym typeface="Avant Garde Demi SFDC"/></a:rPr><a:t>{text}</a:t></a:r>')


def main(src):
    z = zipfile.ZipFile(src)
    names = z.namelist()
    pres_rels_p, pres_rels = rels_of(z, 'ppt/presentation.xml')
    slides = [norm('ppt/presentation.xml', t) for (k, t) in pres_rels.values() if k == 'slide']
    slides.sort(key=lambda p: int(re.search(r'(\d+)\.xml$', p).group(1)))
    title_s, team_s, thanks_s = 'ppt/slides/slide1.xml', 'ppt/slides/slide2.xml', 'ppt/slides/slide15.xml'
    assert b'Thank you' in z.read(thanks_s) and b'<a:t>Team</a:t>' in z.read(team_s), 'unexpected template slides'
    def layout_of(slide):
        _, r = rels_of(z, slide)
        return next(norm(slide, t) for (k, t) in r.values() if k == 'slideLayout')
    lay = {'title': layout_of(title_s), 'team': layout_of(team_s), 'thanks': layout_of(thanks_s)}
    master = 'ppt/slideMasters/slideMaster1.xml'
    theme = next(norm(master, t) for (k, t) in rels_of(z, master)[1].values() if k == 'theme')
    colors = theme_colors(z.read(theme))

    parts, media_use = {}, {}
    def media_name(target):
        return 'xs-' + Path(target).stem + '.png'
    # layouts renamed slideLayout1..3, their pictures renamed xs-imageN.png
    L = {}
    for i, kind in enumerate(('title', 'team', 'thanks'), 1):
        p = lay[kind]
        rp, r = rels_of(z, p)
        xml = z.read(p).decode('utf8')
        rel_xml = z.read(rp).decode('utf8')
        for rid, (k, t) in r.items():
            if k == 'image':
                full = norm(p, t)
                rel_xml = rel_xml.replace('Target="%s"' % t, 'Target="../media/%s"' % media_name(t))
                media_use.setdefault(full, (0, 0))
        rel_xml = re.sub(r'Target="[^"]*slideMaster\d+\.xml"', 'Target="../slideMasters/slideMaster1.xml"', rel_xml)
        parts['ppt/slideLayouts/slideLayout%d.xml' % i] = scale_xml(xml)
        parts['ppt/slideLayouts/_rels/slideLayout%d.xml.rels' % i] = rel_xml
        art = layout_art(xml, r, lambda t: media_name(t), colors)
        for a in art['art']:
            if a['t'] == 'img':
                full = next(norm(p, t) for (k, t) in r.values() if k == 'image' and media_name(t) == a['src'])
                w0, h0 = media_use.get(full, (0, 0)); media_use[full] = (max(w0, a['w']), max(h0, a['h']))
        L[kind] = art
    # master: only our three layouts
    mx = z.read(master).decode('utf8')
    # layout ids must be unique across the master id too: number them after the master's id (presentation.xml sldMasterId)
    mid = int(re.search(r'<p:sldMasterId id="(\d+)"', z.read('ppt/presentation.xml').decode('utf8')).group(1))
    mx = re.sub(r'<p:sldLayoutIdLst>.*?</p:sldLayoutIdLst>', '<p:sldLayoutIdLst>' + ''.join(
        '<p:sldLayoutId id="%d" r:id="rId%d"/>' % (mid + i, i) for i in (1, 2, 3)) + '</p:sldLayoutIdLst>', mx, flags=re.S)
    _, mr = rels_of(z, master)
    for k, t in mr.values():
        assert k in ('slideLayout', 'theme'), 'master has a %s relationship; extend the builder' % k
    parts[master] = scale_xml(mx)
    RT = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/'
    parts['ppt/slideMasters/_rels/slideMaster1.xml.rels'] = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + ''.join('<Relationship Id="rId%d" Type="%sslideLayout" Target="../slideLayouts/slideLayout%d.xml"/>' % (i, RT, i) for i in (1, 2, 3))
        + '<Relationship Id="rId4" Type="%stheme" Target="../theme/theme1.xml"/></Relationships>' % RT)
    parts['ppt/theme/theme1.xml'] = z.read(theme).decode('utf8')
    for extra in ('ppt/presProps.xml', 'ppt/viewProps.xml', 'ppt/tableStyles.xml'):
        if extra in names:
            parts[extra] = z.read(extra).decode('utf8')
    # presentation.xml: keep its text styles and embedded fonts, drop notes master and slides (the browser writes sldIdLst)
    px = z.read('ppt/presentation.xml').decode('utf8')
    px = re.sub(r'<p:notesMasterIdLst>.*?</p:notesMasterIdLst>', '', px, flags=re.S)
    px = re.sub(r'<p:sldIdLst>.*?</p:sldIdLst>', '{{SLDIDS}}', px, flags=re.S)
    px = re.sub(r'<p:sldMasterId id="(\d+)" r:id="[^"]+"/>', r'<p:sldMasterId id="\1" r:id="rIdM"/>', px)
    used = set(re.findall(r'typeface="([^"]+)"', ''.join(parts.values()) + z.read(team_s).decode('utf8') + z.read(title_s).decode('utf8')))
    fonts, font_rels = {}, []
    def keep_font(m):
        face = re.search(r'typeface="([^"]+)"', m.group(0)).group(1)
        if face not in used or ('SFDC' in face and '--embed-sfdc-fonts' not in sys.argv):
            return ''   # Salesforce-licensed faces are not published in this public repo (installed on Salesforce laptops)
        def rid(mm):
            k, t = pres_rels[mm.group(1)]
            full = norm('ppt/presentation.xml', t)
            nid = 'rIdF%d' % (len(font_rels) + 1)
            font_rels.append((nid, t)); fonts[full] = base64.b64encode(z.read(full)).decode()
            return 'r:id="%s"' % nid
        return re.sub(r'r:id="([^"]+)"', rid, m.group(0))
    px = re.sub(r'<p:embeddedFont>.*?</p:embeddedFont>', keep_font, px, flags=re.S)
    px = px.replace('<p:embeddedFontLst></p:embeddedFontLst>', '')
    parts['ppt/presentation.xml'] = scale_xml(px)
    parts['@presRelsFonts'] = ''.join('<Relationship Id="%s" Type="%sfont" Target="%s"/>' % (i, RT, t) for i, t in font_rels)
    # slide templates
    parts['@slideTitle'] = scale_xml(z.read(title_s).decode('utf8'))
    parts['@slideTeam'] = scale_xml(tokenise_team(z.read(team_s).decode('utf8')))
    parts['@slideThanks'] = scale_xml(z.read(thanks_s).decode('utf8'))
    parts['@headRun'] = HEAD_RUN
    t = parts['@slideTitle']
    i = t.index('<a:t>GCP App Teams </a:t>'); t = t[:i] + '<a:t>{{TITLE}}</a:t>' + t[i + len('<a:t>GCP App Teams </a:t>'):]
    t = re.sub(r'<a:r><a:rPr lang="en" sz="2400"/><a:t>266 Release </a:t></a:r><a:r><a:rPr lang="en" sz="2400"/><a:t>Readout</a:t></a:r>', '<a:r><a:rPr lang="en" sz="2400"/><a:t>{{SUB}}</a:t></a:r>', t)
    assert '{{SUB}}' in t, 'title slide text changed; update the builder'
    parts['@slideTitle'] = t
    for tok in ('{{TITLE}}', '{{WINS}}', '{{PLANS}}', '{{RISKS}}', '{{WINS_T}}', '{{PLANS_T}}', '{{RISK_T}}'):
        assert tok in parts['@slideTeam'], tok
    # [Content_Types] defaults we need
    ct = z.read('[Content_Types].xml').decode('utf8')
    parts['@ctDefaults'] = ''.join(re.findall(r'<Default [^>]+/>', ct))
    # pictures
    media = []
    for full, (w, h) in sorted(media_use.items()):
        out = PUB / media_name(full)
        resize(z.read(full), out, w or W, h or H)
        media.append(media_name(full))
    # old xs-image*.png that are no longer used
    for old in PUB.glob('xs-image*.png'):
        if old.name not in media:
            old.unlink()
    L['teamBoxes'] = boxes(z.read(team_s).decode('utf8'), {'108': 'title', '110': 'wins', '111': 'winsHead', '113': 'risk', '114': 'riskHead', '116': 'plans', '117': 'plansHead'})
    L['titleBoxes'] = boxes(z.read(title_s).decode('utf8'), {'103': 'title'})
    L['thanksBoxes'] = boxes(z.read(thanks_s).decode('utf8'), {'309': 'title'})
    tpl = {'size': [W, H], 'parts': parts, 'fonts': fonts, 'media': media, 'source': Path(src).name}
    (PUB / 'xs-template.js').write_text('/* Generated by scripts/build_xs_template.py from "%s": do not edit. */\nwindow.XS_TPL=%s;\n' % (Path(src).name.replace('*/', ''), json.dumps(tpl, separators=(',', ':'))))
    (PUB / 'xs-layouts.js').write_text('/* Generated by scripts/build_xs_template.py: layout art of the readout template (EMU on a %dx%d slide). */\nwindow.XS_LAYOUTS=%s;\n' % (W, H, json.dumps({'size': [W, H], **L}, separators=(',', ':'))))
    print('template parts:', len(parts), 'fonts:', len(fonts), 'media:', ', '.join(media))
    print('xs-template.js %d KB, xs-layouts.js %d KB, media %d KB' % ((PUB / 'xs-template.js').stat().st_size // 1024, (PUB / 'xs-layouts.js').stat().st_size // 1024, sum((PUB / m).stat().st_size for m in media) // 1024))


if __name__ == '__main__':
    main(sys.argv[1])
