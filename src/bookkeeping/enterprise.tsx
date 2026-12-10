import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { initialInvoices, initialVouchers } from './mockData';
import type { Enterprise, TaxpayerType, Voucher } from './types';
import { generateVouchers } from './utils';
import { loadState, saveState, clearState, type DataSet } from './storage';
import { defaultOpeningRows, emptyOpeningRows, resolveOpening, openingFromEnding, type OpeningRow } from './opening';
import { defaultAccounts, type AccountRow } from './accounts';
import { computeTrialBalance } from './statements';
import { appendAudit, makeAuditEntry, type AuditEntry } from './audit';
import { isPeriodLocked, removeClosingVouchers, buildClosingPlan, buildClosingVouchers } from './closing';
import { listPeriods, mergePeriod, parsePeriod, slicePeriod, nextPeriod, type PeriodInfo } from './period';
import type { WorkspaceScope } from '../routes';
import { pullRemoteState, pushRemoteState } from './remote';
import type { StoredState } from './storage';

export type BookkeepingData = DataSet;
export type { Enterprise };

const seedEnterprises: Enterprise[] = [
  {
    id: 'enterprise-1',
    name: '杭州澄明设计有限公司',
    shortName: '澄明设计',
    taxNo: '91330106MA2B0X8L2Q',
    period: '2026年11月',
    standard: '小企业会计准则',
    taxpayerType: 'general',
  },
  {
    id: 'enterprise-2',
    name: '杭州木白文化创意有限公司',
    shortName: '木白文化',
    taxNo: '91330106MA2K1F7N8R',
    period: '2026年11月',
    standard: '小企业会计准则',
    taxpayerType: 'general',
  },
  {
    id: 'enterprise-3',
    name: '杭州未央家居有限公司',
    shortName: '未央家居',
    taxNo: '91330108MA2J4T6P1W',
    period: '2026年11月',
    standard: '小企业会计准则',
    taxpayerType: 'small',
  },
];

const makeBaseData = (): BookkeepingData => {
  const missing = initialInvoices.filter((invoice) => invoice.status !== 'generated');
  const created = generateVouchers(missing, initialVouchers);
  const voucherByInvoice = new Map<string, string>();
  created.forEach((voucher) => voucher.invoiceIds.forEach((id) => voucherByInvoice.set(id, voucher.id)));
  return {
    invoices: initialInvoices.map((invoice) => {
      const voucherId = voucherByInvoice.get(invoice.id);
      return voucherId ? { ...invoice, status: 'generated' as const, voucherId } : invoice;
    }),
    vouchers: [...created, ...initialVouchers],
  };
};

const takeData = (base: BookkeepingData, invoiceIds: string[]): BookkeepingData => {
  const invoices = base.invoices.filter((invoice) => invoiceIds.includes(invoice.id));
  const ids = new Set(invoices.map((invoice) => invoice.id));
  const vouchers = base.vouchers.filter(
    (voucher) => !voucher.invoiceIds.length || voucher.invoiceIds.every((id) => ids.has(id))
  );
  return { invoices, vouchers };
};

let seedCache: Record<string, BookkeepingData> | null = null;
/** 样例账套的数据只在首次用到时生成一次 */
const seedData = (): Record<string, BookkeepingData> => {
  if (!seedCache) {
    const base = makeBaseData();
    seedCache = {
      'enterprise-1': base,
      'enterprise-2': takeData(base, ['inv-001', 'inv-002', 'inv-003', 'inv-004', 'inv-006']),
      'enterprise-3': takeData(base, ['inv-001', 'inv-003', 'inv-005', 'inv-007', 'inv-008']),
    };
  }
  return seedCache;
};

const emptyData = (): BookkeepingData => ({ invoices: [], vouchers: [] });

const restored = loadState();

const initialList: Enterprise[] =
  restored?.enterprises && restored.enterprises.length ? restored.enterprises : seedEnterprises;

const initialEnterpriseId =
  restored && initialList.some((item) => item.id === restored.enterpriseId)
    ? restored.enterpriseId
    : initialList[0].id;

/** 机构级页面的路径前缀 */
const GLOBAL_PREFIXES = [
  '/bookkeeping/clients',
  '/bookkeeping/templates',
  '/bookkeeping/data',
  '/bookkeeping/enterprise',
  '/bookkeeping/migrate',
  '/bookkeeping/audit',
];

/** 从当前路径推断该在哪个空间：机构级页面 → global；账套页面 → enterprise */
const scopeFromPath = (): WorkspaceScope | null => {
  const path = window.location.pathname;
  if (GLOBAL_PREFIXES.some((prefix) => path.startsWith(prefix))) return 'global';
  if (path.startsWith('/bookkeeping/')) return 'enterprise';
  return null;
};

const initialScope = (): WorkspaceScope => scopeFromPath() ?? restored?.scope ?? 'enterprise';

const initialData = (): Record<string, BookkeepingData> => {
  const seeded = seedData();
  const result: Record<string, BookkeepingData> = {};
  initialList.forEach((item) => {
    result[item.id] = restored?.dataByEnterprise[item.id] ?? seeded[item.id] ?? emptyData();
  });
  return result;
};

export interface NewEnterpriseInput {
  name: string;
  shortName: string;
  taxNo: string;
  taxpayerType: TaxpayerType;
  standard: string;
  period: string;
  opening?: OpeningRow[];
}

/** 导入外部账套时的完整数据 */
export interface ImportEnterpriseInput {
  name: string;
  shortName: string;
  taxNo: string;
  taxpayerType: TaxpayerType;
  standard: string;
  period: string;
  vouchers: Voucher[];
  accounts: AccountRow[];
  /** 按期间存储的期初，键为 YYYY-MM */
  openings?: Record<string, OpeningRow[]>;
}

interface EnterpriseContextValue {
  enterprises: Enterprise[];
  enterprise: Enterprise;
  /** 当前账套 id */
  enterpriseId: string;
  setEnterpriseId: (id: string) => void;
  /** 当前会计期间 */
  period: PeriodInfo;
  /** 切换到指定期间（跨月） */
  setPeriodLabel: (label: string) => void;
  /** 有数据的期间列表（倒序，供回看历史） */
  availablePeriods: string[];
  /** 为指定期间写入期初余额（进入下一期时用） */
  setOpeningFor: (label: string, rows: OpeningRow[]) => void;
  /** 当前账套的科目表 */
  accounts: AccountRow[];
  /** 科目表是否为自定义（导入账套），报表据此改用科目类别驱动 */
  usesCustomAccounts: boolean;
  /** 保存科目表 */
  setAccounts: (rows: AccountRow[]) => void;
  /** 新建客户（建账） */
  addEnterprise: (input: NewEnterpriseInput) => Enterprise;
  /** 导入外部账套：一次性创建客户并写入凭证、科目表、期初 */
  importEnterprise: (input: ImportEnterpriseInput) => Enterprise;
  /** 账套级 / 机构级 */
  scope: WorkspaceScope;
  setScope: (scope: WorkspaceScope) => void;
  data: BookkeepingData;
  updateData: (updater: (current: BookkeepingData) => BookkeepingData) => void;
  /** 当前账套的期初余额（已与默认期初合并） */
  opening: OpeningRow[];
  /** 保存期初余额 */
  setOpening: (rows: OpeningRow[]) => void;
  /** 本期是否已结账锁定 */
  locked: boolean;
  /** 反结账：撤销结转凭证并解锁期间 */
  unlockPeriod: () => void;
  /** 批量结账：对所有未结账的客户生成结转凭证，返回结果 */
  batchClose: () => { closed: string[]; skipped: string[] };
  /** 批量翻月：把所有已结账客户推进到下期，期初自动结转 */
  batchNextPeriod: () => { advanced: string[]; skipped: string[] };
  /** 全部账套的原始数据，供备份与导出使用 */
  allData: Record<string, BookkeepingData>;
  /** 从备份恢复全部账套数据 */
  restoreData: (
    next: Record<string, BookkeepingData>,
    options?: { enterpriseId?: string; scope?: WorkspaceScope; enterprises?: Enterprise[] }
  ) => void;
  /** 清空本地存档并恢复到初始样例数据 */
  resetToSeed: () => void;
  /** 最近一次存档时间 */
  savedAt: string;
  /** 操作留痕（倒序，最多 500 条） */
  audit: AuditEntry[];
  /** 记录一条操作留痕 */
  log: (action: string, detail?: string, target?: { id?: string; name?: string }) => void;
  /** 存档位置：remote = 已镜像到本地 SQLite；local = 仅浏览器 */
  storageMode: 'local' | 'remote';
}

const EnterpriseContext = createContext<EnterpriseContextValue | null>(null);

export function EnterpriseProvider({ children }: { children: React.ReactNode }) {
  const [enterpriseList, setEnterpriseList] = useState<Enterprise[]>(initialList);
  const [enterpriseId, setEnterpriseIdState] = useState(initialEnterpriseId);
  const [scope, setScope] = useState<WorkspaceScope>(initialScope);
  const [dataByEnterprise, setDataByEnterprise] = useState(initialData);
  const [savedAt, setSavedAt] = useState(restored?.savedAt ?? '');
  const [storageMode, setStorageMode] = useState<'local' | 'remote'>('local');
  const [audit, setAudit] = useState<AuditEntry[]>(restored?.audit ?? []);
  const [ready, setReady] = useState(false);
  const pushTimer = useRef<number | undefined>(undefined);

  const enterprise = enterpriseList.find((item) => item.id === enterpriseId) || enterpriseList[0];
  const rawData = dataByEnterprise[enterprise.id] ?? emptyData();
  const period: PeriodInfo = useMemo(() => parsePeriod(enterprise.period), [enterprise.period]);
  // 页面只看到当前期间的发票与凭证，历史期间保留在原始数据里
  const data = useMemo(() => slicePeriod(rawData, period.key), [rawData, period.key]);

  const availablePeriods = useMemo(() => {
    const keys = listPeriods(rawData.vouchers, rawData.invoices);
    if (!keys.includes(period.key)) keys.unshift(period.key);
    return keys;
  }, [rawData.vouchers, rawData.invoices, period.key]);

  const log = (action: string, detail?: string, target?: { id?: string; name?: string }) => {
    setAudit((current) =>
      appendAudit(
        current,
        makeAuditEntry(action, detail, target ?? { id: enterpriseId, name: enterprise?.name })
      )
    );
  };

  // 启动时先向本地服务要一次存档；服务器上的更新则覆盖本地
  useEffect(() => {
    let cancelled = false;
    void pullRemoteState().then((remote) => {
      if (cancelled) return;
      if (remote?.dataByEnterprise) {
        setStorageMode('remote');
        const remoteSaved = remote.savedAt || '';
        const localSaved = restored?.savedAt || '';
        if (remoteSaved > localSaved) {
          const list = remote.enterprises && remote.enterprises.length ? remote.enterprises : seedEnterprises;
          const next: Record<string, BookkeepingData> = {};
          list.forEach((item) => {
            next[item.id] = remote.dataByEnterprise[item.id] ?? emptyData();
          });
          setEnterpriseList(list);
          setDataByEnterprise(next);
          if (list.some((item) => item.id === remote.enterpriseId)) {
            setEnterpriseIdState(remote.enterpriseId);
          }
          // 直接打开某个页面时，以路径所在的空间为准，不套用存档里的工作空间
          const pathScope = scopeFromPath();
          if (pathScope) setScope(pathScope);
          else if (remote.scope) setScope(remote.scope);
          setSavedAt(remoteSaved);
          if (Array.isArray(remote.audit)) setAudit(remote.audit);
        }
      }
      setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // 本地即时存档 + 防抖镜像到 SQLite
  useEffect(() => {
    if (!ready) return;
    const stamp = new Date().toISOString();
    saveState({ scope, enterpriseId, dataByEnterprise, enterprises: enterpriseList, audit });
    setSavedAt(stamp);
    const payload: StoredState = {
      version: 1,
      scope,
      enterpriseId,
      dataByEnterprise,
      enterprises: enterpriseList,
      audit,
      savedAt: stamp,
    };
    if (pushTimer.current) window.clearTimeout(pushTimer.current);
    pushTimer.current = window.setTimeout(() => {
      void pushRemoteState(payload).then((ok) => {
        if (ok) setStorageMode('remote');
      });
    }, 800);
  }, [ready, scope, enterpriseId, dataByEnterprise, enterpriseList, audit]);

  const value = useMemo<EnterpriseContextValue>(
    () => ({
      enterprises: enterpriseList,
      enterprise,
      enterpriseId,
      period,
      setPeriodLabel: (label: string) => {
        setEnterpriseList((current) =>
          current.map((item) => (item.id === enterpriseId ? { ...item, period: label } : item))
        );
      },
      setEnterpriseId: (id: string) => {
        setEnterpriseIdState(id);
        setScope('enterprise');
      },
      importEnterprise: (input: ImportEnterpriseInput) => {
        const id = `mig-${Date.now().toString(36)}`;
        const created: Enterprise = {
          id,
          name: input.name.trim(),
          shortName: input.shortName.trim() || input.name.trim().slice(0, 8),
          taxNo: input.taxNo.trim(),
          period: input.period,
          standard: input.standard,
          taxpayerType: input.taxpayerType,
        };
        setEnterpriseList((current) => [...current, created]);
        setDataByEnterprise((current) => ({
          ...current,
          [id]: {
            invoices: [],
            vouchers: input.vouchers,
            accounts: input.accounts,
            openings: input.openings ?? {},
          },
        }));
        setEnterpriseIdState(id);
        setScope('enterprise');
        log(
          '导入外部账套',
          `${created.name}：${input.vouchers.length} 张凭证、${input.accounts.length} 个科目`,
          { id, name: created.name }
        );
        return created;
      },
      addEnterprise: (input: NewEnterpriseInput) => {
        const id = `ent-${Date.now().toString(36)}`;
        const created: Enterprise = {
          id,
          name: input.name.trim(),
          shortName: input.shortName.trim() || input.name.trim().slice(0, 4),
          taxNo: input.taxNo.trim(),
          period: input.period,
          standard: input.standard,
          taxpayerType: input.taxpayerType,
        };
        setEnterpriseList((current) => [...current, created]);
        setDataByEnterprise((current) => ({
          ...current,
          [id]: { ...emptyData(), opening: input.opening ?? emptyOpeningRows() },
        }));
        setEnterpriseIdState(id);
        setScope('enterprise');
        log('新建客户', `${created.name}（${created.taxpayerType === 'small' ? '小规模' : '一般纳税人'}）`, {
          id,
          name: created.name,
        });
        return created;
      },
      scope,
      setScope,
      data,
      updateData: (updater) => {
        setDataByEnterprise((current) => {
          const raw = current[enterprise.id] ?? emptyData();
          const view = slicePeriod(raw, period.key);
          return { ...current, [enterprise.id]: mergePeriod(raw, updater(view), period.key) };
        });
      },
      opening: resolveOpening(rawData, period.key),
      setOpening: (rows: OpeningRow[]) => {
        setDataByEnterprise((current) => {
          const raw = current[enterprise.id] ?? emptyData();
          return {
            ...current,
            [enterprise.id]: {
              ...raw,
              openings: { ...(raw.openings ?? {}), [period.key]: rows },
            },
          };
        });
        log('保存期初余额', `${period.label} · ${rows.length} 个科目`);
      },
      setOpeningFor: (label: string, rows: OpeningRow[]) => {
        const key = parsePeriod(label).key;
        setDataByEnterprise((current) => {
          const raw = current[enterprise.id] ?? emptyData();
          return {
            ...current,
            [enterprise.id]: {
              ...raw,
              openings: { ...(raw.openings ?? {}), [key]: rows },
            },
          };
        });
      },
      availablePeriods,
      accounts: rawData.accounts ?? defaultAccounts(),
      /** 是否使用自定义科目表（如从外部财务软件导入的账套）——报表需按科目类别驱动 */
      usesCustomAccounts: Boolean(rawData.accounts && rawData.accounts.length),
      setAccounts: (rows: AccountRow[]) => {
        setDataByEnterprise((current) => {
          const raw = current[enterprise.id] ?? emptyData();
          return { ...current, [enterprise.id]: { ...raw, accounts: rows } };
        });
        log('保存科目表', `${rows.length} 个科目`);
      },
      locked: isPeriodLocked(data?.vouchers ?? []),
      unlockPeriod: () => {
        setDataByEnterprise((current) => {
          const target = current[enterprise.id] ?? emptyData();
          return {
            ...current,
            [enterprise.id]: { ...target, vouchers: removeClosingVouchers(target.vouchers) },
          };
        });
        log('反结账', '撤销结转凭证，期间解锁');
      },
      batchClose: () => {
        const closed: string[] = [];
        const skipped: string[] = [];
        const nextMap: Record<string, BookkeepingData> = { ...dataByEnterprise };

        enterpriseList.forEach((item) => {
          const raw = nextMap[item.id];
          if (!raw) {
            skipped.push(item.name);
            return;
          }
          const key = parsePeriod(item.period).key;
          const view = slicePeriod(raw, key);
          if (isPeriodLocked(view.vouchers)) {
            skipped.push(item.name);
            return;
          }
          const created = buildClosingVouchers(view.vouchers, buildClosingPlan(view.vouchers));
          if (!created.length) {
            skipped.push(item.name);
            return;
          }
          nextMap[item.id] = mergePeriod(
            raw,
            { ...view, vouchers: [...view.vouchers, ...created] },
            key
          );
          closed.push(item.name);
        });

        if (closed.length) setDataByEnterprise(nextMap);
        if (closed.length) log('批量结账', `已结账 ${closed.length} 户：${closed.join('、')}`);
        return { closed, skipped };
      },
      batchNextPeriod: () => {
        const advanced: string[] = [];
        const skipped: string[] = [];
        const nextMap: Record<string, BookkeepingData> = { ...dataByEnterprise };
        const nextList = enterpriseList.map((item) => ({ ...item }));

        nextList.forEach((item, index) => {
          const raw = nextMap[item.id];
          if (!raw) {
            skipped.push(item.name);
            return;
          }
          const key = parsePeriod(item.period).key;
          const view = slicePeriod(raw, key);
          if (!isPeriodLocked(view.vouchers)) {
            skipped.push(item.name);
            return;
          }
          const trial = computeTrialBalance(view.vouchers, resolveOpening(raw, key));
          const nextOpening = openingFromEnding(trial);
          const target = nextPeriod(item.period);
          nextMap[item.id] = {
            ...raw,
            openings: { ...(raw.openings ?? {}), [target.key]: nextOpening },
          };
          nextList[index] = { ...item, period: target.label };
          advanced.push(item.name);
        });

        if (advanced.length) {
          setDataByEnterprise(nextMap);
          setEnterpriseList(nextList);
          log('批量翻月', `已翻月 ${advanced.length} 户：${advanced.join('、')}`);
        }
        return { advanced, skipped };
      },
      allData: dataByEnterprise,
      restoreData: (next, options) => {
        setDataByEnterprise(next);
        if (options?.enterprises?.length) setEnterpriseList(options.enterprises);
        if (options?.enterpriseId && (options.enterprises ?? enterpriseList).some((item) => item.id === options.enterpriseId)) {
          setEnterpriseIdState(options.enterpriseId);
        }
        if (options?.scope) setScope(options.scope);
        if (options?.enterprises?.length) setEnterpriseList(options.enterprises);
        log('恢复备份', `来自备份文件的 ${Object.keys(next).length} 个账套`);
      },
      resetToSeed: () => {
        clearState();
        seedCache = null;
        const seeded = seedData();
        const list = [...seedEnterprises];
        const reset: Record<string, BookkeepingData> = {};
        list.forEach((item) => {
          reset[item.id] = seeded[item.id] ?? emptyData();
        });
        setEnterpriseList(list);
        setDataByEnterprise(reset);
        setEnterpriseIdState(list[0].id);
        setScope('enterprise');
        log('清空存档并恢复初始数据');
      },
      savedAt,
      storageMode,
      audit,
      log,
    }),
    [data, enterprise, enterpriseId, enterpriseList, scope, savedAt, dataByEnterprise, storageMode, period, rawData, availablePeriods, audit]
  );

  return <EnterpriseContext.Provider value={value}>{children}</EnterpriseContext.Provider>;
}

export function useEnterprise() {
  const context = useContext(EnterpriseContext);
  if (!context) throw new Error('useEnterprise must be used inside EnterpriseProvider');
  return context;
}
