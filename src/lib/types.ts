export type Section = 'image' | 'pdf';

export type ImageMode = 'compress' | 'resize' | 'convert';

export type ImageCompressStrategy =
  | 'auto'
  | 'sharp-png'
  | 'lossless-png'
  | 'sharp-webp'
  | 'lossless-webp'
  | 'mozjpeg';

export type ImageOutputFormat = 'image/jpeg' | 'image/png' | 'image/webp';

export interface ImageProcessRequest {
  buffer: ArrayBuffer;
  mimeType: string;
  mode: ImageMode;
  // Compress options
  strategy?: ImageCompressStrategy;
  quality?: number;
  sharpChroma?: boolean;
  pngColors?: number;
  targetBytes?: number;
  allowDownscale?: boolean;
  // Resize options
  width?: number;
  height?: number;
  // Convert / Resize output format
  outputFormat?: ImageOutputFormat | 'original';
  lossless?: boolean;
}

export interface ImageProcessResult {
  buffer: ArrayBuffer;
  mimeType: ImageOutputFormat;
  ext: 'jpg' | 'png' | 'webp';
  width: number;
  height: number;
  engineUsed: string;
  qualityUsed?: number;
  downscaled?: boolean;
  targetMissed?: boolean;
}

export type PdfTool = 'compress' | 'merge' | 'split' | 'remove' | 'watermark' | 'render';

export type PdfCompressPreset = 'sharp' | 'balanced' | 'extreme' | 'structure';

export interface PdfCompressRequest {
  buffer: ArrayBuffer;
  preset: PdfCompressPreset;
  colorDpi?: number;
  grayDpi?: number;
  monoDpi?: number;
  password?: string;
}

export interface PdfWatermarkRequest {
  buffer: ArrayBuffer;
  text: string;
  position: 'center' | 'top' | 'bottom';
  color: string;
  opacity: number;
  diagonal: boolean;
}

export interface PdfRenderRequest {
  buffer: ArrayBuffer;
  format: 'png' | 'jpg';
  dpi: number;
  firstPage?: number;
  lastPage?: number;
  password?: string;
}

export interface PdfFileOutput {
  name: string;
  bytes: Uint8Array;
  mimeType: string;
}
