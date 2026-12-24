const two = (n: number) => String(n).padStart(2, '0');

/** Gives the browser a file to keep. Excel opens it with a double click. */
export function download(csv: string, now: number): void {
  const d = new Date(now);
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `تقرير ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000); // some browsers read it only after the click
}
