/** Collects the text of a report instead of drawing it. */
export class jsPDF {
  internal = { pageSize: { getWidth: () => 210, getHeight: () => 297 } };
  texts = [];
  text(value) { this.texts.push(String(value)); }
  splitTextToSize(value) { return [value]; }
  getNumberOfPages() { return 1; }
  save(name) { globalThis.savedPdf = { name, text: this.texts.join('\n') }; }
  setFont() {} setFontSize() {} setTextColor() {} setFillColor() {} rect() {} addPage() {} setPage() {}
}
