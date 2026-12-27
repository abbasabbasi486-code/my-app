/** Client-side on-demand .xlsx export (RTL workbook, real Excel file — no CSV) */
export async function downloadRowsAsXlsx(
  filename: string,
  sheetName: string,
  headers: string[],
  rows: Array<Array<string | number>>
): Promise<void> {
  const mod: any = await import('xlsx');
  const XLSX: any = mod.default && mod.default.utils ? mod.default : mod;
  const data = rows.map((r) => {
    const obj: Record<string, string | number> = {};
    headers.forEach((h, i) => {
      obj[h] = r[i] ?? '';
    });
    return obj;
  });
  const ws = XLSX.utils.json_to_sheet(data);
  ws['!cols'] = headers.map((h, idx) => {
    let w = String(h).length + 4;
    for (const r of rows.slice(0, 200)) {
      const len = String(r[idx] ?? '').length;
      if (len > w) w = len;
    }
    return { wch: Math.max(8, Math.min(42, Math.round(w * 1.15))) };
  });
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}
