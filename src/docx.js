'use strict';
/*
 * Erzeugt aus einer Mitschrift eine Word-Datei (.docx) – ohne Fremdbibliothek, im Browser und in Node.
 * Eine .docx ist ein ZIP mit XML-Dateien; hier wird es unkomprimiert („stored“) geschrieben.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(null);
  else root.Docx = factory(root.Logic);
})(typeof self !== 'undefined' ? self : this, function (L) {
  const enc = new TextEncoder();

  // ---------- ZIP ----------
  const CRC = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(buf) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function zip(files, now) {
    const d = now || new Date();
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const chunks = [];
    const central = [];
    let offset = 0;
    const u16 = (v) => [v & 255, (v >>> 8) & 255];
    const u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    for (const f of files) {
      const name = enc.encode(f.name);
      const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
      const crc = crc32(data);
      const local = Uint8Array.from([].concat(u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(time), u16(date), u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0)));
      chunks.push(local, name, data);
      central.push(Uint8Array.from([].concat(u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(time), u16(date), u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset))), name);
      offset += local.length + name.length + data.length;
    }
    const cdSize = central.reduce((n, c) => n + c.length, 0);
    const end = Uint8Array.from([].concat(u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length), u32(cdSize), u32(offset), u16(0)));
    const all = chunks.concat(central, [end]);
    const out = new Uint8Array(all.reduce((n, c) => n + c.length, 0));
    let p = 0;
    for (const c of all) { out.set(c, p); p += c.length; }
    return out;
  }

  // ---------- WordprocessingML ----------
  const esc = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  function runXml(text, props) {
    const parts = String(text).split('\n');
    const rpr = props ? '<w:rPr>' + props + '</w:rPr>' : '';
    return parts.map((t, i) => '<w:r>' + rpr + (i ? '<w:br/>' : '') + '<w:t xml:space="preserve">' + esc(t) + '</w:t></w:r>').join('');
  }
  /** Inline-Auszeichnung (fett, kursiv, Links) → Runs. `rels` sammelt Hyperlink-Beziehungen. */
  function inline(text, rels, extra) {
    const base = extra || '';
    return L.tokenize(text).map((tk) => {
      if (tk.t === 'bold') return runXml(tk.text, base + '<w:b/>');
      if (tk.t === 'italic') return runXml(tk.text, base + '<w:i/>');
      if (tk.t === 'link') {
        const id = 'rIdL' + (rels.length + 1);
        rels.push({ id, href: tk.href });
        return '<w:hyperlink r:id="' + id + '" w:history="1">' + runXml(tk.text, base + '<w:rStyle w:val="Hyperlink"/>') + '</w:hyperlink>';
      }
      return runXml(tk.text, base);
    }).join('');
  }
  const para = (runs, ppr) => '<w:p>' + (ppr ? '<w:pPr>' + ppr + '</w:pPr>' : '') + runs + '</w:p>';

  function cell(width, content, shade) {
    return '<w:tc><w:tcPr><w:tcW w:w="' + width + '" w:type="dxa"/>' + (shade ? '<w:shd w:val="clear" w:color="auto" w:fill="' + shade + '"/>' : '') + '</w:tcPr>' + content + '</w:tc>';
  }
  function participantsTable(list) {
    const w1 = 4200;
    const w2 = 5438;
    const head = '<w:tr><w:trPr><w:tblHeader/></w:trPr>' + cell(w1, para(runXml('Name', '<w:b/>'), '<w:spacing w:after="40"/>'), 'EDEDED') + cell(w2, para(runXml('Firma / Gemeinde / Behörde', '<w:b/>'), '<w:spacing w:after="40"/>'), 'EDEDED') + '</w:tr>';
    const rows = list.map((p) => '<w:tr><w:trPr><w:cantSplit/></w:trPr>' + cell(w1, para(runXml(p.name), '<w:spacing w:after="40"/>')) + cell(w2, para(runXml(p.org || ''), '<w:spacing w:after="40"/>')) + '</w:tr>').join('');
    const b = (n) => '<w:' + n + ' w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>';
    return '<w:tbl><w:tblPr><w:tblW w:w="' + (w1 + w2) + '" w:type="dxa"/><w:tblBorders>' + b('top') + b('left') + b('bottom') + b('right') + b('insideH') + b('insideV') + '</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr>'
      + '<w:tblGrid><w:gridCol w:w="' + w1 + '"/><w:gridCol w:w="' + w2 + '"/></w:tblGrid>' + head + rows + '</w:tbl>';
  }

  /** Absätze einer Mitschrift (Kopf, Teilnehmer, Text). `rels`/`nums` werden dokumentweit gesammelt. */
  function minuteParts(m, rels, nums, opts) {
    const out = [];
    const o = opts || {};
    out.push(para(runXml(m.title || 'Besprechung'), '<w:pStyle w:val="' + (o.asSection ? 'Heading1' : 'Title') + '"/>' + (o.pageBreak ? '<w:pageBreakBefore/>' : '')));
    const info = (label, value) => para(runXml(label, '<w:b/>') + '<w:r><w:tab/></w:r>' + runXml(value), '<w:tabs><w:tab w:val="left" w:pos="1700"/></w:tabs><w:spacing w:after="40"/>');
    if (m.project && !o.asSection) out.push(info('Projekt', m.project));
    if (m.dateText) out.push(info('Datum', m.dateText));
    if (m.timeText) out.push(info('Zeit', m.timeText));
    const people = (m.participants || []).filter((p) => p && p.name);
    if (people.length) {
      out.push(para(runXml('Teilnehmer', '<w:b/>'), '<w:keepNext/><w:spacing w:before="200" w:after="80"/>'));
      out.push(participantsTable(people));
    }
    out.push(para('', '<w:spacing w:after="120"/>'));

    for (const b of L.parseBlocks(m.body || '')) {
      if (b.t === 'h') out.push(para(inline(b.text, rels), '<w:pStyle w:val="Heading' + Math.min(3, b.level + (o.asSection ? 1 : 0)) + '"/>'));
      else if (b.t === 'hr') out.push(para('', '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="A6A6A6"/></w:pBdr><w:spacing w:after="160"/>'));
      else if (b.t === 'p') out.push(para(inline(b.text, rels)));
      else {
        let numId = 1;
        if (b.t === 'ol') { nums.push(b.start || 1); numId = nums.length + 1; }
        const task = b.items.some((i) => i.task !== null);
        for (const it of b.items) {
          if (it.task !== null) {
            out.push(para('<w:r><w:rPr><w:rFonts w:ascii="Segoe UI Symbol" w:hAnsi="Segoe UI Symbol"/></w:rPr><w:t>' + (it.task ? '☑' : '☐') + '</w:t></w:r><w:r><w:tab/></w:r>' + inline(it.text, rels), '<w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs><w:spacing w:after="60"/><w:ind w:left="720" w:hanging="360"/>'));
          } else {
            out.push(para(inline(it.text, rels), '<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="' + numId + '"/></w:numPr>'));
          }
        }
        if (task) out.push('');
      }
    }
    return out;
  }

  /**
   * Eine Mitschrift als Word-Datei.
   * @param {{title:string, project?:string, dateText?:string, timeText?:string, participants?:{name:string,org:string}[], body?:string}} m
   * @returns {Uint8Array} Inhalt der .docx-Datei
   */
  function build(m) {
    return buildMany({ items: [m] });
  }
  /**
   * Mehrere Mitschriften in einer Word-Datei: Titelseite mit Projekt und Inhaltsliste, dann je Mitschrift ein Abschnitt
   * (Überschrift 1, neue Seite). Ein einzelnes Element ohne `title` der Sammlung ergibt das gewohnte Einzeldokument.
   * @param {{title?:string, project?:string, intro?:string, items:object[]}} doc
   */
  function buildMany(doc) {
    const rels = [];
    const nums = []; // Start der nummerierten Listen (je Liste eine eigene Nummerierung)
    let out = [];
    const items = doc.items || [];
    const collection = items.length > 1 || !!doc.title;
    if (collection) {
      out.push(para(runXml(doc.title || 'Besprechungsprotokolle'), '<w:pStyle w:val="Title"/>'));
      if (doc.project) out.push(para(runXml('Projekt', '<w:b/>') + '<w:r><w:tab/></w:r>' + runXml(doc.project), '<w:tabs><w:tab w:val="left" w:pos="1700"/></w:tabs><w:spacing w:after="40"/>'));
      if (doc.intro) out.push(para(runXml(doc.intro), '<w:spacing w:after="160"/>'));
      out.push(para(runXml('Inhalt', '<w:b/>'), '<w:keepNext/><w:spacing w:before="200" w:after="80"/>'));
      items.forEach((m, i) => out.push(para(runXml((i + 1) + '.') + '<w:r><w:tab/></w:r>' + runXml((m.dateText ? m.dateText + ' – ' : '') + (m.title || 'Besprechung')), '<w:tabs><w:tab w:val="left" w:pos="600"/></w:tabs><w:spacing w:after="40"/><w:ind w:left="600" w:hanging="600"/>')));
    }
    items.forEach((m, i) => { out = out.concat(minuteParts(m, rels, nums, { asSection: collection, pageBreak: collection })); });
    const sect = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>';
    const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const document = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ' + NS + '><w:body>' + out.join('') + sect + '</w:body></w:document>';

    const docRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
      + '<Relationship Id="rIdN" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>'
      + rels.map((r) => '<Relationship Id="' + r.id + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="' + esc(r.href) + '" TargetMode="External"/>').join('')
      + '</Relationships>';

    const lvl = (fmt, text, font) => '<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="' + fmt + '"/><w:lvlText w:val="' + text + '"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr>' + (font ? '<w:rPr><w:rFonts w:ascii="' + font + '" w:hAnsi="' + font + '" w:hint="default"/></w:rPr>' : '') + '</w:lvl>';
    const numbering = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering ' + NS + '>'
      + '<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/>' + lvl('bullet', '•', 'Calibri') + '</w:abstractNum>'
      + '<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="singleLevel"/>' + lvl('decimal', '%1.') + '</w:abstractNum>'
      + '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>'
      + nums.map((start, i) => '<w:num w:numId="' + (i + 2) + '"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="' + start + '"/></w:lvlOverride></w:num>').join('')
      + '</w:numbering>';

    const hs = (n, size, before) => '<w:style w:type="paragraph" w:styleId="Heading' + n + '"><w:name w:val="heading ' + n + '"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="' + before + '" w:after="80"/><w:outlineLvl w:val="' + (n - 1) + '"/></w:pPr><w:rPr><w:b/><w:sz w:val="' + size + '"/></w:rPr></w:style>';
    const styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ' + NS + '>'
      + '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="de-DE"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
      + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
      + '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="160"/></w:pPr><w:rPr><w:b/><w:sz w:val="40"/></w:rPr></w:style>'
      + hs(1, 30, 280) + hs(2, 26, 220) + hs(3, 23, 180)
      + '<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="60"/></w:pPr></w:style>'
      + '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>'
      + '</w:styles>';

    const types = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
      + '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
      + '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>';
    const rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';

    return zip([
      { name: '[Content_Types].xml', data: types },
      { name: '_rels/.rels', data: rootRels },
      { name: 'word/document.xml', data: document },
      { name: 'word/_rels/document.xml.rels', data: docRels },
      { name: 'word/styles.xml', data: styles },
      { name: 'word/numbering.xml', data: numbering },
    ]);
  }

  return { build, buildMany, zip, crc32 };
});

