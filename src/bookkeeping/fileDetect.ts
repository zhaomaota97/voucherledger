import { normalize, type Cell } from './invoiceRows';

/**
 * 迁移时自动识别 Excel 属于哪一类资料。
 *
 * 会计从旧系统导出的文件命名五花八门（凭证.xlsx、科目余额表2026.10.xls、
 * 财务初始余额.xlsx……），让他一个个对照按钮去点很容易放错格子。
 * 这里直接看表头，把文件放进正确的槽位。
 */

export type TableKind = 'voucher' | 'account' | 'opening' | 'trialBalance' | 'invoice' | 'unknown';

export interface DetectionResult {
  kind: TableKind;
  /** 命中依据，用于在界面上解释为什么这样判断 */
  reason: string;
  /** 找到的表头行下标 */
  headerRow: number;
  /** 得分，越高越可信 */
  score: number;
}

const KIND_LABEL: Record<TableKind, string> = {
  voucher: '凭证明细',
  account: '科目表',
  opening: '期初余额',
  trialBalance: '科目余额表',
  invoice: '发票明细',
  unknown: '无法识别',
};

export const kindLabel = (kind: TableKind) => KIND_LABEL[kind];

interface Rule {
  kind: TableKind;
  /** 同时具备这些列才算命中（正分） */
  required: string[][];
  /** 出现这些列会加分 */
  bonus?: string[][];
  /** 出现这些列说明不是这类（扣分） */
  deny?: string[][];
  /** 判断用的表头行范围（含表头行本身） */
  headerDepth?: number;
}

const RULES: Rule[] = [
  {
    // 凭证：凭证号 + 科目 + 借贷
    kind: 'voucher',
    required: [
      ['凭证号', '凭证编号', '凭证字号'],
      ['科目代码', '科目编码', '科目'],
      ['借方', '借方金额', '借方发生额'],
      ['贷方', '贷方金额', '贷方发生额'],
    ],
    deny: [['期初余额']],
  },
  {
    // 科目余额表：期初 + 本期发生 + 期末（优先于期初余额判断）
    kind: 'trialBalance',
    required: [
      ['科目编码', '科目代码'],
      ['本期借方', '本期贷方'],
      ['期末余额', '期末借方', '期末贷方'],
    ],
  },
  {
    // 期初余额：只有期初/年初，没有本期发生额
    kind: 'opening',
    required: [
      ['科目编码', '科目代码'],
      ['期初余额', '期初借方', '年初余额', '期初数'],
    ],
    deny: [['本期借方', '本期发生额']],
  },
  {
    // 科目表：编码 + 名称 + 类别/方向
    kind: 'account',
    required: [
      ['科目编码', '科目代码'],
      ['科目名称'],
    ],
    bonus: [['科目类别', '类别'], ['余额方向', '方向']],
    deny: [['本期借方', '期初余额']],
  },
  {
    // 发票明细
    kind: 'invoice',
    required: [['发票号码', '发票号', '数电发票号码']],
    bonus: [['价税合计'], ['销方', '购方']],
  },
];

const matchAny = (cells: string[], keys: string[]) =>
  cells.some((cell) => keys.some((key) => cell.includes(normalize(key))));

/** 识别一份表格属于哪类资料 */
export function detectTableKind(rows: Cell[][]): DetectionResult {
  const depth = Math.min(rows.length, 20);
  let best: DetectionResult = { kind: 'unknown', reason: '没有找到可识别的表头', headerRow: -1, score: 0 };

  for (let index = 0; index < depth; index += 1) {
    const cells = (rows[index] || []).map((cell) => normalize(cell));
    if (!cells.some((cell) => cell)) continue;

    RULES.forEach((rule) => {
      let score = 0;
      const hits: string[] = [];
      const requiredHit = rule.required.every((keys) => {
        const ok = matchAny(cells, keys);
        if (ok) hits.push(keys[0]);
        return ok;
      });
      if (!requiredHit) return;

      score += rule.required.length * 2;
      (rule.bonus || []).forEach((keys) => {
        if (matchAny(cells, keys)) {
          score += 1;
          hits.push(keys[0]);
        }
      });
      (rule.deny || []).forEach((keys) => {
        if (matchAny(cells, keys)) score -= 3;
      });

      if (score > best.score) {
        best = {
          kind: rule.kind,
          reason: `表头含 ${hits.slice(0, 4).join(' / ')}`,
          headerRow: index,
          score,
        };
      }
    });
  }

  return best;
}

/** 多个文件的识别结果汇总，用于界面提示 */
export function detectBatch(files: Array<{ name: string; rows: Cell[][] }>) {
  return files.map((file) => ({ ...file, detection: detectTableKind(file.rows) }));
}
