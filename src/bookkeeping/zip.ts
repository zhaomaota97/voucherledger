/**
 * 最小 ZIP 打包器（仅 store 模式，不压缩）。
 *
 * 为什么要自己写：交付包要一次性给客户多个 CSV，浏览器不支持一次下载多个文件，
 * 用第三方压缩库又会多一个依赖。ZIP 的「不压缩」格式很简单，
 * 自己拼头部即可，一百行以内搞定。
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

/** CRC-32 */
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index += 1) {
    crc = CRC_TABLE[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const utf8 = (text: string): Uint8Array => {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text);
  const escaped = unescape(encodeURIComponent(text));
  const out = new Uint8Array(escaped.length);
  for (let index = 0; index < escaped.length; index += 1) out[index] = escaped.charCodeAt(index);
  return out;
};

interface ZipEntry {
  name: string;
  data: Uint8Array;
  crc: number;
  offset: number;
}

const writeU16 = (view: DataView, offset: number, value: number) => view.setUint16(offset, value, true);
const writeU32 = (view: DataView, offset: number, value: number) => view.setUint32(offset, value >>> 0, true);

/**
 * 打包成 ZIP。
 * @param files 文件名与文本内容；文件名里用 `/` 表示目录
 */
export function buildZip(files: Array<{ name: string; content: string | Uint8Array }>): Uint8Array {
  const entries: ZipEntry[] = [];
  const chunks: Uint8Array[] = [];
  let offset = 0;

  files.forEach((file) => {
    const nameBytes = utf8(file.name);
    const data = typeof file.content === 'string' ? utf8(file.content) : file.content;
    const crc = crc32(data);

    const header = new Uint8Array(30 + nameBytes.length);
    const view = new DataView(header.buffer);
    writeU32(view, 0, 0x04034b50); // 本地文件头签名
    writeU16(view, 4, 20); // 解压所需版本
    writeU16(view, 6, 0x0800); // 文件名 UTF-8 标志
    writeU16(view, 8, 0); // 压缩方法：store
    writeU16(view, 10, 0); // 修改时间
    writeU16(view, 12, 0x21); // 修改日期（1980-01-01）
    writeU32(view, 14, crc);
    writeU32(view, 18, data.length);
    writeU32(view, 22, data.length);
    writeU16(view, 26, nameBytes.length);
    writeU16(view, 28, 0);
    header.set(nameBytes, 30);

    entries.push({ name: file.name, data, crc, offset });
    chunks.push(header, data);
    offset += header.length + data.length;
  });

  const centralStart = offset;
  entries.forEach((entry) => {
    const nameBytes = utf8(entry.name);
    const central = new Uint8Array(46 + nameBytes.length);
    const view = new DataView(central.buffer);
    writeU32(view, 0, 0x02014b50); // 中央目录签名
    writeU16(view, 4, 20); // 创建版本
    writeU16(view, 6, 20); // 解压所需版本
    writeU16(view, 8, 0x0800);
    writeU16(view, 10, 0);
    writeU16(view, 12, 0);
    writeU16(view, 14, 0x21);
    writeU32(view, 16, entry.crc);
    writeU32(view, 20, entry.data.length);
    writeU32(view, 24, entry.data.length);
    writeU16(view, 28, nameBytes.length);
    writeU16(view, 30, 0); // extra
    writeU16(view, 32, 0); // comment
    writeU16(view, 34, 0); // 磁盘号
    writeU16(view, 36, 0); // 内部属性
    writeU32(view, 38, 0); // 外部属性
    writeU32(view, 42, entry.offset);
    central.set(nameBytes, 46);

    chunks.push(central);
    offset += central.length;
  });

  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  writeU32(endView, 0, 0x06054b50); // 中央目录结束签名
  writeU16(endView, 4, 0);
  writeU16(endView, 6, 0);
  writeU16(endView, 8, entries.length);
  writeU16(endView, 10, entries.length);
  writeU32(endView, 12, offset - centralStart);
  writeU32(endView, 16, centralStart);
  writeU16(endView, 20, 0);
  chunks.push(end);

  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const output = new Uint8Array(total);
  let cursor = 0;
  chunks.forEach((chunk) => {
    output.set(chunk, cursor);
    cursor += chunk.length;
  });
  return output;
}

/** 触发下载二进制文件 */
export function downloadBinary(filename: string, bytes: Uint8Array, mime = 'application/zip'): void {
  const buffer = new ArrayBuffer(bytes.length);
  new Uint8Array(buffer).set(bytes);
  const blob = new Blob([buffer], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
