import type { VoucherAttachment } from './types';

/**
 * 凭证附件的读写辅助（纯函数）。
 *
 * 附件以 data URL 存在凭证上，随账套一起落 SQLite。
 * 浏览器 localStorage 只有 5MB 左右，所以这里给出体积预算与提示文案。
 */

/** 单个附件上限：3MB（超过会让整份存档过大） */
export const MAX_ATTACHMENT_BYTES = 3 * 1024 * 1024;
/** 整份账套附件总量提醒阈值：4MB */
export const ATTACHMENT_BUDGET_BYTES = 4 * 1024 * 1024;

export interface AttachmentDraft {
  name: string;
  mime: string;
  size: number;
  dataUrl: string;
}

export function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

/** 文件是否可作为附件（图片 / PDF） */
export function isSupportedAttachment(file: { type: string; name: string }): boolean {
  if (file.type.startsWith('image/')) return true;
  if (file.type === 'application/pdf') return true;
  return /\.(png|jpe?g|gif|webp|pdf)$/i.test(file.name);
}

/** 读文件为附件草稿；超过上限时抛出可读错误 */
export function readFileAsAttachment(file: File): Promise<AttachmentDraft> {
  return new Promise((resolve, reject) => {
    if (!isSupportedAttachment(file)) {
      reject(new Error(`${file.name}：只支持图片与 PDF`));
      return;
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      reject(new Error(`${file.name}：超过 ${formatBytes(MAX_ATTACHMENT_BYTES)}，请压缩后再传`));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`${file.name}：读取失败`));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (!dataUrl.startsWith('data:')) {
        reject(new Error(`${file.name}：文件内容无法识别`));
        return;
      }
      resolve({ name: file.name, mime: file.type || 'application/octet-stream', size: file.size, dataUrl });
    };
    reader.readAsDataURL(file);
  });
}

let counter = 0;
export function makeAttachment(draft: AttachmentDraft): VoucherAttachment {
  counter += 1;
  return {
    id: `att-${Date.now().toString(36)}-${counter}`,
    name: draft.name,
    mime: draft.mime,
    size: draft.size,
    dataUrl: draft.dataUrl,
    uploadedAt: new Date().toISOString(),
  };
}

/** 账套内附件总体积，用于提示是否接近上限 */
export function totalAttachmentBytes(vouchers: { attachments?: VoucherAttachment[] }[]): number {
  return vouchers.reduce(
    (sum, voucher) => sum + (voucher.attachments || []).reduce((inner, item) => inner + (item.size || 0), 0),
    0
  );
}

/** 是否为可内联预览的图片 */
export const isImageAttachment = (attachment: VoucherAttachment) =>
  attachment.mime.startsWith('image/') || /\.(png|jpe?g|gif|webp)$/i.test(attachment.name);
