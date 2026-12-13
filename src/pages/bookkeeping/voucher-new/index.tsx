import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Button, DatePicker, Dropdown, Input, Menu, Message, Modal, Select, Switch, Tag } from '@arco-design/web-react';
import { IconDown } from '@arco-design/web-react/icon';
import moneyRp from '@/assets/money_rp.png';
import { useHistory } from 'react-router-dom';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { createCustomVoucher, voucherStatusText } from '@/bookkeeping/utils';
import { getUser } from '@/utils/auth';
import AccountPicker from '@/components/AccountPicker';
import { enterpriseApi } from '@/utils/apiClient';

const AMT_COLS = ['亿', '千', '百', '十', '万', '千', '百', '十', '元', '角', '分'];
const ROWS_MIN = 5;

interface Row {
  key: string;
  summary: string;
  accountCode: string;
  accountName: string;
  debit: string;
  credit: string;
  cashflowItem?: string;
  qty: string;
  price: string;
  currency: string;
  amountFx: string;
  rate: string;
  /** 摘要行高（拖拽调整） */
  rowH?: number;
}

const emptyRow = (): Row => ({
  key: `r-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  summary: '',
  accountCode: '',
  accountName: '',
  debit: '',
  credit: '',
  cashflowItem: undefined,
  qty: '',
  price: '',
  currency: '',
  amountFx: '',
  rate: '',
});

const num = (s: string) => {
  const v = parseFloat(String(s).replace(/,/g, ''));
  return Number.isFinite(v) ? v : 0;
};

/** 金额 → 11 个数字位（亿千百十万千百十元角分），按分取整 */
const CN_NUM = ['零', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖'];
const CN_FRACTION = ['角', '分'];
const CN_UNIT = [
  ['元', '万', '亿'],
  ['', '拾', '佰', '仟'],
];

/** 金额转中文大写（打印凭证用），如 40500 → 肆万零伍佰元整 */
export function amountToChinese(n: number): string {
  if (!Number.isFinite(n) || n === 0) return '零元整';
  const head = n < 0 ? '负' : '';
  let num = Math.abs(n);
  let s = '';

  for (let i = 0; i < CN_FRACTION.length; i += 1) {
    s += (CN_NUM[Math.floor(num * 10 * 10 ** i) % 10] + CN_FRACTION[i]).replace(/零./, '');
  }
  s = s || '整';
  num = Math.floor(num);

  for (let i = 0; i < CN_UNIT[0].length && num > 0; i += 1) {
    let part = '';
    for (let j = 0; j < CN_UNIT[1].length && num > 0; j += 1) {
      part = CN_NUM[num % 10] + CN_UNIT[1][j] + part;
      num = Math.floor(num / 10);
    }
    s = part.replace(/(零.)*零$/, '').replace(/^$/, '零') + CN_UNIT[0][i] + s;
  }

  return (
    head +
    s
      .replace(/(零.)*零元/, '元')
      .replace(/(零.)+/g, '零')
      .replace(/^整$/, '零元整')
  );
}

const digitCells = (text: string) => {
  const v = parseFloat(String(text || '').replace(/,/g, ''));
  if (!Number.isFinite(v) || v === 0) return Array.from({ length: 11 }).map(() => '');
  const cents = Math.round(Math.abs(v) * 100).toString().padStart(11, ' ').slice(-11);
  return Array.from({ length: 11 }).map((_, i) => (cents[i] === ' ' ? '' : cents[i]));
};

/** 金额分栏显示：11 个等宽格子（亿…分），与表头逐格对齐 */
function MoneyDigits({ text, caret }: { text: string; caret?: boolean }) {
  const value = Number(text) || 0;
  const cents = value ? Math.round(Math.abs(value) * 100) : 0;
  const raw = cents ? String(cents).slice(-11) : '';
  const padded = raw.padStart(11, ' ').split('');
  const caretAt = caret ? 10 - raw.length : -1;
  return (
    <div className={`amt-digits${value < 0 ? ' negative' : ''}`}>
      {padded.map((ch, i) => (
        <span key={i} className="amt-digit">
          {ch !== ' ' ? ch : i === caretAt ? <i className="amt-caret" /> : ''}
        </span>
      ))}
    </div>
  );
}

/** 金额分栏输入：外观是 11 个数字栏（亿…分），输入用隐藏 input 承接 */
function AmountCell({
  text,
  onChange,
  onKeyDown,
  onFocus,
  active,
  cellRef,
  readOnly,
}: {
  text: string;
  onChange: (v: string) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onFocus: () => void;
  active: boolean;
  cellRef?: (el: HTMLInputElement | null) => void;
  readOnly?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const emitted = useRef<string>('');

  // digits：以「分」为单位的纯数字串（金额的唯一真相）
  const [digits, setDigits] = useState<string>(() => {
    const n = Math.round(Math.abs(Number(text) || 0) * 100);
    return n ? String(n).slice(-11) : '';
  });
  // caret：数字串里的插入位置（0..len）
  const [caret, setCaret] = useState<number>(0);
  // fracPos：按小数点后，还差几位没落位（0=待填角，1=待填分，null=普通模式）
  const [fracPos, setFracPos] = useState<number | null>(null);

  useEffect(() => {
    if (text !== emitted.current) {
      const n = Math.round(Math.abs(Number(text) || 0) * 100);
      const next = n ? String(n).slice(-11) : '';
      setDigits(next);
      setCaret(next.length);
      setFracPos(null);
    }
  }, [text]);

  const commit = (next: string, nextCaret: number) => {
    const trimmed = next.replace(/^0+(?=\d)/, '');
    setDigits(trimmed);
    setCaret(Math.max(0, Math.min(trimmed.length, nextCaret)));
    const num = trimmed ? Number(trimmed) / 100 : 0;
    const value = `${Number(text) < 0 && num ? '-' : ''}${num.toFixed(2)}`;
    emitted.current = value;
    onChange(value);
  };

  const cells = digits.padStart(11, ' ').split('');
  const caretkCol = Math.max(0, Math.min(11, 11 - digits.length + caret));

  /** 普通数字：caret 在中间则替换那一位，否则追加（KD 式从右往左进） */
  const typeDigit = (d: string) => {
    if (fracPos === 0 || fracPos === 1) {
      const n = Number(digits || 0);
      const intPart = Math.floor(n / 100);
      const frac = n % 100;
      const next =
        fracPos === 0
          ? intPart * 100 + Number(d) * 10 + (frac % 10)
          : intPart * 100 + Math.floor(frac / 10) * 10 + Number(d);
      const str = String(next);
      setFracPos(fracPos + 1);
      commit(str, str.length);
      return;
    }
    let next: string;
    let c: number;
    if (caret < digits.length) {
      next = digits.slice(0, caret) + d + digits.slice(caret + 1);
      c = caret + 1;
    } else {
      next = (digits + d).slice(-11);
      c = next.length;
    }
    setFracPos(null);
    commit(next, c);
  };

  /** 小数点：把已输入的数字当作整数部分，后续两位落到角/分 */
  const typeDot = () => {
    if (fracPos !== null) return;
    const n = Number(digits || 0);
    const str = String(n * 100);
    setFracPos(0);
    commit(str, str.length);
  };

  const handleKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (/^[0-9]$/.test(e.key)) {
      e.preventDefault();
      typeDigit(e.key);
      return;
    }
    if (e.key === '.' || e.key === ',' || e.key === '，' || e.key === '。') {
      e.preventDefault();
      typeDot();
      return;
    }
    if (e.key === 'Backspace') {
      e.preventDefault();
      setFracPos(null);
      if (!caret) return;
      commit(digits.slice(0, caret - 1) + digits.slice(caret), caret - 1);
      return;
    }
    if (e.key === 'Delete') {
      e.preventDefault();
      setFracPos(null);
      commit(digits.slice(0, caret) + digits.slice(caret + 1), caret);
      return;
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setFracPos(null);
      setCaret((c) => Math.max(0, c - 1));
      return;
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setFracPos(null);
      setCaret((c) => Math.min(digits.length, c + 1));
      return;
    }
    onKeyDown(e);
  };

  const handleCellClick = (event: React.MouseEvent<HTMLTableCellElement>) => {
    if (readOnly) return;
    onFocus();
    // 点哪里都从末尾继续录入（想改某一位用左右方向键移动）
    setFracPos(null);
    setCaret(digits.length);
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  return (
    <td className={`amt-cell${active ? ' active' : ''}`} colSpan={11} onClick={handleCellClick}>
      <div className="amt-wrap" ref={wrapRef}>
        <div className={`amt-digits${Number(text) < 0 ? ' negative' : ''}`}>
          {cells.map((ch, i) => (
            <span key={i} className="amt-digit">
              {ch !== ' ' ? ch : ''}
            </span>
          ))}
        </div>
        {active && !readOnly && (
          <i className="amt-caret" style={{ left: `${(caretkCol / 11) * 100}%` }} aria-hidden />
        )}
        {active && (
          <input
            ref={(el) => {
              inputRef.current = el;
              cellRef?.(el);
            }}
            className="amt-input"
            value={text}
            onFocus={onFocus}
            onChange={() => undefined}
            onKeyDown={handleKey}
            inputMode="decimal"
            readOnly={readOnly}
            autoFocus
          />
        )}
      </div>
    </td>
  );
}

export default function VoucherNewPage() {
  const { enterprise, data, allData, accounts, period, updateData, updateAllData, locked } = useEnterprise() as any;
  /** 跨期间更新：查看/编辑历史期间的凭证时不能只写当前期间 */
  const patchAll = (fn: (cur: any) => any) => (updateAllData ? updateAllData(fn) : updateData(fn));
  const location = useLocation();
  const history = useHistory();
  const draftRestored = useRef(false);
  const DRAFT_KEY = 'vl_voucher_draft';
  const [word, setWord] = useState('记');
  const [number, setNumber] = useState('');
  const [date, setDate] = useState<Date | undefined>(undefined);
  const [attach, setAttach] = useState('0');
  const [rows, setRows] = useState<Row[]>(() => Array.from({ length: ROWS_MIN }, emptyRow));
  const [active, setActive] = useState<string>('');
  const [tpls, setTpls] = useState<any[]>([]);
  const [pickerRow, setPickerRow] = useState<string | null>(null);
  const [subjectQuery, setSubjectQuery] = useState('');
  const [subjectIndex, setSubjectIndex] = useState(0);
  const [tplSaveOpen, setTplSaveOpen] = useState(false);
  const [tplName, setTplName] = useState('');
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [autoSummary, setAutoSummary] = useState(true);
  const [calcOpen, setCalcOpen] = useState(false);
  const [calcExpr, setCalcExpr] = useState('');
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [attachOpen, setAttachOpen] = useState(false);
  const [attachItems, setAttachItems] = useState<any[]>([]);
  const [attachBusy, setAttachBusy] = useState(false);
  const [attachAll, setAttachAll] = useState<any[]>([]);
  const [cfOpen, setCfOpen] = useState<string | null>(null);
  const [cfItems, setCfItems] = useState<{ name: string; group: string }[]>([]);
  const [tplOpen, setTplOpen] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState<string | null>(null);
  const [summaryBank, setSummaryBank] = useState<string[]>([]);
  const [extras, setExtras] = useState<'none' | 'qty' | 'fx'>('none');
  const [printCfg, setPrintCfg] = useState<any>({ paper: 'A4', perPage: 2, showChinese: true, font: '宋体', margin: 10 });
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const maker = getUser()?.display_name || getUser()?.account || '-';

  const periodEnd = useMemo(() => {
    const [y, m] = (period?.key || '2026-11').split('-').map(Number);
    return new Date(y, m, 0);
  }, [period]);

  // 从其它页签切回来时，把没保存的草稿恢复出来
  useEffect(() => {
    if (new URLSearchParams(location.search).get('edit')) return;
    try {
      const raw = sessionStorage.getItem(DRAFT_KEY);
      if (!raw) return;
      const draft = JSON.parse(raw);
      if (!draft?.rows?.length) return;
      draftRestored.current = true;
      if (draft.rows) setRows(draft.rows);
      if (draft.word) setWord(draft.word);
      if (draft.number) setNumber(String(draft.number));
      if (draft.attach) setAttach(String(draft.attach));
      if (draft.date) setDate(new Date(draft.date));
      Message.info('已恢复上次未保存的凭证草稿');
    } catch {
      /* ignore */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (draftRestored.current) return;
    setDate(periodEnd);
  }, [periodEnd]);

  // 只维护流水号，与金蝶一致（凭证字号 = 凭证字 + 号）
  // 号由服务端按「账套 + 期间 + 凭证字」取，避免多人同时新增拿到同一个号
  const refreshNumber = useCallback(() => {
    enterpriseApi
      .nextVoucherNumber(period?.key || '2026-11', word)
      .then((res: any) => {
        // 刚保存后服务端可能还没同步，本地已存在更大号时以本地为准，避免「保存并新增」拿到重复号
        const prefix = `${word}-${(period?.key || '2026-11').replace('-', '')}-`;
        const localMax = (data.vouchers || [])
          .filter((v: any) => String(v.number || '').startsWith(prefix))
          .reduce((max: number, v: any) => {
            const tail = Number(String(v.number).slice(prefix.length));
            return Number.isFinite(tail) && tail > max ? tail : max;
          }, 0);
        setNumber(String(Math.max(Number(res.next) || 0, localMax + 1)));
      })
      .catch(() => {
        const count = (data.vouchers || []).filter((v: any) => (v.date || '').startsWith(period?.key || '')).length;
        setNumber(String(count + 1));
      });
  }, [period, word, data]);

  useEffect(() => {
    if (draftRestored.current) return;
    // 以 URL 是否带 edit 判断是否在编辑既有凭证：编辑时保留原号，
    // 避免挂载时 currentId 尚为空的空档被「下一号」覆盖
    const editing = new URLSearchParams(location.search).get('edit');
    if (editing) return;
    if (currentId) return;
    refreshNumber();
  }, [refreshNumber, currentId, location.search]);

  useEffect(() => {
    enterpriseApi
      .templates()
      .then((res) => setTpls((res.items || []).filter((t: any) => (t.entries || []).length)))
      .catch(() => undefined);
  }, []);

  const periodVouchers = useMemo(
    () =>
      ((data as any).vouchers || [])
        .filter((v: any) => (v.date || '').startsWith(period?.key || ''))
        .slice()
        .sort((a: any, b: any) => String(a.number).localeCompare(String(b.number))),
    [data, period]
  );

  const currentVoucher = useMemo(() => {
    const all: any[] = ((allData as any)?.[enterprise?.id]?.vouchers || []) as any[];
    return all.find((v: any) => String(v.id) === String(currentId));
  }, [allData, enterprise, currentId]);

  /** 单据只读：已审核 / 已记账 都不可改 */
  // 只有期间结账/锁账才禁止编辑；已记账/已审核凭证仍可打开修改
  const readonly = !!locked;

  const loadVoucher = (v: any) => {
    if (!v) return;
    const parts = String(v.number || '').split('-');
    setWord(parts[0] || '记');
    setNumber(parts[parts.length - 1] || '1');
    setDate(v.date ? new Date(v.date) : periodEnd);
    setAttach(String(v.attachCount ?? 0));
    const entries = (v.entries || []).map((e: any, i: number) => ({
      key: `e-${i}-${Date.now()}`,
      summary: e.summary || '',
      accountCode: e.accountCode || '',
      accountName: e.accountName || '',
      debit: e.debit ? String(e.debit) : '',
      credit: e.credit ? String(e.credit) : '',
      cashflowItem: e.cashflowItem,
      qty: e.qty ? String(e.qty) : '',
      price: e.price ? String(e.price) : '',
      currency: e.currency || '',
      amountFx: e.amountFx ? String(e.amountFx) : '',
      rate: e.rate ? String(e.rate) : '',
    }));
    setRows(entries.length ? [...entries, ...Array.from({ length: Math.max(0, ROWS_MIN - entries.length) }, emptyRow)] : Array.from({ length: ROWS_MIN }, emptyRow));
    setCurrentId(String(v.id));
  };

  // 从「查凭证 → 修改」跳过来时直接载入该单据（跨期间，必须用全量数据）
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('edit');
    if (!id) return;
    const all: any[] = ((allData as any)?.[enterprise?.id]?.vouchers || []) as any[];
    const target = all.find((v: any) => String(v.id) === String(id));
    if (target) loadVoucher(target);
  }, [location.search, (data as any).vouchers.length, allData]);

  const resetNew = () => {
    setCurrentId(null);
    setRows(Array.from({ length: ROWS_MIN }, emptyRow));
    setAttach('0');
    refreshNumber();
    setDate(periodEnd);
  };

  const step = (dir: -1 | 1) => {
    if (!periodVouchers.length) return;
    const idx = periodVouchers.findIndex((v: any) => String(v.id) === String(currentId));
    if (idx < 0) {
      loadVoucher(dir > 0 ? periodVouchers[0] : periodVouchers[periodVouchers.length - 1]);
      return;
    }
    const target = periodVouchers[idx + dir];
    if (target) loadVoucher(target);
    else if (dir > 0) resetNew();
    // 首张再往前：循环到最后一张（金蝶翻页也是循环的）
    else loadVoucher(periodVouchers[periodVouchers.length - 1]);
  };

  const loadAttachments = async () => {
    try {
      const res: any = await enterpriseApi.attachments();
      const items = (res?.items || []) as any[];
      setAttachItems(items.filter((x) => Number(x.voucher_id) === Number(currentId)));
      setAttachAll(items.filter((x) => Number(x.voucher_id) !== Number(currentId)));
    } catch {
      setAttachItems([]);
      setAttachAll([]);
    }
  };

  const openAttachments = async () => {
    setAttachOpen(true);
    setAttachBusy(true);
    try {
      await loadAttachments();
      const res: any = await enterpriseApi.attachments();
      const mine = (res.items || []).filter((a: any) => String(a.voucher_id) === String(currentId));
      setAttachItems(mine);
    } catch {
      setAttachItems([]);
    } finally {
      setAttachBusy(false);
    }
  };

  const uploadAttachment = (file?: File | null) => {
    if (!file) return;
    const vid = Number(currentId);
    if (!Number.isFinite(vid)) {
      Message.warning('请先保存凭证，再上传附件');
      return;
    }
    setAttachBusy(true);
    enterpriseApi
      .uploadAttachment(vid, file)
      .then(async () => {
        Message.success('附件已上传');
        await openAttachments();
        const res: any = await enterpriseApi.attachments().catch(() => null);
        const mine = (res?.items || []).filter((x: any) => Number(x.voucher_id) === vid);
        if (mine.length) setAttach(String(mine.length));
      })
      .catch((e: any) => Message.error(String(e.message || e)))
      .finally(() => setAttachBusy(false));
  };
  useEffect(() => {
    enterpriseApi
      .cashflowItemNames()
      .then((res: any) => setCfItems(res.items || []))
      .catch(() => undefined);
  }, []);

  useEffect(() => { loadSummaries(); }, []);

  useEffect(() => {
    (enterpriseApi as any)
      .printTemplates()
      .then((res: any) => res?.config && setPrintCfg(res.config))
      .catch(() => undefined);
  }, []);

  const paperSize = printCfg.paper === '241x140' ? '241mm 140mm' : printCfg.paper === '210x297' ? '210mm 297mm' : 'A4 portrait';

  const loadSummaries = () => {
    enterpriseApi
      .summaries()
      .then((res: any) => setSummaryBank(res.items || []))
      .catch(() => undefined);
  };

  const isCashAccount = (code: string) => /^(1001|1002|1012)/.test(code || '');
  const recentAccounts = useMemo(() => {
    const freq = new Map<string, number>();
    ((data as any).vouchers || []).forEach((v: any) =>
      (v.entries || []).forEach((e: any) => {
        if (e.accountCode) freq.set(e.accountCode, (freq.get(e.accountCode) || 0) + 1);
      })
    );
    return Array.from(freq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([code]) => code);
  }, [data]);
  const debitTotal = rows.reduce((s, r) => s + num(r.debit), 0);
  const creditTotal = rows.reduce((s, r) => s + num(r.credit), 0);
  const diff = Math.round((debitTotal - creditTotal) * 100) / 100;
  const balanced = Math.abs(diff) < 0.005;

  const updateRow = (key: string, patch: Partial<Row>) =>
    setRows((cur) => cur.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  /** 拖动摘要格右下角调整这一行的高度（金蝶同款） */
  const startRowResize = (event: React.MouseEvent, rowKey: string) => {
    event.preventDefault();
    event.stopPropagation();
    const startY = event.clientY;
    const current = rows.find((r) => r.key === rowKey)?.rowH || 60;
    const onMove = (e: MouseEvent) => {
      const next = Math.min(240, Math.max(60, current + (e.clientY - startY)));
      setRows((cur) => cur.map((r) => (r.key === rowKey ? { ...r, rowH: next } : r)));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const cellId = (rowKey: string, field: string) => `${rowKey}:${field}`;

  /** 金蝶行首 ± 按钮：增加/删除分录 */
  const addRowAfter = (key: string) => {
    setRows((cur) => {
      const idx = cur.findIndex((r) => r.key === key);
      const next = [...cur];
      next.splice(idx + 1, 0, emptyRow());
      return next;
    });
  };

  const deleteRow = (key: string) => {
    setRows((cur) => (cur.length > 1 ? cur.filter((r) => r.key !== key) : [emptyRow()]));
  };

  const focusCell = (rowKey: string, field: string) => {
    const el = inputRefs.current[cellId(rowKey, field)];
    if (el) {
      el.focus();
      el.select?.();
    }
  };

  /** Enter / Tab 顺序：摘要 → 科目 → 借方 → 贷方 → 下一行摘要 */
  const move = (rowKey: string, field: string, step: number) => {
    const order = ['summary', 'account', 'debit', 'credit'];
    const idx = rows.findIndex((r) => r.key === rowKey);
    let fi = order.indexOf(field) + step;
    let ri = idx;
    // 金蝶实测：借方金额按 Enter/Tab 直接到下一行摘要（贷方需点击进入）
    if (field === 'debit' && step > 0) {
      ri += 1;
      fi = 0;
    } else if (fi < 0) {
      ri -= 1;
      fi = 3;
    } else if (fi > 3) {
      ri += 1;
      fi = 0;
    }
    if (ri < 0) {
      focusCell(rows[0].key, 'summary');
      return;
    }
    if (ri >= rows.length) {
      setRows((cur) => [
        ...cur,
        { ...emptyRow(), summary: autoSummary ? rows.find((r) => r.key === rowKey)?.summary || '' : '' },
      ]);
      setTimeout(() => {
        // 用 setRows 回调里新建的行来定位焦点（rows 是上一帧的旧数组）
        const fresh = inputRefs.current;
        const keys = Object.keys(fresh).filter((k) => k.endsWith(':summary'));
        const lastKey = keys[keys.length - 1];
        if (lastKey) {
          fresh[lastKey].focus();
          fresh[lastKey].select?.();
        }
      }, 60);
      return;
    }
    // 金蝶「自动摘要」：进入新行摘要格时带入上一行摘要
    if (order[fi] === 'summary' && autoSummary && ri > 0 && !rows[ri].summary) {
      const prevSummary = rows[ri - 1].summary || '';
      if (prevSummary) updateRow(rows[ri].key, { summary: prevSummary });
    }
    const targetRow = rows[ri];
    const targetField = order[fi];

    // 跳到会计科目列：直接打开科目选择器（金蝶回车即选科目）
    if (targetField === 'account') {
      setActive(cellId(targetRow.key, 'account'));
      setPickerRow(targetRow.key);
      return;
    }
    // 金额格只有处于 active 时才渲染 input，必须先切 active 再聚焦
    if (targetField === 'debit' || targetField === 'credit') {
      setActive(cellId(targetRow.key, targetField));
      setTimeout(() => focusCell(targetRow.key, targetField), 30);
    } else {
      focusCell(targetRow.key, targetField);
    }
  };

  /** 金蝶行为：在金额格按 = 把本方向补成差额，使整张凭证借贷相等 */
  const autoBalance = (rowKey: string, dir: 'debit' | 'credit') => {
    const allDebit = rows.reduce((s, r) => s + num(r.debit), 0);
    const allCredit = rows.reduce((s, r) => s + num(r.credit), 0);
    const need =
      dir === 'debit'
        ? allCredit - (allDebit - num(rows.find((r) => r.key === rowKey)?.debit || ''))
        : allDebit - (allCredit - num(rows.find((r) => r.key === rowKey)?.credit || ''));
    if (need > 0) {
      updateRow(rowKey, dir === 'debit' ? { debit: need.toFixed(2) } : { credit: need.toFixed(2) });
    }
  };

  const filledSummary = () => rows.find((r) => r.summary.trim())?.summary || '';

  const saveAsTemplate = () => {
    const entries = rows
      .filter((r) => r.accountCode)
      .map((r) => ({
        fabstract: r.summary || '',
        accountNumber: r.accountCode,
        accountName: r.accountName,
        direction: num(r.debit) ? 'debit' : 'credit',
      }));
    if (!entries.length) {
      Message.error('先录几条分录再存模板');
      return;
    }
    enterpriseApi
      .createVoucherTemplate({
        name: tplName.trim() || filledSummary() || '未命名模板',
        category: '日常支出',
        summary_template: filledSummary(),
        entries,
      })
      .then(() => {
        Message.success('已保存为凭证模板');
        setTplSaveOpen(false);
        enterpriseApi.templates().then((res) => setTpls((res.items || []).filter((t: any) => (t.entries || []).length)));
      })
      .catch((e: any) => Message.error(String(e.message || e)));
  };

  const evalCalc = () => {
    try {
      if (!/[\d+\-*/().\s]/.test(calcExpr) || /[^\d+\-*/().\s]/.test(calcExpr)) throw new Error('只能输入数字和 + - * / ( )');
      const value = Function('return (' + calcExpr + ')')();
      const result = Math.round(Number(value) * 100) / 100;
      if (!Number.isFinite(result)) throw new Error('计算结果无效');
      const [rowKey, field] = (active || '').split(':');
      if (rowKey && (field === 'debit' || field === 'credit')) {
        updateRow(rowKey, field === 'debit' ? { debit: String(result) } : { credit: String(result) });
      }
      Message.success('= ' + result);
      setCalcOpen(false);
      setCalcExpr('');
    } catch (e) {
      Message.error(String((e as Error).message));
    }
  };

  const onAmountKey = (e: React.KeyboardEvent<HTMLInputElement>, rowKey: string, dir: 'debit' | 'credit') => {
    const autoKeys = ['=', '＋', '＝', '+'];
    if (autoKeys.includes(e.key) || e.code === 'Equal' || e.code === 'NumpadAdd') {
      e.preventDefault();
      autoBalance(rowKey, dir);
      return;
    }
    if (e.key === ' ' || e.key === 'Spacebar') {
      e.preventDefault();
      const row = rows.find((r) => r.key === rowKey);
      if (row) updateRow(rowKey, { debit: row.credit, credit: row.debit });
      return;
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      move(rowKey, dir, e.shiftKey ? -1 : 1);
    }
  };

  const applyTemplate = (id: number) => {
    const tpl = tpls.find((t) => t.id === id);
    if (!tpl) return;
    const list = (tpl.entries || []).map((e: any, i: number) => ({
      key: `t-${i}`,
      summary: e.fabstract || tpl.summary_template || '',
      accountCode: e.accountNumber || '',
      accountName: e.accountName || '',
      debit: '',
      credit: '',
    }));
    setRows(list.length ? list : [emptyRow()]);
    Message.info(`已按模板「${tpl.name}」带入科目，请填金额`);
  };

  /** 红字冲销：复制当前凭证，金额取负，生成一张冲销凭证 */
  const reverseVoucher = () => {
    if (locked) {
      Message.warning('期间已结账，不能红字冲销');
      return;
    }
    if (!currentVoucher) {
      Message.warning('请先保存凭证，再红字冲销');
      return;
    }
    Modal.confirm({
      title: '红字冲销这张凭证？',
      content: `将按 ${currentVoucher.number} 生成一张金额为负的冲销凭证，原凭证保留。`,
      okText: '确认冲销',
      cancelText: '取消',
      onOk: () => {
        const tag = (period?.key || '2026-11').replace('-', '');
        const prefix = `${word}-${tag}-`;
        const maxSeq = (data.vouchers || [])
          .filter((v: any) => String(v.number || '').startsWith(prefix))
          .reduce((max: number, v: any) => {
            const tail = Number(String(v.number).slice(prefix.length));
            return Number.isFinite(tail) && tail > max ? tail : max;
          }, 0);
        const nextNumber = `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
        const reversal = {
          ...currentVoucher,
          id: `v-reverse-${Date.now()}`,
          number: nextNumber,
          summary: `冲销 ${currentVoucher.number} ${currentVoucher.summary || ''}`.trim(),
          status: 'draft',
          source: 'manual',
          templateName: '红字冲销',
          invoiceIds: [],
          attachCount: 0,
          createdAt: new Date().toISOString(),
          entries: (currentVoucher.entries || []).map((entry: any, index: number) => ({
            ...entry,
            id: `${currentVoucher.id}-r${index}`,
            debit: -Math.abs(Number(entry.debit) || 0),
            credit: -Math.abs(Number(entry.credit) || 0),
          })),
        };
        patchAll((current: any) => ({ ...current, vouchers: [...current.vouchers, reversal] }));
        Message.success(`已生成红字冲销凭证 ${nextNumber}`);
        setCurrentId(reversal.id);
      },
    });
  };

  const save = (andNew = false) => {
    // 金蝶式逐行校验：第 N 条分录「摘要 / 会计科目 / 金额」不能为空
    const touchedRows = rows.filter(
      (r) => r.summary || r.accountCode || num(r.debit) || num(r.credit)
    );
    if (!touchedRows.length) {
      Message.error('请先录入分录');
      return;
    }
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      const hasAny = r.summary || r.accountCode || num(r.debit) || num(r.credit);
      if (!hasAny) continue;
      if (!String(r.summary || '').trim()) {
        Message.error(`第${i + 1}条分录摘要不能为空！`);
        return;
      }
      if (!r.accountCode) {
        Message.error(`第${i + 1}条分录会计科目不能为空！`);
        return;
      }
      if (!num(r.debit) && !num(r.credit)) {
        Message.error(`第${i + 1}条分录金额不能为空！`);
        return;
      }
    }
    const filled = rows.filter((r) => r.accountCode || num(r.debit) || num(r.credit));
    if (!balanced) {
      Message.error(`借贷不平衡，差额 ${diff.toFixed(2)}`);
      return;
    }
    const lines = filled.map((r) => ({
      accountCode: r.accountCode,
      debit: num(r.debit),
      credit: num(r.credit),
      summary: r.summary || filled[0].summary || '',
      cashflowItem: r.cashflowItem,
      qty: num(r.qty) || undefined,
      price: num(r.price) || undefined,
      currency: r.currency || undefined,
      amountFx: num(r.amountFx) || undefined,
      rate: num(r.rate) || undefined,
    }));
    try {
      const voucher = createCustomVoucher(
        {
          date: date ? ymd(date) : periodEnd.toISOString().slice(0, 10),
          summary: filled[0].summary || '手工凭证',
          lines,
          periodKey: period?.key || '',
        },
        data.vouchers,
        accounts
      );
      // createCustomVoucher 只保留标准字段，数量/外币/现金流等项目要补回去
      const voucherWithExtras = {
        ...voucher,
        entries: (voucher.entries || []).map((entry: any, i: number) => {
          const source = lines[i] || {};
          return {
            ...entry,
            cashflowItem: (source as any).cashflowItem,
            qty: (source as any).qty,
            price: (source as any).price,
            currency: (source as any).currency,
            amountFx: (source as any).amountFx,
            rate: (source as any).rate,
          };
        }),
      };
      // 凭证字号尊重页面上填的「凭证字 + 号」，与金蝶一致：记-2
      const tag = (period?.key || '2026-11').replace('-', '');
      const tail = String(number || '1').padStart(3, '0');
      const finalNumber = `${word}-${tag}-${tail}`;

      // 编辑既有凭证：原地替换，不改状态
      if (currentId && currentVoucher) {
        const entries = filled.map((r, i) => ({
          id: `${currentVoucher.id}-e${i}`,
          summary: r.summary || filled[0].summary || '',
          accountCode: r.accountCode,
          accountName: r.accountName,
          debit: num(r.debit),
          credit: num(r.credit),
          cashflowItem: r.cashflowItem,
          qty: num(r.qty) || undefined,
          price: num(r.price) || undefined,
          currency: r.currency || undefined,
          amountFx: num(r.amountFx) || undefined,
          rate: num(r.rate) || undefined,
        }));
        patchAll((current: any) => ({
          ...current,
          vouchers: current.vouchers.map((v: any) =>
            String(v.id) === String(currentId)
              ? { ...v, number: finalNumber, date: date ? ymd(date) : v.date, attachCount: Number(attach) || 0, entries }
              : v
          ),
        }));
        Message.success(`已保存 ${finalNumber}`);
        if (andNew) resetNew();
        return;
      }

      patchAll((current: any) => ({
        ...current,
        vouchers: [{ ...voucherWithExtras, number: finalNumber, attachCount: Number(attach) || 0 }, ...current.vouchers],
      }));
      Message.success(`已保存 ${finalNumber}`);
      sessionStorage.removeItem(DRAFT_KEY);
      if (andNew) {
        setRows(Array.from({ length: ROWS_MIN }, emptyRow));
        setAttach('0');
        refreshNumber();
      }
    } catch (e) {
      Message.error(e instanceof Error ? e.message : '保存失败');
    }
  };

  useEffect(() => {
    if (currentId) return;
    const hasContent = rows.some((r) => r.summary || r.accountCode || r.debit || r.credit);
    if (!hasContent) {
      sessionStorage.removeItem(DRAFT_KEY);
      return;
    }
    try {
      sessionStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({ word, number, attach, date: date ? date.toISOString() : '', rows })
      );
    } catch {
      /* ignore */
    }
  }, [rows, word, number, attach, date, currentId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === 'F7') {
        e.preventDefault();
        setCalcOpen(true);
        return;
      }
      if (e.key === 'F7' && !e.ctrlKey && !e.metaKey) {
        // 金蝶：F7 = 打开「凭证摘要库」（科目选择走点击/回车）
        e.preventDefault();
        const rowKey = (active || '').split(':')[0] || rows[0].key;
        loadSummaries();
        setSummaryOpen(rowKey);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        setTplOpen(true);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        save(false);
      } else if (e.key === 'F12') {
        e.preventDefault();
        save(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const accountOptions = useMemo(
    () => (accounts || []).map((a) => ({ label: `${a.code} ${a.name}`, value: a.code })),
    [accounts]
  );

  const subjectOptions = useMemo(() => {
    const q = subjectQuery.trim();
    const all = accounts || [];
    if (!q) return all.slice(0, 80);
    const rank = (a: any) => {
      const code = String(a.code);
      const name = String(a.name);
      if (code === q) return 0;
      if (code.startsWith(q)) return 1;
      if (code.includes(q)) return 2;
      if (name.includes(q)) return 3;
      return 9;
    };
    return all
      .map((a: any) => ({ a, r: rank(a) }))
      .filter((x: any) => x.r < 9)
      .sort((x: any, y: any) => x.r - y.r || String(x.a.code).localeCompare(String(y.a.code)))
      .slice(0, 80)
      .map((x: any) => x.a);
  }, [accounts, subjectQuery]);

  const openSubjectPicker = (rowKey: string) => {
    if (readonly) return;
    setSubjectQuery('');
    setSubjectIndex(0);
    setPickerRow(rowKey);
  };

  const pickSubject = (rowKey: string, subject: { code: string; name: string }) => {
    updateRow(rowKey, { accountCode: subject.code, accountName: subject.name });
    setPickerRow(null);
    setSubjectQuery('');
    setTimeout(() => move(rowKey, 'account', 1), 30);
  };

  return (
    <div className="vp-page">
      <style>{styles}</style>
      <style>{`@media print { @page { size: ${paperSize}; margin: ${printCfg.margin || 10}mm; } .vp-sheet { font-family: ${printCfg.font || '宋体'}; } }`}</style>

      <div className="vp-toolbar">
        <div className="left">
          {currentVoucher ? (
            <>
              <Button type="primary" onClick={resetNew}>新增</Button>
              <Button onClick={() => save(false)} disabled={locked || readonly}>保存</Button>
              <Button onClick={() => window.print()}>打印</Button>
              <Button
                onClick={() => {
                  patchAll((current: any) => ({
                    ...current,
                    vouchers: current.vouchers.map((v: any) =>
                      String(v.id) === String(currentId) ? { ...v, status: 'audited' } : v
                    ),
                  }));
                  Message.success('已审核');
                }}
              >
                审核
              </Button>
              <Button
                onClick={() => {
                const copyId = `v-copy-${Date.now()}`;
                  patchAll((current: any) => {
                    const source = current.vouchers.find((v: any) => String(v.id) === String(currentId));
                    if (!source) return current;
                    return {
                      ...current,
                      vouchers: [
                        {
                          ...source,
                          id: copyId,
                          number: (() => {
                            const parts = String(source.number || '').split('-');
                            const w = parts[0] || '记';
                            const t = parts[1] || (period?.key || '2026-11').replace('-', '');
                            const prefix = `${w}-${t}-`;
                            const max = current.vouchers
                              .filter((v: any) => String(v.number || '').startsWith(prefix))
                              .reduce((m: number, v: any) => {
                                const tail = Number(String(v.number).slice(prefix.length));
                                return Number.isFinite(tail) && tail > m ? tail : m;
                              }, 0);
                            return `${prefix}${String(max + 1).padStart(3, '0')}`;
                          })(),
                          status: 'draft',
                          entries: (source.entries || []).map((e: any, i: number) => ({ ...e, id: `${copyId}-e${i}` })),
                        },
                        ...current.vouchers,
                      ],
                    };
                  });
                  setCurrentId(copyId);
                  Message.success('已复制为新凭证');
                }}
              >
                复制
              </Button>
              <Button
                status="danger"
                onClick={() => {
                  patchAll((current: any) => ({
                    ...current,
                    vouchers: current.vouchers.filter((v: any) => String(v.id) !== String(currentId)),
                  }));
                  Message.success('已删除');
                  currentId ? setCurrentId(null) : undefined;
                  setRows(Array.from({ length: ROWS_MIN }, emptyRow));
                  refreshNumber();
                }}
              >
                删除
              </Button>
              <Button onClick={() => setCfOpen(rows.find((r) => isCashAccount(r.accountCode))?.key || null)}>
                现金流量
              </Button>
            </>
          ) : (
            <>
              <Button type="primary" onClick={() => save(true)} disabled={locked}>
                保存并新增
              </Button>
              <Button onClick={() => save(false)} disabled={locked}>
                保存
              </Button>
            </>
          )}
          <Dropdown
            droplist={
              <Menu onClickMenuItem={(key) => {
                if (key === 'tpl') {
                  setTplOpen(true);
                } else if (key === 'save-tpl') {
                  setTplName(filledSummary());
                  setTplSaveOpen(true);
                } else if (key === 'options') {
                  setOptionsOpen(true);
                } else if (key === 'print-cfg') {
                  window.print();
                } else if (key === 'reverse') {
                  reverseVoucher();
                } else if (key === 'print') {
                  window.print();
                }
              }}>
                <Menu.Item key="tpl">从模板生成凭证</Menu.Item>
                <Menu.Item key="save-tpl">保存为凭证模板</Menu.Item>
                <Menu.Item key="reverse">红字冲销</Menu.Item>
                <Menu.Item key="options">选项</Menu.Item>
                <Menu.Item key="print">打印</Menu.Item>
                <Menu.Item key="print-cfg">打印设置</Menu.Item>
              </Menu>
            }
          >
            <Button>
              更多 <IconDown />
            </Button>
          </Dropdown>
          <a
            style={{ marginLeft: 8, fontSize: 12, color: 'var(--color-text-3)' }}
            onClick={() =>
              Modal.info({
                title: '如何快捷录入',
                content: (
                  <div style={{ lineHeight: 1.9, fontSize: 13 }}>
                    <div>Ctrl+S 保存 · F12 保存并新增</div>
                    <div>Ctrl+L 从模板生成 · Ctrl+F7 计算器</div>
                    <div>= 自动平衡 · 空格 借贷互换</div>
                    <div>小键盘 / 复制首条摘要 · 小键盘 . 复制上条摘要</div>
                    <div>F7 选择会计科目 · Enter 下一格</div>
                  </div>
                ),
              })
            }
          >
            如何快捷录入
          </a>
        </div>
        <div className="right">
          <Button size="small" type={extras === 'qty' ? 'primary' : 'secondary'} onClick={() => setExtras(extras === 'qty' ? 'none' : 'qty')}>
            数量
          </Button>
          <Button size="small" type={extras === 'fx' ? 'primary' : 'secondary'} onClick={() => setExtras(extras === 'fx' ? 'none' : 'fx')}>
            外币
          </Button>
          <span
          className="attach-icon"
          title="附件"
          onClick={() => {
            const ref = currentVoucher?.number || (currentId ? String(currentId) : '');
            if (!ref) {
              Message.warning('请先保存凭证，再上传或查看附件');
              return;
            }
            history.push(`/bookkeeping/attachments-view?voucher=${encodeURIComponent(ref)}`);
          }}
        >
          📎
        </span>
          <Button size="small" onClick={() => step(-1)} title="上一张">◀</Button>
          <Button size="small" onClick={() => step(1)} title="下一张">▶</Button>
          {currentVoucher && (
            <Tag color={currentVoucher.status === 'posted' ? 'green' : currentVoucher.status === 'audited' ? 'blue' : 'orange'}>
              {(voucherStatusText as any)[currentVoucher.status]}
            </Tag>
          )}
        </div>
      </div>

      <div className="vp-sheet">
        <div className="vp-head">
          <div className="head-left">
            <span className="field">
              凭证字
              <Select
                value={word}
                onChange={setWord}
                style={{ width: 96 }}
                size="small"
                options={[{ label: '记', value: '记' }, { label: '转', value: '转' }, { label: '付', value: '付' }, { label: '收', value: '收' }]}
              />
            </span>
            <span className="num-box">
              <Input
                value={number}
                onChange={(v) => setNumber(v)}
                style={{ width: 62 }}
                size="small"
              />
              <span className="num-arrows">
                <i
                  title="增加凭证号"
                  onClick={() => setNumber(String(Math.max(1, (parseInt(number, 10) || 0) + 1)))}
                >
                  ▲
                </i>
                <i
                  title="减少凭证号"
                  onClick={() => setNumber(String(Math.max(1, (parseInt(number, 10) || 0) - 1)))}
                >
                  ▼
                </i>
              </span>
            </span>
            <span>号</span>
            <span className="field">
              日期
              <DatePicker value={date} onChange={(v) => setDate(v as any)} size="small" style={{ width: 130 }} />
            </span>
          </div>

          <div className="head-center">
            <h1>记账凭证</h1>
            <span className="period">{(period?.key || '').slice(0, 4)}年{(period?.key || '').slice(5, 7)}期</span>
          </div>

          <div className="head-right">
            <span
              className="attach-btn"
              title="凭证附件（点击上传/查看）"
              onClick={() => {
                const ref = currentVoucher?.number || (currentId ? String(currentId) : '');
                if (!ref) {
                  Message.warning('请先保存凭证，再上传或查看附件');
                  return;
                }
                history.push(`/bookkeeping/attachments-view?voucher=${encodeURIComponent(ref)}`);
              }}
            >
              📎 附件{Number(attach) > 0 ? `(${attach})` : ''}
            </span>
            <span className="field">
              附单据
              <Input value={attach} onChange={setAttach} style={{ width: 56 }} size="small" />
              张
            </span>
          </div>
        </div>

        <table className="vp-table">
          <colgroup>
            <col style={{ width: 26 }} />
            <col style={{ width: extras === 'none' ? '30%' : '22%' }} />
            <col style={{ width: extras === 'none' ? '30%' : '22%' }} />
            {extras === 'qty' && (
              <>
                <col style={{ width: '5%' }} />
                <col style={{ width: '6%' }} />
              </>
            )}
            {extras === 'fx' && (
              <>
                <col style={{ width: '5%' }} />
                <col style={{ width: '6%' }} />
                <col style={{ width: '5%' }} />
              </>
            )}
            {Array.from({ length: 11 }).map((_, i) => (
              <col key={`dc-${i}`} style={{ width: 20 }} />
            ))}
            {Array.from({ length: 11 }).map((_, i) => (
              <col key={`cc-${i}`} style={{ width: 20 }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th className="col_operate" />
              <th>摘要</th>
              <th>会计科目</th>
              {extras === 'qty' && (
                <>
                  <th>数量</th>
                  <th>单价</th>
                </>
              )}
              {extras === 'fx' && (
                <>
                  <th>币别</th>
                  <th>原币金额</th>
                  <th>汇率</th>
                </>
              )}
              <th colSpan={11} className="col_money">
                <strong className="tit">借方金额</strong>
                <div className="money_unit">
                  {AMT_COLS.map((c, i) => (
                    <span key={`dh-${i}`} className={i === 10 ? 'last' : ''}>{c}</span>
                  ))}
                </div>
              </th>
              <th colSpan={11} className="col_money col_credit">
                <strong className="tit">贷方金额</strong>
                <div className="money_unit">
                  {AMT_COLS.map((c, i) => (
                    <span key={`ch-${i}`} className={i === 10 ? 'last' : ''}>{c}</span>
                  ))}
                </div>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} style={{ height: r.rowH ? `${r.rowH}px` : undefined }}>
                <td className="col_operate">
                  <div className="operate">
                    <a title="增加分录" className="add" onClick={() => addRowAfter(r.key)}>+</a>
                    <a title="删除分录" className="del" onClick={() => deleteRow(r.key)}>−</a>
                  </div>
                </td>
                <td className="text-cell summary-cell">
                  {!currentVoucher && (
                  <span
                    className="summary-pick"
                    title="摘要库"
                    onClick={() => {
                      if (!readonly) {
                        loadSummaries();
                        setSummaryOpen(r.key);
                      }
                    }}
                  >
                    ≡
                  </span>
                  )}
                  <textarea
                    ref={(el) => { inputRefs.current[cellId(r.key, 'summary')] = el as any; }}
                    className="cell-input summary-input"
                    readOnly={readonly}
                    value={r.summary}
                    rows={1}
                    onFocus={() => {
                      setActive(cellId(r.key, 'summary'));
                      // 金蝶：空摘要聚焦时自动带上一条有值的摘要
                      if (!readonly && !String(r.summary || '').trim()) {
                        const idx = rows.findIndex((x) => x.key === r.key);
                        for (let i = idx - 1; i >= 0; i -= 1) {
                          if (String(rows[i].summary || '').trim()) {
                            updateRow(r.key, { summary: rows[i].summary });
                            break;
                          }
                        }
                      }
                    }}
                    onChange={(e) => updateRow(r.key, { summary: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === 'Tab') {
                        e.preventDefault();
                        move(r.key, 'summary', e.shiftKey ? -1 : 1);
                        return;
                      }
                      const copyFirst = e.key === '/' || e.code === 'NumpadDivide';
                      const copyPrev = e.key === '.' || e.code === 'NumpadDecimal';
                      if (copyFirst || copyPrev) {
                        e.preventDefault();
                        const first = rows.find((x) => x.summary.trim())?.summary || '';
                        const idx = rows.findIndex((x) => x.key === r.key);
                        const prev = idx > 0 ? rows[idx - 1].summary : first;
                        updateRow(r.key, { summary: copyFirst ? first : prev });
                      }
                    }}
                  />
                  <span className="row-resize" title="拖动调整行高" onMouseDown={(e) => startRowResize(e, r.key)} />
                </td>
                <td className="text-cell account-cell" onClick={() => !readonly && openSubjectPicker(r.key)}>
                  {pickerRow === r.key ? (
                    <div className="subject-edit" onClick={(e) => e.stopPropagation()}>
                      <input
                        className="subject-input"
                        autoFocus
                        value={subjectQuery}
                        placeholder="输入编码或名称筛选"
                        onChange={(e) => {
                          setSubjectQuery(e.target.value);
                          setSubjectIndex(0);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            setSubjectIndex((i) => Math.min(i + 1, subjectOptions.length - 1));
                          } else if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            setSubjectIndex((i) => Math.max(0, i - 1));
                          } else if (e.key === 'Enter') {
                            e.preventDefault();
                            const hit = subjectOptions[subjectIndex];
                            if (hit) pickSubject(r.key, hit);
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            setPickerRow(null);
                          }
                        }}
                        onBlur={() => window.setTimeout(() => setPickerRow(null), 150)}
                      />
                      <div className="subject-drop">
                        {subjectOptions.length === 0 && <div className="subject-empty">没有匹配的科目</div>}
                        {subjectOptions.map((a: any, idx: number) => (
                          <div
                            key={a.code}
                            className={`subject-row${idx === subjectIndex ? ' active' : ''}`}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              pickSubject(r.key, a);
                            }}
                            onMouseEnter={() => setSubjectIndex(idx)}
                          >
                            <span className="code">{a.code}</span>
                            <span className="name">{a.name}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : r.accountCode ? (
                    <span className="account-picked">
                      {r.accountCode} {r.accountName}
                      {isCashAccount(r.accountCode) && (
                        <span
                          className={`cf-link${r.cashflowItem ? ' has' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!readonly) setCfOpen(r.key);
                          }}
                          title={r.cashflowItem || '指定现金流量项目'}
                        >
                          {r.cashflowItem ? `现金流：${r.cashflowItem}` : '现金流量'}
                        </span>
                      )}
                    </span>
                  ) : (
                    <span className="ph">点击或输入编码 / 名称</span>
                  )}
                </td>
                {extras === 'qty' && (
                  <>
                    <td className="text-cell">
                      <input
                        className="cell-input num"
                        value={r.qty}
                        readOnly={readonly}
                        onChange={(e) => updateRow(r.key, { qty: e.target.value.replace(/[^\d.-]/g, '') })}
                      />
                    </td>
                    <td className="text-cell">
                      <input
                        className="cell-input num"
                        value={r.price}
                        readOnly={readonly}
                        onChange={(e) => updateRow(r.key, { price: e.target.value.replace(/[^\d.-]/g, '') })}
                      />
                    </td>
                  </>
                )}
                {extras === 'fx' && (
                  <>
                    <td className="text-cell">
                      <input
                        className="cell-input"
                        value={r.currency}
                        readOnly={readonly}
                        placeholder="USD"
                        onChange={(e) => updateRow(r.key, { currency: e.target.value.toUpperCase() })}
                      />
                    </td>
                    <td className="text-cell">
                      <input
                        className="cell-input num"
                        value={r.amountFx}
                        readOnly={readonly}
                        onChange={(e) => updateRow(r.key, { amountFx: e.target.value.replace(/[^\d.-]/g, '') })}
                      />
                    </td>
                    <td className="text-cell">
                      <input
                        className="cell-input num"
                        value={r.rate}
                        readOnly={readonly}
                        onChange={(e) => updateRow(r.key, { rate: e.target.value.replace(/[^\d.-]/g, '') })}
                      />
                    </td>
                  </>
                )}
                <AmountCell
                  text={r.debit}
                  readOnly={readonly}
                  active={active === cellId(r.key, 'debit')}
                  onFocus={() => setActive(cellId(r.key, 'debit'))}
                  onChange={(v) => updateRow(r.key, { debit: v })}
                  onKeyDown={(e) => onAmountKey(e, r.key, 'debit')}
                  cellRef={(el) => { inputRefs.current[cellId(r.key, 'debit')] = el; }}
                />
                <AmountCell
                  text={r.credit}
                  readOnly={readonly}
                  active={active === cellId(r.key, 'credit')}
                  onFocus={() => setActive(cellId(r.key, 'credit'))}
                  onChange={(v) => updateRow(r.key, { credit: v })}
                  onKeyDown={(e) => onAmountKey(e, r.key, 'credit')}
                  cellRef={(el) => { inputRefs.current[cellId(r.key, 'credit')] = el; }}
                />
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td className="col_operate" />
              <td className="total-label" colSpan={extras === 'none' ? 2 : extras === 'qty' ? 4 : 5}>
                合计：{debitTotal > 0 ? amountToChinese(debitTotal) : ''}
                {!balanced && <span className="bad">（差额 {diff.toFixed(2)}）</span>}
              </td>
              <td className="amt-cell total" colSpan={11}>
                <div className="amt-wrap">
                  <MoneyDigits text={debitTotal ? String(debitTotal) : ''} />
                </div>
              </td>
              <td className="amt-cell total" colSpan={11}>
                <div className="amt-wrap">
                  <MoneyDigits text={creditTotal ? String(creditTotal) : ''} />
                </div>
              </td>
            </tr>
          </tfoot>
        </table>

        <div className="vp-maker">
          制单人：{maker}
          {currentVoucher && (
            <span className="times">
              录入时间：{String(currentVoucher.createdAt || currentVoucher.date || '-').replace('T', ' ').slice(0, 19)}
              　最后修改时间：{String(currentVoucher.updatedAt || currentVoucher.createdAt || currentVoucher.date || '-').replace('T', ' ').slice(0, 19)}
            </span>
          )}

        </div>
        <div className="vp-footer">
          <span className="note">注：请勿手工录入结转损益凭证，否则将影响利润表取数。请通过结账-结转损益-自动生成结转损益凭证</span>
          {!currentVoucher && (
            <span className="btns">
              <Button type="primary" onClick={() => save(true)}>保存并新增</Button>
              <Button onClick={() => save(false)}>保存</Button>
            </span>
          )}
        </div>
      </div>

      <Modal
        visible={tplSaveOpen}
        title="保存为凭证模板"
        onCancel={() => setTplSaveOpen(false)}
        onOk={saveAsTemplate}
        okText="保存"
      >
        <Input value={tplName} onChange={setTplName} placeholder="模板名称，如：发放工资" onPressEnter={saveAsTemplate} />
        <div style={{ marginTop: 8, color: '#86909c', fontSize: 12 }}>会把当前单据的科目与摘要存成模板，下次可一键带入。</div>
      </Modal>

      <Modal visible={optionsOpen} title="选项" onCancel={() => setOptionsOpen(false)} footer={null} style={{ width: 460 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0' }}>
          <span>新增分录自动带出上一行摘要</span>
          <Switch checked={autoSummary} onChange={setAutoSummary} />
        </div>
        <div style={{ color: '#86909c', fontSize: 12, marginTop: 8 }}>
          快捷键：Ctrl+S 保存 · F12 保存并新增 · Ctrl+L 模板 · = 自动平衡 · 空格 借贷互换 · 小键盘 / 复制首条摘要 · 小键盘 . 复制上条摘要 · Ctrl+F7 计算器
        </div>
      </Modal>

      <Modal visible={calcOpen} title="计算器（Ctrl+F7）" onCancel={() => setCalcOpen(false)} onOk={evalCalc} okText="填入当前金额">
        <Input value={calcExpr} onChange={setCalcExpr} placeholder="如 40500*0.12" onPressEnter={evalCalc} autoFocus />
      </Modal>

      <Modal
        visible={tplOpen}
        title="从模板生成凭证"
        onCancel={() => setTplOpen(false)}
        footer={null}
        style={{ width: 560 }}
        unmountOnExit
      >
        <div style={{ maxHeight: 420, overflow: 'auto' }}>
          {tpls.length === 0 && (
            <div className="ph">还没有凭证模板。可先把常用分录「保存为凭证模板」，下次一键带入。</div>
          )}
          {tpls.map((t: any) => (
            <div
              key={t.id}
              className="cf-row"
              onClick={() => {
                applyTemplate(t.id);
                setTplOpen(false);
              }}
            >
              <span>{t.name}</span>
              <span style={{ color: 'var(--color-text-3)', marginLeft: 8, fontSize: 12 }}>
                {(t.entries || []).length} 条分录
              </span>
            </div>
          ))}
        </div>
      </Modal>

      <Modal
        visible={!!summaryOpen}
        title="摘要库"
        onCancel={() => setSummaryOpen(null)}
        footer={null}
        style={{ width: 560 }}
        unmountOnExit
      >
        <div style={{ maxHeight: 420, overflow: 'auto' }}>
          {summaryBank.length === 0 && <div className="ph">还没有摘要，保存凭证后会自动积累</div>}
          {summaryBank.map((text) => (
            <div
              key={text}
              className="cf-row summary-row"
              onClick={() => {
                if (summaryOpen) updateRow(summaryOpen, { summary: text });
                setSummaryOpen(null);
              }}
            >
              <span>{text}</span>
              <a
                className="del"
                onClick={(e) => {
                  e.stopPropagation();
                  const next = summaryBank.filter((x) => x !== text);
                  setSummaryBank(next);
                  enterpriseApi.saveSummaries(next).catch(() => undefined);
                }}
              >
                删除
              </a>
            </div>
          ))}
        </div>
      </Modal>

      <Modal
        visible={!!cfOpen}
        title="指定现金流量项目"
        onCancel={() => setCfOpen(null)}
        footer={null}
        style={{ width: 620 }}
        unmountOnExit
      >
        <div style={{ maxHeight: 420, overflow: 'auto' }}>
          {cfItems.length === 0 && <div className="ph">没有可用的现金流量项目</div>}
          {Array.from(new Set(cfItems.map((i) => i.group))).map((group) => (
            <div key={group}>
              <div className="cf-group">{group}</div>
              {cfItems
                .filter((i) => i.group === group)
                .map((item) => (
                  <div
                    key={item.name}
                    className="cf-row"
                    onClick={() => {
                      if (cfOpen) updateRow(cfOpen, { cashflowItem: item.name });
                      setCfOpen(null);
                    }}
                  >
                    {item.name}
                  </div>
                ))}
            </div>
          ))}
        </div>
      </Modal>

      <Modal
        visible={attachOpen}
        title={`凭证附件${currentVoucher ? ` · ${currentVoucher.number}` : ''}`}
        onCancel={() => setAttachOpen(false)}
        footer={null}
        style={{ width: 560 }}
        unmountOnExit
      >
        {!currentId && <div className="ph">先保存凭证后才能上传附件</div>}
        {currentId && (
          <div style={{ marginBottom: 10 }}>
            <input
              type="file"
              multiple
              accept=".jpg,.jpeg,.png,.webp,.gif,.pdf,.ofd"
              onChange={(e) => {
                const files = Array.from(e.target.files || []);
                files.forEach((f) => uploadAttachment(f));
                e.target.value = '';
              }}
              disabled={attachBusy}
            />
            <span style={{ color: '#86909c', fontSize: 12, marginLeft: 8 }}>
              支持图片/PDF/OFD，单个 ≤20MB
            </span>
          </div>
        )}
        <div style={{ maxHeight: 260, overflow: 'auto' }}>
          {attachBusy && <div className="ph">加载中…</div>}
          {!attachBusy && attachItems.length === 0 && <div className="ph">这张凭证还没有附件</div>}
          {attachItems.map((a: any) => (
            <div key={a.id} style={{ padding: '6px 0', borderBottom: '1px solid #f2f3f5' }}>
              <a href={a.url} target="_blank" rel="noreferrer">
                {a.filename}
              </a>
              <span style={{ color: '#86909c', marginLeft: 8, fontSize: 12 }}>
                {a.created_at ? String(a.created_at).slice(0, 19).replace('T', ' ') : ''}
              </span>
              <a
                style={{ color: '#f53f3f', marginLeft: 10, fontSize: 12 }}
                onClick={async () => {
                  try {
                    await enterpriseApi.deleteAttachment(Number(a.id));
                    Message.success('附件已删除');
                    openAttachments();
                  } catch {
                    Message.error('删除失败');
                  }
                }}
              >
                删除
              </a>
            </div>
          ))}
        </div>

        <div style={{ marginTop: 12, borderTop: '1px solid #f2f3f5', paddingTop: 8 }}>
          <div style={{ fontSize: 12, color: '#4e5969', marginBottom: 6 }}>全部附件（点击「关联」挂到本凭证）</div>
          <div style={{ maxHeight: 220, overflow: 'auto' }}>
            {attachItems
              .filter(() => false)
              .map(() => null)}
            {(attachAll || []).map((a: any) => (
              <div
                key={`all-${a.id}`}
                style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0', borderBottom: '1px solid #f7f8fa' }}
              >
                <a href={a.url} target="_blank" rel="noreferrer" style={{ flex: 1, fontSize: 12 }}>
                  {a.filename}
                </a>
                <span style={{ color: '#86909c', fontSize: 12 }}>
                  {String(a.created_at || '').slice(0, 10)}
                </span>
                <a
                  style={{ color: '#165dff', fontSize: 12 }}
                  onClick={async () => {
                    try {
                      await enterpriseApi.linkAttachment(Number(a.id), Number(currentId));
                      Message.success('已关联到本凭证');
                      openAttachments();
                      loadAttachments();
                    } catch {
                      Message.error('关联失败');
                    }
                  }}
                >
                  关联
                </a>
              </div>
            ))}
          </div>
        </div>
      </Modal>

    </div>
  );
}

function ymd(d: Date) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const styles = `
.vp-page { background: var(--color-fill-2); min-height: calc(100vh - 104px); padding: 10px 16px 8px; display: flex; flex-direction: column; }
.vp-page > .vp-sheet { flex: 1 1 auto; }
.vp-toolbar { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
.vp-toolbar .left { display: flex; gap: 8px; }
.vp-toolbar .right { display: flex; gap: 8px; align-items: center; }
.attach-icon { font-size: 16px; cursor: pointer; }
.vp-sheet { background: #fff; border: 1px solid #cfcfcf; border-radius: 0; padding: 15px 45px; box-shadow: 0 1px 3px rgba(0,0,0,.2); display: flex; flex-direction: column; }
.vp-head { display: flex; align-items: center; justify-content: space-between; position: relative; margin-bottom: 10px; }
.head-left { display: flex; align-items: center; gap: 8px; font-size: 13px; color: #333; }
.num-box { display: inline-flex; align-items: center; gap: 2px; }
.num-arrows { display: inline-flex; flex-direction: column; line-height: 8px; cursor: pointer; }
.num-arrows i { font-size: 8px; color: #86909c; font-style: normal; }
.num-arrows i:hover { color: #165dff; }
.head-center { position: absolute; left: 50%; transform: translateX(-50%); display: flex; align-items: baseline; gap: 10px; }
.head-center h1 { font-size: 22px; font-weight: 700; letter-spacing: 6px; margin: 0; }
.head-center .period { font-size: 12px; color: #666; }
.head-right { font-size: 13px; color: #333; }
.attach-btn { cursor: pointer; color: #0089bd; margin-right: 12px; font-size: 12px; }
.attach-btn:hover { text-decoration: underline; }
.field { display: inline-flex; align-items: center; gap: 6px; }
.vp-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
.vp-table { border-collapse: collapse; margin: 0 0 10px; }
.vp-table th, .vp-table td { border: 1px solid #666; font-family: "Microsoft Yahei", 微软雅黑, Tahoma, Arial, Helvetica, STHeiti; }
.vp-table thead th { border-top-width: 2px; height: 48px; color: #555; font-size: 14px; font-weight: bold; }
.vp-table tfoot td { border-bottom-width: 2px; }
.vp-table th:first-child, .vp-table td:first-child { border-left-width: 2px; }
.vp-table th:last-child, .vp-table td:last-child { border-right-width: 2px; }
.vp-table { flex: 1 1 auto; }
.vp-table td { height: auto; min-height: 56px; padding: 6px 0; vertical-align: middle; }
.vp-table tbody tr { height: auto; }
.amt-digits.negative .amt-digit { color: #f53f3f; }
.amt-static { width: 100%; height: 100%; display: flex; align-items: center; justify-content: flex-end; padding-right: 4px; box-sizing: border-box; font-family: tahoma, 'Microsoft Yahei', 微软雅黑, sans-serif; font-weight: 700; font-size: 14px; letter-spacing: 11px; }
.col_operate { width: 26px; text-align: center; border: 1px solid #fff; border-right: 1px solid #ccc; }
.col_operate .operate a { display: block; width: 16px; height: 16px; line-height: 14px; margin: 0 auto; color: #666; font-size: 14px; cursor: pointer; }
.col_operate .operate a:hover { color: #0089bd; }
.col_operate .operate .del { margin-top: 4px; }
.col_option { width: 30px; border-left: 0; text-align: center; padding: 0; }
.col_option .option a { font-size: 12px; color: #999; cursor: pointer; }
.col_option .option a:hover { color: #555; }
.vp-table tbody td.summary-cell, .vp-table tbody td.account-cell { border-right: 0; }
.hidden-col { display: none; }
.vp-table thead th { background: #fff; color: #555; border-color: #666; }
.col_money { padding: 0; }
.col_money .tit { display: block; height: 25px; line-height: 25px; }
.money_unit { height: 22px; line-height: 22px; font-weight: normal; border-top: 1px solid #dadada; display: grid; grid-template-columns: repeat(11, minmax(0, 1fr)); width: 100%; }
.money_unit span { min-width: 0; height: 100%; text-align: center; font-weight: normal; font-size: 12px; color: #555; }

.text-cell { padding: 0; position: relative; }
.cell-input { width: 100%; height: 100%; border: 0; outline: none; padding: 0 8px; font-size: 13px; background: transparent; }
.cell-input:focus, .amt-cell.active { background: #f2f8ff; }
.cell-input.num { text-align: right; }
.amt-cell { position: relative; padding: 0; cursor: text; }
/* 用绝对定位铺满单元格：table 单元格里的百分比高度算不出确定值，会塌成 0，竖线就不见了 */
.amt-wrap { position: absolute; inset: 0; }
.amt-digits { display: grid; grid-template-columns: repeat(11, minmax(0, 1fr)); width: 100%; height: 100%; }
.amt-digit { min-width: 0; height: 100%; display: flex; align-items: center; justify-content: center; box-sizing: border-box; border-right: 1px solid #e9e9e9; font-family: tahoma, 'Microsoft Yahei', sans-serif; font-weight: 700; font-size: 14px; color: #1d2129; }
.amt-digit:nth-child(3), .amt-digit:nth-child(6) { border-right-color: #a7d9f5; }
.amt-digit:nth-child(9) { border-right-color: #edb9b9; }
.amt-digit:last-child { border-right: 0; }
.amt-input::selection { background: transparent; color: transparent; }
.amt-caret { position: absolute; top: 14%; height: 72%; width: 2px; background: #165dff; animation: amt-blink 1.05s steps(1) infinite; pointer-events: none; }
@keyframes amt-blink { 50% { opacity: 0; } }
.amt-input { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; outline: none; background: transparent; color: transparent; caret-color: transparent; padding: 0; font-size: 16px; }

.total-label { text-align: right; padding-right: 8px; font-weight: 600; }
.total .digits span { font-weight: 600; }
.bad { color: #f53f3f; font-weight: 400; margin-left: 8px; }
.vp-maker { margin-top: 6px; font-size: 12px; color: #666; }
.cn-amount { margin-left: 16px; }
.times { float: right; color: #86909c; }
.vp-footer { display: flex; justify-content: space-between; align-items: center; margin-top: 22px; }
.vp-footer .note { color: #f53f3f; font-size: 12px; }
.vp-footer .btns { display: flex; gap: 8px; }
.ph { color: #bbb; }
.summary-cell { position: relative; overflow: hidden; }
.summary-cell .cell-input { position: absolute; inset: 0; width: auto; padding-left: 26px; }
.summary-cell .summary-input { resize: none; border: 0; outline: none; background: transparent; line-height: 1.5; padding-top: 6px; padding-right: 8px; font-family: inherit; }
.row-resize { position: absolute; right: 1px; bottom: 1px; width: 10px; height: 10px; cursor: ns-resize; background: linear-gradient(135deg, transparent 0 45%, #b8c0cc 45% 55%, transparent 55% 100%); z-index: 2; }
.summary-pick { position: absolute; left: 6px; top: 50%; transform: translateY(-50%); font-size: 12px; color: #86909c; cursor: pointer; user-select: none; }
.summary-pick:hover { color: #165dff; }
.account-cell { cursor: pointer; padding: 0 8px; font-size: 13px; white-space: nowrap; }
.account-cell:hover { background: #f2f8ff; }
/* 内缩 1px 且背景透明：否则会盖住合并边框的右/左那条线 */
.subject-edit { position: absolute; inset: 1px; z-index: 30; background: transparent; }
/* box-sizing + 透明背景：默认 input 白底且 padding 会撑出单元格，盖住右边框 */
.subject-input { width: 100%; height: 100%; box-sizing: border-box; border: 0; outline: none; padding: 0 8px; font-size: 13px; background: transparent; }
.subject-drop { position: absolute; left: 2px; right: 2px; top: calc(100% + 4px); width: auto; min-width: 0; max-width: none; max-height: 260px; overflow: auto; background: #fff; border: 1px solid #c9cdd4; border-radius: 6px; box-shadow: 0 10px 28px rgba(0,0,0,.16); z-index: 200; padding: 4px 0; }
.subject-row { display: flex; gap: 8px; margin: 0 4px; padding: 5px 8px; font-size: 13px; border-radius: 4px; cursor: pointer; }
.subject-row.active { background: #e8f3ff; }
.subject-row .code { color: #1d2129; flex: 0 0 auto; }
.subject-row .name { color: #4e5969; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.subject-empty { padding: 8px; color: #86909c; font-size: 12px; }
.account-picked { color: #1d2129; display: flex; gap: 6px; align-items: center; min-width: 0; }
.account-text { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cf-link { flex: 0 0 auto; max-width: 55%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; color: #165dff; border: 1px dashed #94bfff; border-radius: 3px; padding: 0 4px; line-height: 16px; cursor: pointer; }
.cf-link.has { border-style: solid; background: #e8f3ff; }
.cf-row { padding: 6px 8px; cursor: pointer; border-radius: 3px; font-size: 13px; }
.cf-row:hover { background: #f2f3f5; }
.cf-group { font-size: 12px; color: #86909c; margin: 8px 0 4px; }
.summary-row { display: flex; justify-content: space-between; gap: 10px; }
.summary-row .del { color: #f53f3f; font-size: 12px; }
.summary-row:hover .del { visibility: visible; }
.summary-row .del { visibility: hidden; }
@media print {
  .vp-toolbar, .vp-footer .btns { display: none; }
  .vp-page { background: #fff; padding: 0; }
  .vp-sheet { box-shadow: none; }
}
`;
