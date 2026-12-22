// Gera um arquivo Excel (.xlsx) no próprio navegador, sem biblioteca externa.
// Um .xlsx é um zip com alguns arquivos XML; aqui o zip é montado sem compressão.
// Uso: gerarXlsx({ aba, cabecalho: ['A', ...], larguras: [12, ...], linhas: [[celula, ...], ...] })
// Cada célula é { v: valor, t: 's' (texto) | 'd' (data 'aaaa-mm-dd'), bg: '#RRGGBB', cor: '#RRGGBB', b: negrito }.
// Devolve um Blob pronto para baixar.
(function () {
  const xml = s => String(s ?? '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const argb = h => 'FF' + String(h).replace('#', '').toUpperCase();
  const colLetra = n => { let s = ''; for (n++; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
  // Dias desde 30/12/1899, que é como o Excel guarda datas.
  const serial = d => { const [y, m, dd] = d.split('-').map(Number); return Date.UTC(y, m - 1, dd) / 86400000 + 25569; };

  // CRC32 exigido pelo formato zip.
  const TAB = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = TAB[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };

  function zip(arquivos) {
    const enc = new TextEncoder(), partes = [], central = [];
    const agora = new Date();
    const hora = (agora.getHours() << 11) | (agora.getMinutes() << 5) | (agora.getSeconds() >> 1);
    const dia = ((agora.getFullYear() - 1980) << 9) | ((agora.getMonth() + 1) << 5) | agora.getDate();
    let pos = 0;
    for (const [nome, texto] of arquivos) {
      const n = enc.encode(nome), d = enc.encode(texto), crc = crc32(d);
      const loc = new DataView(new ArrayBuffer(30));
      [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, hora, 2], [12, dia, 2], [14, crc, 4], [18, d.length, 4], [22, d.length, 4], [26, n.length, 2], [28, 0, 2]]
        .forEach(([o, v, t]) => t === 4 ? loc.setUint32(o, v, true) : loc.setUint16(o, v, true));
      const cen = new DataView(new ArrayBuffer(46));
      [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, hora, 2], [14, dia, 2], [16, crc, 4], [20, d.length, 4], [24, d.length, 4], [28, n.length, 2],
        [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, pos, 4]]
        .forEach(([o, v, t]) => t === 4 ? cen.setUint32(o, v, true) : cen.setUint16(o, v, true));
      partes.push(loc, n, d); central.push(cen, n);
      pos += 30 + n.length + d.length;
    }
    const tamCentral = central.reduce((a, x) => a + x.byteLength, 0);
    const fim = new DataView(new ArrayBuffer(22));
    [[0, 0x06054b50, 4], [4, 0, 2], [6, 0, 2], [8, arquivos.length, 2], [10, arquivos.length, 2], [12, tamCentral, 4], [16, pos, 4], [20, 0, 2]]
      .forEach(([o, v, t]) => t === 4 ? fim.setUint32(o, v, true) : fim.setUint16(o, v, true));
    return new Blob([...partes, ...central, fim], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  function gerarXlsx({ aba = 'Planilha', cabecalho, larguras = [], linhas }) {
    // Estilos: cada combinação de fundo, cor da letra, negrito e data vira um estilo do Excel.
    const fontes = ['<font><sz val="11"/><name val="Calibri"/></font>'], fundos = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
    const estilos = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>'], mapa = {}, mFonte = {}, mFundo = {};
    const fonte = (cor, b) => { const k = (cor || '') + '|' + (b ? 1 : 0); if (!(k in mFonte)) { mFonte[k] = fontes.length; fontes.push(`<font>${b ? '<b/>' : ''}<sz val="11"/>${cor ? `<color rgb="${argb(cor)}"/>` : ''}<name val="Calibri"/></font>`); } return mFonte[k]; };
    const fundo = bg => { if (!bg) return 0; if (!(bg in mFundo)) { mFundo[bg] = fundos.length; fundos.push(`<fill><patternFill patternType="solid"><fgColor rgb="${argb(bg)}"/><bgColor indexed="64"/></patternFill></fill>`); } return mFundo[bg]; };
    const estilo = (c, data, cab) => {
      const k = [c.bg || '', c.cor || '', c.b ? 1 : 0, data ? 1 : 0, cab ? 1 : 0].join('|');
      if (!(k in mapa)) {
        mapa[k] = estilos.length;
        const f = fonte(c.cor, c.b), p = fundo(c.bg);
        estilos.push(`<xf numFmtId="${data ? 164 : 0}" fontId="${f}" fillId="${p}" borderId="${cab ? 1 : 0}"${data ? ' applyNumberFormat="1"' : ''}${f ? ' applyFont="1"' : ''}${p ? ' applyFill="1"' : ''}${cab ? ' applyBorder="1"' : ''}/>`);
      }
      return mapa[k];
    };
    const celula = (c, ref, cab) => {
      const data = c.t === 'd' && /^\d{4}-\d{2}-\d{2}/.test(c.v || '');
      const s = estilo(c, data, cab), sA = s ? ` s="${s}"` : '';
      if (data) return `<c r="${ref}"${sA}><v>${serial(String(c.v).slice(0, 10))}</v></c>`;
      const v = String(c.v ?? '');
      if (!v) return s ? `<c r="${ref}"${sA}/>` : '';
      return `<c r="${ref}"${sA} t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
    };
    const nCol = cabecalho.length, ultCol = colLetra(nCol - 1), ultLin = linhas.length + 1;
    const cab = `<row r="1">${cabecalho.map((t, i) => celula({ v: t, bg: '#1F3A5F', cor: '#FFFFFF', b: 1 }, colLetra(i) + 1, true)).join('')}</row>`;
    const corpo = linhas.map((l, j) => `<row r="${j + 2}">${l.map((c, i) => celula(c, colLetra(i) + (j + 2))).join('')}</row>`).join('');
    const cols = cabecalho.map((_, i) => `<col min="${i + 1}" max="${i + 1}" width="${larguras[i] || 14}" customWidth="1"/>`).join('');
    const nomeAba = xml(String(aba).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
    const area = `$A$1:$${ultCol}$${ultLin}`;

    const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<dimension ref="A1:${ultCol}${ultLin}"/>
<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/><cols>${cols}</cols>
<sheetData>${cab}${corpo}</sheetData>
<autoFilter ref="A1:${ultCol}${ultLin}"/>
</worksheet>`;
    const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="mm/dd/yyyy"/></numFmts>
<fonts count="${fontes.length}">${fontes.join('')}</fonts>
<fills count="${fundos.length}">${fundos.join('')}</fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color auto="1"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="${estilos.length}">${estilos.join('')}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
    return zip([
      ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`],
      ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="${nomeAba}" sheetId="1" r:id="rId1"/></sheets>
<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${nomeAba.replace(/'/g, "''")}'!${area}</definedName></definedNames>
</workbook>`],
      ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`],
      ['xl/worksheets/sheet1.xml', sheet],
      ['xl/styles.xml', styles]
    ]);
  }
  self.gerarXlsx = gerarXlsx;
})();
