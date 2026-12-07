export function saveCsv(name: string, records: (string | number)[][]) {
  const csv = records.map(row => row.map(value => {
    const cell = String(value);
    const safe = typeof value === 'string' && /^[\s]*[=+\-@]/.test(cell) ? "'" + cell : cell;
    return '"' + safe.replace(/"/g, '""') + '"';
  }).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
