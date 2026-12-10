import type { Voucher, VoucherAttachment } from './types';
import { ATTACHMENT_BUDGET_BYTES, formatBytes, type AttachmentDraft } from './attachments';

/**
 * 票据影像库（待挂凭证的原始票据）。
 *
 * 实际工作顺序是「先收票、后做账」：会计把客户发来的发票截图、回单、
 * 报销单先归到一处，等做成凭证后再把影像挂上去。
 * 之前只能先有凭证再传附件，顺序反了。
 */

export interface PendingDocument extends VoucherAttachment {
  /** 备注，例如客户名、金额、用途 */
  note?: string;
}

/** 当前已占用体积 */
export function totalPendingBytes(docs: PendingDocument[]): number {
  return docs.reduce((sum, doc) => sum + (doc.size || 0), 0);
}

/**
 * 加入票据影像，超出总体积预算的会被拒绝。
 * 返回被拒绝的文件名与原因，便于界面逐条提示。
 */
export function addPendingDocuments(
  docs: PendingDocument[],
  drafts: AttachmentDraft[],
  note?: string,
  budget = ATTACHMENT_BUDGET_BYTES
): { docs: PendingDocument[]; added: PendingDocument[]; rejected: Array<{ name: string; reason: string }> } {
  const added: PendingDocument[] = [];
  const rejected: Array<{ name: string; reason: string }> = [];
  let used = totalPendingBytes(docs);

  drafts.forEach((draft) => {
    if (used + draft.size > budget) {
      rejected.push({
        name: draft.name,
        reason: '票据影像总量已达 ' + formatBytes(budget) + '，请先挂到凭证或删除旧影像',
      });
      return;
    }
    used += draft.size;
    added.push({
      id: 'doc-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      name: draft.name,
      mime: draft.mime,
      size: draft.size,
      dataUrl: draft.dataUrl,
      uploadedAt: new Date().toISOString(),
      note: note || '',
    });
  });

  return { docs: [...added, ...docs], added, rejected };
}

/** 从票据影像库移除一张 */
export function removePendingDocument(docs: PendingDocument[], id: string): PendingDocument[] {
  return docs.filter((doc) => doc.id !== id);
}

/**
 * 把一张票据影像挂到凭证上。
 * 挂上之后它就从影像库消失，成为该凭证的附件（同一张票不会留在两处）。
 */
export function linkPendingDocument(
  docs: PendingDocument[],
  id: string,
  voucher: Voucher
): { docs: PendingDocument[]; voucher: Voucher; linked: boolean } {
  const target = docs.find((doc) => doc.id === id);
  if (!target) return { docs, voucher, linked: false };

  const attachment: VoucherAttachment = {
    id: target.id,
    name: target.name,
    mime: target.mime,
    size: target.size,
    dataUrl: target.dataUrl,
    uploadedAt: target.uploadedAt,
  };

  return {
    docs: docs.filter((doc) => doc.id !== id),
    voucher: { ...voucher, attachments: [...(voucher.attachments ?? []), attachment] },
    linked: true,
  };
}

/** 备注可编辑 */
export function setPendingNote(docs: PendingDocument[], id: string, note: string): PendingDocument[] {
  return docs.map((doc) => (doc.id === id ? { ...doc, note } : doc));
}
