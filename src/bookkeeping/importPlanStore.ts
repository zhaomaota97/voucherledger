import { ImportPlan } from './importPlan';

/**
 * 导入计划暂存（跨页签传递）
 * 导入预览已从弹窗改为独立页签，计划对象通过模块级变量传递，
 * 避免把发票/凭证对象序列化进 URL 或 sessionStorage。
 */
let pending: ImportPlan | null = null;
let source = '';

export function setPendingImportPlan(plan: ImportPlan, from: string) {
  pending = plan;
  source = from;
}

export function getPendingImportPlan(): { plan: ImportPlan | null; from: string } {
  return { plan: pending, from: source };
}

export function clearPendingImportPlan() {
  pending = null;
  source = '';
}


/** 电子发票原件：发票号 -> 原件文件（确认导入后挂到对应凭证） */
const pendingFiles = new Map<string, File[]>();

export function setPendingInvoiceFiles(files: { number: string; file: File }[]) {
  pendingFiles.clear();
  files.forEach(({ number, file }) => {
    pendingFiles.set(number, [...(pendingFiles.get(number) || []), file]);
  });
}

export function takePendingInvoiceFiles(): Map<string, File[]> {
  const copy = new Map(pendingFiles);
  pendingFiles.clear();
  return copy;
}
