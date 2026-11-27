export interface WorkerPdfFonts {
  regular: Uint8Array;
  bold: Uint8Array;
  notoRegular: Uint8Array;
  notoBold: Uint8Array;
}

let workerPdfFonts: WorkerPdfFonts | null = null;

export function setWorkerPdfFonts(fonts: WorkerPdfFonts): void {
  workerPdfFonts = fonts;
}

export function getWorkerPdfFonts(): WorkerPdfFonts | null {
  return workerPdfFonts;
}
