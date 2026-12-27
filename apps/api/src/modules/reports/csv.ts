/** One CSV line. Text that a spreadsheet would run as a formula gets a leading apostrophe. */
export const csvLine = (values: (string | number | null | undefined)[]) =>
  values.map((value) => {
    if (typeof value === 'number') return String(value);
    const text = (value ?? '').replace(/^(?=[=+\-@\t\r])/, "'");
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  }).join(',') + '\r\n';
