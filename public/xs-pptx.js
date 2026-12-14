/* Executive Slides V2 -> PowerPoint (.pptx), also the file Google Slides imports (user, 14 Dec 2026: "Provide option to download slides
 * (both v1 and v2) as google slides/pptx format").
 * The V2 deck is rendered from its own standalone HTML export in a hidden frame at 1600 x 900 (no scripts run in it), and every visible box
 * becomes an editable PowerPoint shape at the same place: filled / bordered boxes become rectangles (rounded, with gradients), each text block
 * becomes a text box with its own fonts, sizes, colours and bold, and pictures are embedded. 1 CSS px = 7620 EMU = 0.6 pt on a 13.333 in
 * widescreen slide. Uses window.PlanIO.zip; window.XSPptx = {fromSlides(slides), fromHtml(html)}. */
(function(){
  'use strict';
  const W=1600,H=900,EMU=12192000/W,PT=0.6;
  const xe=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,'');
  const E=v=>Math.round(v*EMU);
  /* rgb()/rgba() -> {hex, a} or null when transparent */
  function col(c){const m=String(c||'').match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/);if(!m)return null;
    let a=m[4]==null?1:m[4].endsWith('%')?parseFloat(m[4])/100:parseFloat(m[4]);if(!(a>0.003))return null;
    return {hex:[m[1],m[2],m[3]].map(x=>Math.max(0,Math.min(255,Math.round(+x))).toString(16).padStart(2,'0')).join('').toUpperCase(),a};}
  const clr=c=>`<a:srgbClr val="${c.hex}">${c.a<0.999?`<a:alpha val="${Math.round(c.a*100000)}"/>`:''}</a:srgbClr>`;
  const solid=c=>`<a:solidFill>${clr(c)}</a:solidFill>`;
  /* the colour stops of a CSS gradient (computed style gives rgb()/rgba()) */
  function stops(g){const cs=[...g.matchAll(/rgba?\([^)]*\)(?:\s+(-?[\d.]+)%)?/g)].map(m=>({c:col(m[0])||{hex:'FFFFFF',a:0.001},p:m[1]==null?null:parseFloat(m[1])}));
    cs.forEach((s,i)=>{if(s.p==null)s.p=cs.length===1?0:i/(cs.length-1)*100;});return cs;}
  function gradFill(bg){
    const lin=bg.match(/linear-gradient\((.*)\)/),rad=bg.match(/radial-gradient\((.*)\)/);if(!lin&&!rad)return '';
    const st=stops(bg);if(!st.length)return '';
    const gs='<a:gsLst>'+st.map(s=>`<a:gs pos="${Math.round(Math.max(0,Math.min(100,s.p))*1000)}">${clr(s.c)}</a:gs>`).join('')+'</a:gsLst>';
    if(rad)return `<a:gradFill rotWithShape="1">${gs}<a:path path="circle"><a:fillToRect l="85000" t="0" r="15000" b="100000"/></a:path></a:gradFill>`;
    let deg=180;const a=lin[1].match(/^\s*(-?[\d.]+)deg/),to=lin[1].match(/^\s*to\s+([a-z ]+)/);
    if(a)deg=parseFloat(a[1]);else if(to)deg={top:0,right:90,bottom:180,left:270,'top right':45,'right top':45,'bottom right':135,'right bottom':135,'bottom left':225,'left bottom':225,'top left':315,'left top':315}[to[1].trim()]??180;
    return `${'<a:gradFill rotWithShape="1">'}${gs}<a:lin ang="${Math.round(((deg-90)%360+360)%360*60000)}" scaled="0"/></a:gradFill>`;
  }
  const geom=(w,h,r)=>r>0.5?`<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${Math.round(Math.min(50000,r/Math.max(1,Math.min(w,h))*100000))}"/></a:avLst></a:prstGeom>`:'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
  const xfrm=(x,y,w,h)=>`<a:xfrm><a:off x="${E(x)}" y="${E(y)}"/><a:ext cx="${Math.max(1,E(w))}" cy="${Math.max(1,E(h))}"/></a:xfrm>`;
  const INLINE=/^(inline|contents)$/;
  const hidden=cs=>cs.display==='none'||cs.visibility==='hidden'||parseFloat(cs.opacity)===0;
  /* A text block: an element whose content is text and inline elements only (a flex or grid child counts as a block of its own). */
  function textBlock(el,win){let any=false;
    for(const c of el.childNodes){if(c.nodeType===3){if(c.nodeValue.trim())any=true;continue;}if(c.nodeType!==1)continue;
      const cs=win.getComputedStyle(c);if(hidden(cs))continue;if(c.tagName==='BR')continue;if(c.tagName==='IMG'||!INLINE.test(cs.display))return false;if(c.textContent.trim())any=true;}
    return any;}
  /* runs of a text block: [{paragraph:[{t, style}]}] */
  function runs(el,win){const paras=[[]];
    const walk=n=>{for(const c of n.childNodes){
      if(c.nodeType===3){const cs=win.getComputedStyle(c.parentElement);let t=c.nodeValue.replace(/\s+/g,' ');if(cs.textTransform==='uppercase')t=t.toUpperCase();if(t)paras[paras.length-1].push({t,cs});}
      else if(c.nodeType===1){const cs=win.getComputedStyle(c);if(hidden(cs))continue;if(c.tagName==='BR'){paras.push([]);continue;}walk(c);}}};
    walk(el);
    return paras.map(p=>{if(p.length){p[0].t=p[0].t.replace(/^\s+/,'');p[p.length-1].t=p[p.length-1].t.replace(/\s+$/,'');}return p.filter(r=>r.t);}).filter(p=>p.length);}
  const face=cs=>{const f=String(cs.fontFamily||'').split(',').map(x=>x.trim().replace(/^["']|["']$/g,'')).find(x=>x&&!/^(-apple-system|system-ui|BlinkMacSystemFont|sans-serif|serif)$/i.test(x))||'Arial';return /^SF Sans$/i.test(f)?'Salesforce Sans':f;};
  function runX(r,k){const cs=r.cs,sz=Math.max(100,Math.round(parseFloat(cs.fontSize)*k*PT*100)),c=col(cs.color)||{hex:'000000',a:1},f=xe(face(cs)),ls=parseFloat(cs.letterSpacing);
    return `<a:r><a:rPr lang="en-US" sz="${sz}"${parseInt(cs.fontWeight,10)>=600?' b="1"':''}${cs.fontStyle==='italic'?' i="1"':''}${/underline/.test(cs.textDecorationLine||'')?' u="sng"':''}${ls?` spc="${Math.round(ls*k*PT*100)}"`:''} dirty="0">${solid(c)}<a:latin typeface="${f}"/><a:ea typeface="${f}"/><a:cs typeface="${f}"/></a:rPr><a:t>${xe(r.t)}</a:t></a:r>`;}

  /** One slide element (laid out at 1600 x 900) -> {xml, media:[{name, bytes}]} */
  function slideXml(slide,win,imgNo){
    const o=slide.getBoundingClientRect(),k=W/o.width,items=[],media=[];let id=2;
    const rel=r=>({x:(r.left-o.left)*k,y:(r.top-o.top)*k,w:r.width*k,h:r.height*k});
    const inSlide=b=>b.w>0.5&&b.h>0.5&&b.x<W&&b.y<H&&b.x+b.w>0&&b.y+b.h>0;
    const shape=(b,fill,ln,r,name)=>{const x0=Math.max(0,b.x),y0=Math.max(0,b.y);b={x:x0,y:y0,w:Math.min(W,b.x+b.w)-x0,h:Math.min(H,b.y+b.h)-y0};if(!(b.w>0.5&&b.h>0.5))return;   // clipped to the slide: PowerPoint shows what bleeds off the edge
      items.push(`<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name} ${id++}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(b.x,b.y,b.w,b.h)}${geom(b.w,b.h,r)}${fill||'<a:noFill/>'}${ln||'<a:ln><a:noFill/></a:ln>'}</p:spPr></p:sp>`);};
    const box=(el,cs,b)=>{
      const bg=col(cs.backgroundColor),g=cs.backgroundImage&&cs.backgroundImage!=='none'?gradFill(cs.backgroundImage):'';
      const sides=['Top','Right','Bottom','Left'].map(s=>({w:parseFloat(cs['border'+s+'Width'])||0,c:cs['border'+s+'Style']==='none'?null:col(cs['border'+s+'Color'])}));
      const all=sides.every(s=>s.w>0&&s.c&&s.c.hex===sides[0].c.hex&&Math.abs(s.w-sides[0].w)<0.5);
      const r=parseFloat(cs.borderTopLeftRadius)||0;
      if(bg||g||all)shape(b,g||(bg?solid(bg):''),all?`<a:ln w="${E(sides[0].w*k)}">${solid(sides[0].c)}</a:ln>`:'',r*k,'Box');
      if(!all)sides.forEach((s,i)=>{if(!(s.w>0.4&&s.c))return;const t=s.w*k;shape(i===0?{x:b.x,y:b.y,w:b.w,h:t}:i===2?{x:b.x,y:b.y+b.h-t,w:b.w,h:t}:i===1?{x:b.x+b.w-t,y:b.y,w:t,h:b.h}:{x:b.x,y:b.y,w:t,h:b.h},solid(s.c),'',0,'Line');});
      const ins=cs.boxShadow&&cs.boxShadow.match(/(rgba?\([^)]*\))\s+0px\s+(-?[\d.]+)px\s+0px\s+0px\s+inset|inset\s+0px\s+(-?[\d.]+)px\s+0px\s+(?:0px\s+)?(rgba?\([^)]*\))/);   // inset underline (an accent bar)
      if(ins){const c=col(ins[1]||ins[4]),d=Math.abs(parseFloat(ins[2]||ins[3]))*k;if(c&&d)shape({x:b.x,y:parseFloat(ins[2]||ins[3])<0?b.y+b.h-d:b.y,w:b.w,h:d},solid(c),'',0,'Line');}
    };
    const before=(el,b)=>{const ps=win.getComputedStyle(el,'::before');if(!ps||ps.content==='none'||ps.content==='normal'||ps.display==='none'||ps.position!=='absolute')return;
      const bg=col(ps.backgroundColor);if(!bg||!/^["']{2}$/.test(ps.content))return;
      const L=parseFloat(ps.left),T=parseFloat(ps.top),R=parseFloat(ps.right),B=parseFloat(ps.bottom);let w=parseFloat(ps.width),h=parseFloat(ps.height);
      const cs=win.getComputedStyle(el),bl=parseFloat(cs.borderLeftWidth)||0,bt=parseFloat(cs.borderTopWidth)||0,iw=b.w/k-bl-(parseFloat(cs.borderRightWidth)||0),ih=b.h/k-bt-(parseFloat(cs.borderBottomWidth)||0);
      if(!(w>0))w=iw-(L||0)-(R||0);if(!(h>0))h=ih-(T||0)-(B||0);const x=isNaN(L)?iw-(R||0)-w:L,y=isNaN(T)?ih-(B||0)-h:T;
      if(w>0&&h>0)shape({x:b.x+(bl+x)*k,y:b.y+(bt+y)*k,w:w*k,h:h*k},solid(bg),'',(parseFloat(ps.borderTopRightRadius)||0)*k,'Accent');};
    const text=(el,cs,b)=>{
      const ps=runs(el,win);if(!ps.length)return;
      const rg=el.ownerDocument.createRange();rg.selectNodeContents(el);const tr=rel(rg.getBoundingClientRect());
      const pl=parseFloat(cs.paddingLeft)*k+(parseFloat(cs.borderLeftWidth)||0)*k,pr=parseFloat(cs.paddingRight)*k+(parseFloat(cs.borderRightWidth)||0)*k;
      let x=b.x+pl,w=b.w-pl-pr;if(w<tr.w){x=Math.min(x,tr.x);w=tr.w;}
      const al=cs.textAlign==='center'?'ctr':/right|end/.test(cs.textAlign)?'r':/justify/.test(cs.textAlign)?'just':'l';
      const pad=Math.max(2,w*0.04);   // fonts differ a little between browsers, PowerPoint and Google Slides: a little spare width so a line never wraps early
      if(al==='ctr'){x-=pad/2;w+=pad;}else if(al==='r'){x-=pad;w+=pad;}else w+=pad;
      if(x<0){w+=x;x=0;}if(x+w>W)w=W-x;   // never past the slide edge
      const lh=parseFloat(cs.lineHeight),fs=parseFloat(cs.fontSize)*k,lnPts=Math.round((isNaN(lh)?fs*1.2:lh*k)*PT*100);
      const body=ps.map(p=>`<a:p><a:pPr algn="${al}"><a:lnSpc><a:spcPts val="${lnPts}"/></a:lnSpc><a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft><a:buNone/></a:pPr>${p.map(r=>runX(r,k)).join('')}<a:endParaRPr lang="en-US" sz="${Math.round(fs*PT*100)}" dirty="0"/></a:p>`).join('');
      items.push(`<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Text ${id++}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(x,tr.y,w,Math.max(tr.h,fs*1.1))}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t" rtlCol="0"><a:noAutofit/></a:bodyPr><a:lstStyle/>${body}</p:txBody></p:sp>`);};
    const pic=(el,cs,b)=>{const src=el.currentSrc||el.src||'',m=src.match(/^data:image\/(png|jpe?g);base64,(.+)$/i);let bytes,ext;
      if(m){const bin=atob(m[2]);bytes=new Uint8Array(bin.length);for(let j=0;j<bin.length;j++)bytes[j]=bin.charCodeAt(j);ext=m[1].toLowerCase()==='png'?'png':'jpeg';}
      else{try{const c=el.ownerDocument.createElement('canvas');c.width=el.naturalWidth||Math.round(b.w);c.height=el.naturalHeight||Math.round(b.h);c.getContext('2d').drawImage(el,0,0,c.width,c.height);const d=c.toDataURL('image/png').split(',')[1],bin=atob(d);bytes=new Uint8Array(bin.length);for(let j=0;j<bin.length;j++)bytes[j]=bin.charCodeAt(j);ext='png';}catch(_){return;}}
      let bb=b;if(cs.objectFit==='contain'&&el.naturalWidth&&el.naturalHeight){const s=Math.min(b.w/el.naturalWidth,b.h/el.naturalHeight),w=el.naturalWidth*s,h=el.naturalHeight*s;bb={x:b.x+(b.w-w)/2,y:b.y+(b.h-h)/2,w,h};}
      const name=`img${imgNo.n++}.${ext}`,rid='rIdI'+media.length;media.push({name,bytes,rid});
      items.push(`<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Picture ${id++}" descr="${xe(el.alt||'')}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(bb.x,bb.y,bb.w,bb.h)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`);};
    const walk=(el,root)=>{const cs=win.getComputedStyle(el);if(hidden(cs))return;const b=rel(el.getBoundingClientRect());
      if(inSlide(b)){if(!root||true)box(el,cs,b);before(el,b);if(el.tagName==='IMG'){pic(el,cs,b);return;}if(textBlock(el,win)){text(el,cs,b);return;}}
      for(const c of el.children)walk(c,false);};
    walk(slide,true);
    const NS='xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
    return {xml:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${items.join('')}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`,media,count:items.length};
  }

  const NS='xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  const RT='http://schemas.openxmlformats.org/officeDocument/2006/relationships/',PK='http://schemas.openxmlformats.org/package/2006/relationships',HD='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const THEME=HD+'<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="ReleaseIQ"><a:themeElements><a:clrScheme name="ReleaseIQ">'+
    [['dk1','sysClr','windowText','000000'],['lt1','sysClr','window','FFFFFF']].map(([n,t,v,l])=>`<a:${n}><a:${t} val="${v}" lastClr="${l}"/></a:${n}>`).join('')+
    [['dk2','032D60'],['lt2','F3F3F3'],['accent1','0176D3'],['accent2','1B96FF'],['accent3','2E844A'],['accent4','DD7A01'],['accent5','C23934'],['accent6','9050E9'],['hlink','0176D3'],['folHlink','5A1BA9']].map(([n,v])=>`<a:${n}><a:srgbClr val="${v}"/></a:${n}>`).join('')+
    '</a:clrScheme><a:fontScheme name="ReleaseIQ"><a:majorFont><a:latin typeface="Salesforce Sans"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Salesforce Sans"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>'+
    '<a:fmtScheme name="ReleaseIQ"><a:fillStyleLst>'+'<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3)+'</a:fillStyleLst><a:lnStyleLst>'+[6350,12700,19050].map(w=>`<a:ln w="${w}"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>`).join('')+
    '</a:lnStyleLst><a:effectStyleLst>'+'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)+'</a:effectStyleLst><a:bgFillStyleLst>'+'<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3)+'</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>';
  const EMPTY_TREE='<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>';
  const CLRMAP='<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';

  /** Package slide XML into a .pptx (Uint8Array). */
  function pack(built,title){
    const enc=new TextEncoder(),files=[],put=(n,x)=>files.push([n,typeof x==='string'?enc.encode(x):x]);
    const ct=[HD+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>'];
    const ov=(n,t)=>ct.push(`<Override PartName="/${n}" ContentType="${t}"/>`),PML='application/vnd.openxmlformats-officedocument.presentationml.';
    put('_rels/.rels',HD+`<Relationships xmlns="${PK}"><Relationship Id="rId1" Type="${RT}officeDocument" Target="ppt/presentation.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`);
    put('docProps/core.xml',HD+`<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xe(title||'Executive review')}</dc:title><dc:creator>ReleaseIQ</dc:creator></cp:coreProperties>`);ov('docProps/core.xml','application/vnd.openxmlformats-package.core-properties+xml');
    put('ppt/presentation.xml',HD+`<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rIdM"/></p:sldMasterIdLst><p:sldIdLst>${built.map((_,i)=>`<p:sldId id="${256+i}" r:id="rIdS${i+1}"/>`).join('')}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`);ov('ppt/presentation.xml',PML+'presentation.main+xml');
    put('ppt/_rels/presentation.xml.rels',HD+`<Relationships xmlns="${PK}"><Relationship Id="rIdM" Type="${RT}slideMaster" Target="slideMasters/slideMaster1.xml"/><Relationship Id="rIdT" Type="${RT}theme" Target="theme/theme1.xml"/>${built.map((_,i)=>`<Relationship Id="rIdS${i+1}" Type="${RT}slide" Target="slides/slide${i+1}.xml"/>`).join('')}</Relationships>`);
    put('ppt/slideMasters/slideMaster1.xml',HD+`<p:sldMaster ${NS}>${EMPTY_TREE}${CLRMAP}<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`);ov('ppt/slideMasters/slideMaster1.xml',PML+'slideMaster+xml');
    put('ppt/slideMasters/_rels/slideMaster1.xml.rels',HD+`<Relationships xmlns="${PK}"><Relationship Id="rId1" Type="${RT}slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="${RT}theme" Target="../theme/theme1.xml"/></Relationships>`);
    put('ppt/slideLayouts/slideLayout1.xml',HD+`<p:sldLayout ${NS} type="blank" preserve="1">${EMPTY_TREE.replace('<p:cSld>','<p:cSld name="Blank">')}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`);ov('ppt/slideLayouts/slideLayout1.xml',PML+'slideLayout+xml');
    put('ppt/slideLayouts/_rels/slideLayout1.xml.rels',HD+`<Relationships xmlns="${PK}"><Relationship Id="rId1" Type="${RT}slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>`);
    put('ppt/theme/theme1.xml',THEME);ov('ppt/theme/theme1.xml','application/vnd.openxmlformats-officedocument.theme+xml');
    built.forEach((s,i)=>{put(`ppt/slides/slide${i+1}.xml`,s.xml);ov(`ppt/slides/slide${i+1}.xml`,PML+'slide+xml');
      put(`ppt/slides/_rels/slide${i+1}.xml.rels`,HD+`<Relationships xmlns="${PK}"><Relationship Id="rId1" Type="${RT}slideLayout" Target="../slideLayouts/slideLayout1.xml"/>${s.media.map(m=>`<Relationship Id="${m.rid}" Type="${RT}image" Target="../media/${m.name}"/>`).join('')}</Relationships>`);
      for(const m of s.media)put('ppt/media/'+m.name,m.bytes);});
    ct.push('</Types>');files.unshift(['[Content_Types].xml',enc.encode(ct.join(''))]);
    return window.PlanIO.zip(files);
  }
  /** Laid-out slide elements (any size, 16:9) -> {bytes, slides, shapes} */
  function fromSlides(slides,title){const imgNo={n:1},built=[...slides].map(s=>slideXml(s,s.ownerDocument.defaultView,imgNo));return {bytes:pack(built,title),slides:built.length,shapes:built.reduce((a,s)=>a+s.count,0)};}
  /* Shrink-to-fit of the export (the same steps its own script takes): each .xs-fit box steps --k down until its text fits. */
  function fitText(doc){doc.querySelectorAll('.xs-fit').forEach(n=>{const a=+n.dataset.kmax||1,b=+n.dataset.kmin||0.6;let k=a;n.style.setProperty('--k',String(k));
    while(n.scrollHeight>n.clientHeight+1&&k>b+0.01){k=Math.round((k-0.05)*100)/100;n.style.setProperty('--k',String(k));}});}
  /** Standalone V2 HTML -> .pptx: laid out in a hidden, script-free frame at 1600 x 900. */
  function fromHtml(html,title){return new Promise((res,rej)=>{
    const f=document.createElement('iframe');f.setAttribute('sandbox','allow-same-origin');f.setAttribute('aria-hidden','true');f.tabIndex=-1;
    f.style.cssText='position:fixed;left:-20000px;top:0;width:1600px;height:900px;border:0;opacity:0;pointer-events:none';
    const css='<style>html,body{overflow:visible!important;height:auto!important;background:#fff!important}#deck{position:static!important;transform:none!important;width:1600px!important;height:auto!important}html body .xs-slide{display:block!important;position:relative!important;inset:auto!important;width:1600px!important;height:900px!important}#progress{display:none!important}</style>';
    const tm=setTimeout(()=>{f.remove();rej(Error('the slides did not lay out in time'));},20000);
    f.onload=async()=>{try{const d=f.contentDocument;if(!d)throw Error('the slide frame is not readable');
        try{await Promise.race([d.fonts&&d.fonts.ready,new Promise(r=>setTimeout(r,3000))]);}catch(_){}
        fitText(d);await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        const ss=d.querySelectorAll('.xs-slide');if(!ss.length)throw Error('no slides to convert');
        res(fromSlides(ss,title));}catch(e){rej(e);}finally{clearTimeout(tm);f.remove();}};
    f.srcdoc=String(html).replace(/<\/head>/i,css+'</head>');document.body.appendChild(f);});}
  window.XSPptx={fromSlides,fromHtml,_col:col,_grad:gradFill};
})();
