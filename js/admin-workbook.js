// A single-sheet Excel report with an embedded Zed Supply logo. Files are stored
// uncompressed in a ZIP so the admin can export offline without a remote service.
(function () {
  'use strict';
  const crcTable = Uint32Array.from({length: 256}, (_, n) => {
    for (let i = 0; i < 8; i++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0);
    return n;
  });
  function zip(files) {
    const encoder = new TextEncoder(), parts = [], directory = [];
    let offset = 0, size = 0;
    for (const [path, value] of Object.entries(files)) {
      const name = encoder.encode(path), data = typeof value === 'string' ? encoder.encode(value) : value;
      let crc = -1;
      for (const b of data) crc = crcTable[(crc ^ b) & 255] ^ (crc >>> 8);
      const local = new Uint8Array(30), entry = new Uint8Array(46);
      const header = new DataView(local.buffer), record = new DataView(entry.buffer);
      header.setUint32(0, 0x04034b50, true);
      header.setUint16(4, 20, true);
      header.setUint16(12, 33, true); // 1980-01-01
      header.setUint32(14, ~crc, true);
      header.setUint32(18, data.length, true);
      header.setUint32(22, data.length, true);
      header.setUint16(26, name.length, true);
      record.setUint32(0, 0x02014b50, true);
      record.setUint16(4, 20, true);
      entry.set(local.subarray(4), 6);
      record.setUint32(42, offset, true);
      parts.push(local, name, data);
      directory.push(entry, name);
      offset += local.length + name.length + data.length;
      size += entry.length + name.length;
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, directory.length / 2, true);
    end.setUint16(10, directory.length / 2, true);
    end.setUint32(12, size, true);
    end.setUint32(16, offset, true);
    return new Blob([...parts, ...directory, end.buffer], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  }

  window.ZS_WORKBOOK = function (logo, title, timestamp, rows) {
    const schema = 'http://schemas.openxmlformats.org/';
    const rel = schema + 'officeDocument/2006/relationships';
    const sheet = schema + 'spreadsheetml/2006/main';
    const link = (type, target) => '<Relationships xmlns="'+schema+'package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/'+type+'" Target="'+target+'"/></Relationships>';
    function cell(value) {
      if (typeof value === 'number' && Number.isFinite(value) || /^-?(0|[1-9]\d*)(\.\d+)?$/.test(value) && String(value).length < 16) return '<c><v>'+value+'</v></c>';
      const text = String(value ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      return '<c t="inlineStr"><is><t xml:space="preserve">'+text+'</t></is></c>';
    }
    const row = values => '<row>'+values.map(cell).join('')+'</row>';
    return zip({
      '[Content_Types].xml': '<Types xmlns="'+schema+'package/2006/content-types">'+
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="png" ContentType="image/png"/>'+
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'+
        '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>',
      '_rels/.rels': link('officeDocument','xl/workbook.xml'),
      'xl/workbook.xml': '<workbook xmlns="'+sheet+'" xmlns:r="'+rel+'"><sheets><sheet name="Figures" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': link('worksheet','worksheets/sheet1.xml'),
      'xl/worksheets/sheet1.xml': '<worksheet xmlns="'+sheet+'" xmlns:r="'+rel+'"><cols><col min="1" max="4" width="28" customWidth="1"/></cols><sheetData>'+
        '<row ht="65" customHeight="1"/>'+row([title])+row(['Downloaded '+timestamp+' UTC'])+row(['Section','Row','Field','Value'])+rows.map(row).join('')+
        '</sheetData><drawing r:id="rId1"/></worksheet>',
      'xl/worksheets/_rels/sheet1.xml.rels': link('drawing','../drawings/drawing1.xml'),
      'xl/drawings/drawing1.xml': '<xdr:wsDr xmlns:xdr="'+schema+'drawingml/2006/spreadsheetDrawing" xmlns:a="'+schema+'drawingml/2006/main" xmlns:r="'+rel+'">'+
        '<xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>'+
        '<xdr:ext cx="2476500" cy="733425"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="1" name="Zed Supply"/><xdr:cNvPicPr/></xdr:nvPicPr>'+
        '<xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>'+
        '</xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>',
      'xl/drawings/_rels/drawing1.xml.rels': link('image','../media/logo.png'),
      'xl/media/logo.png': Uint8Array.from(atob(logo.split(',')[1]), c => c.charCodeAt(0))
    });
  };
})();
