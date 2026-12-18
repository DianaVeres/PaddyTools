/**
 * DOCUMENTACIÓN PADDYTOOLS
 * Módulo de interfaz responsable de fichas técnicas.
 * Consulta esta cabecera y los comentarios de las funciones exportadas antes de modificar el archivo.
 */
import ExcelJS from 'exceljs';

function readDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export type WorkbookFicha = {
  code: string;
  season: string;
  rows: string[][];
  imageNames: string[];
};

export async function downloadTechnicalWorkbook(
  filename: string,
  fichas: Iterable<WorkbookFicha> | AsyncIterable<WorkbookFicha>,
  compact = false,
) {
  const workbook = new ExcelJS.Workbook();
  const data = workbook.addWorksheet('Datos STM', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  data.columns = [16, 14, 28, 36, 16, 32, 65].map((width) => ({ width }));
  data.addRow([
    'CÓDIGO',
    'TEMPORADA',
    'SECCIÓN',
    'ORIGEN',
    'REGISTRO',
    'CAMPO',
    'VALOR',
  ]);
  data.getColumn(7).alignment = { wrapText: true, vertical: 'top' };
  data.getRow(1).font = { bold: true };
  const photos = workbook.addWorksheet('Fotos');
  photos.columns = [16, 14, 40, 52].map((width) => ({ width }));
  photos.addRow(['Código', 'Temporada', 'Archivo STM', 'Fotografía']).font = {
    bold: true,
  };
  let missing = 0;
  let count = 0;

  for await (const { code, season, rows, imageNames } of fichas) {
    count++;
    data.addRows(rows.map((row) => [code, season, ...row]));
    for (const name of imageNames) {
      const row = photos.addRow([code, season, name]);
      const params = new URLSearchParams({ photo: name, season });
      const response = await fetch(`/api/technical-sheets?${params}`);
      if (response.status === 404) {
        row.getCell(4).value = 'No disponible en STM';
        missing++;
        continue;
      }
      if (!response.ok)
        throw new Error(
          `No se pudo descargar la foto «${name}». Vuelve a intentar la exportación.`,
        );

      const blob = await response.blob();
      const bitmap = await createImageBitmap(blob);
      try {
        const scale = Math.min(
          1,
          (compact ? 240 : 320) / bitmap.width,
          (compact ? 180 : 260) / bitmap.height,
        );
        const width = Math.max(1, Math.round(bitmap.width * scale));
        const height = Math.max(1, Math.round(bitmap.height * scale));
        let base64: string;
        let extension: 'png' | 'jpeg';
        if (
          !compact &&
          (blob.type === 'image/png' || blob.type === 'image/jpeg')
        ) {
          extension = blob.type === 'image/png' ? 'png' : 'jpeg';
          base64 = await readDataUrl(blob);
        } else {
          const canvas = document.createElement('canvas');
          canvas.width = compact ? width : bitmap.width;
          canvas.height = compact ? height : bitmap.height;
          const context = canvas.getContext('2d');
          if (!context)
            throw new Error(
              `No se pudo convertir la foto «${name}» para Excel.`,
            );
          context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          extension = 'png';
          base64 = canvas.toDataURL('image/png');
        }
        const imageId = workbook.addImage({ base64, extension });
        row.height = height * 0.75 + 8;
        photos.addImage(imageId, {
          tl: { col: 3.02, row: row.number - 1 + 0.02 },
          ext: { width, height },
        });
      } finally {
        bitmap.close();
      }
    }
  }
  if (!count) throw new Error('No hay fichas técnicas para exportar.');
  if (photos.rowCount === 1)
    photos.addRow(['', '', 'No hay fotos registradas.']);
  data.autoFilter = `A1:G${data.rowCount}`;

  const bytes = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(
    new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { missing, count };
}
