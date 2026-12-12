import { getToken } from '@/utils/auth';
import { buildZip, downloadBinary } from './zip';

export interface ZipSource {
  filename: string;
  url: string;
}

/**
 * 把附件批量打包成 zip 下载。
 * 附件接口需要 Bearer token，因此逐个 fetch 成二进制再入包。
 */
export async function zipAttachments(
  items: ZipSource[],
  zipName: string,
  onProgress?: (done: number, total: number) => void
): Promise<{ packed: number; failed: number }> {
  const token = getToken();
  const files: { name: string; content: Uint8Array }[] = [];
  let failed = 0;

  // 文件名去重，避免 zip 内同名互相覆盖
  const used = new Map<string, number>();
  const uniqueName = (name: string) => {
    const count = used.get(name) || 0;
    used.set(name, count + 1);
    if (!count) return name;
    const dot = name.lastIndexOf('.');
    return dot > 0 ? `${name.slice(0, dot)}(${count})${name.slice(dot)}` : `${name}(${count})`;
  };

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    try {
      const res = await fetch(item.url, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error(String(res.status));
      files.push({ name: uniqueName(item.filename), content: new Uint8Array(await res.arrayBuffer()) });
    } catch {
      failed += 1;
    }
    onProgress?.(index + 1, items.length);
  }

  if (files.length) downloadBinary(zipName, buildZip(files));
  return { packed: files.length, failed };
}
