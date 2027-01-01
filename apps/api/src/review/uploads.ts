import { ApiError } from '../common/errors.js';

export const MAX_UPLOAD_BYTES = () =>
  Number(process.env.MAX_UPLOAD_BYTES) || 25 * 1024 * 1024;

const bad = (m: string) => new ApiError(400, 'INVALID_INPUT', m);

// Decodes and checks an uploaded source before it reaches storage: strict base64, size limit,
// and content that matches the declared media type (not only the file name).
export function decodeUpload(
  mediaType: 'pdf' | 'xlsx' | 'csv' | 'html',
  base64: string,
): Buffer {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length % 4 !== 0)
    throw bad('content_base64 is not valid base64');
  const data = Buffer.from(base64, 'base64');
  if (data.length === 0) throw bad('Upload is empty');
  if (data.length > MAX_UPLOAD_BYTES())
    throw bad(`Upload exceeds ${MAX_UPLOAD_BYTES()} bytes`);
  const ok =
    mediaType === 'pdf'
      ? data.subarray(0, 5).toString('latin1') === '%PDF-'
      : mediaType === 'xlsx'
        ? data.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 3, 4])) &&
          data.includes('xl/workbook.xml')
        : mediaType === 'csv'
          ? isCsvText(data)
          : isUtf8Text(data);
  if (!ok) throw bad(`Content does not look like a ${mediaType} file`);
  return data;
}

// CSV exports are often Windows-1252 (ADEME Base Carbone), so not UTF-8: text means no control bytes
// other than tab, CR, LF (binary content has NULs and other control bytes almost at once).
function isCsvText(data: Buffer): boolean {
  return !data.some((b) => b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d);
}

function isUtf8Text(data: Buffer): boolean {
  if (data.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(data);
    return true;
  } catch {
    return false;
  }
}
