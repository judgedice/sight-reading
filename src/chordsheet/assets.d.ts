/** The pdf.js worker as an asset URL (Vite emits the file and returns its path). */
declare module 'pdfjs-dist/build/pdf.worker.min.mjs?url' {
  const url: string;
  export default url;
}
