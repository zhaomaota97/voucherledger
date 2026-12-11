import React, { useEffect, useMemo, useState } from 'react';
import { Empty, Input, Modal, Space, Tag, Tree } from '@arco-design/web-react';
import { IconSearch } from '@arco-design/web-react/icon';

export interface AccountOption {
  code: string;
  name: string;
  category?: string;
}

interface Props {
  visible: boolean;
  accounts: AccountOption[];
  value?: string;
  recent?: string[];
  onSelect: (account: AccountOption) => void;
  onCancel: () => void;
}

const LEVEL1 = (code: string) => code.length === 4;

/**
 * 科目选择弹窗：左侧科目树（一级 → 明细），右侧搜索结果；
 * 顶部支持编码/名称搜索，底部给常用科目。对应金蝶「点击会计科目弹窗」。
 */
export default function AccountPicker({ visible, accounts, value, recent, onSelect, onCancel }: Props) {
  const [keyword, setKeyword] = useState('');
  const [selected, setSelected] = useState<string | undefined>(value);

  useEffect(() => {
    if (visible) {
      setSelected(value);
      setKeyword('');
    }
  }, [visible, value]);

  const treeData = useMemo(() => {
    const parents = new Map<string, any>();
    accounts
      .slice()
      .sort((a, b) => a.code.localeCompare(b.code))
      .forEach((a) => {
        if (LEVEL1(a.code)) {
          parents.set(a.code, {
            key: a.code,
            title: `${a.code} ${a.name}`,
            children: [],
            isLeaf: false,
          });
        }
      });
    accounts
      .slice()
      .sort((a, b) => a.code.localeCompare(b.code))
      .forEach((a) => {
        if (LEVEL1(a.code)) return;
        const parent = parents.get(a.code.slice(0, 4));
        if (parent) {
          parent.children.push({ key: a.code, title: `${a.code} ${a.name}`, isLeaf: true });
        }
      });
    parents.forEach((p) => {
      if (!p.children.length) p.isLeaf = true;
    });
    return Array.from(parents.values());
  }, [accounts]);

  const results = useMemo(() => {
    const kw = keyword.trim();
    if (!kw) return [];
    return accounts.filter((a) => `${a.code} ${a.name}`.includes(kw)).slice(0, 200);
  }, [accounts, keyword]);

  const recents = useMemo(
    () =>
      (recent || [])
        .map((code) => accounts.find((a) => a.code === code))
        .filter(Boolean)
        .slice(0, 12) as AccountOption[],
    [recent, accounts]
  );

  const pick = (a: AccountOption) => {
    onSelect(a);
  };

  return (
    <Modal
      visible={visible}
      title="选择会计科目"
      onCancel={onCancel}
      footer={null}
      style={{ width: 720 }}
      unmountOnExit
    >
      <Input
        allowClear
        prefix={<IconSearch />}
        placeholder="输入科目编码或名称搜索，如 1001 / 管理费用"
        value={keyword}
        onChange={setKeyword}
        style={{ marginBottom: 10 }}
      />

      {keyword ? (
        <div className="account-picker-list">
          {results.length === 0 && <Empty description="没有匹配的科目" />}
          {results.map((a) => (
            <div
              key={a.code}
              className={`picker-row${selected === a.code ? ' active' : ''}`}
              onClick={() => pick(a)}
            >
              <span className="code">{a.code}</span>
              <span className="name">{a.name}</span>
              {LEVEL1(a.code) && <Tag color="arcoblue">一级科目</Tag>}
            </div>
          ))}
        </div>
      ) : (
        <>
          {recents.length > 0 && (
            <div style={{ marginBottom: 8 }}>
              <Space wrap size={6}>
                <span style={{ color: '#86909c', fontSize: 12 }}>常用：</span>
                {recents.map((a) => (
                  <Tag key={a.code} color="green" onClick={() => pick(a)} style={{ cursor: 'pointer' }}>
                    {a.code} {a.name}
                  </Tag>
                ))}
              </Space>
            </div>
          )}
          <div style={{ maxHeight: 460, overflow: 'auto' }}>
            <Tree
              treeData={treeData}
              selectedKeys={selected ? [selected] : []}
              onSelect={(keys) => {
                if (keys[0]) {
                  setSelected(String(keys[0]));
                  const acc = accounts.find((a) => a.code === String(keys[0]));
                  if (acc) pick(acc);
                }
              }}
              style={{ fontSize: 13 }}
            />
          </div>
        </>
      )}

      <style>{`
        .account-picker-list { max-height: 440px; overflow: auto; }
        .account-picker-list .picker-row {
          display: flex; gap: 10px; align-items: center;
          padding: 6px 10px; border-radius: 4px; cursor: pointer;
        }
        .account-picker-list .picker-row:hover { background: #f2f3f5; }
        .account-picker-list .picker-row.active { background: #e8f3ff; }
        .account-picker-list .code { width: 100px; color: #86909c; font-variant-numeric: tabular-nums; }
        .account-picker-list .name { flex: 1; }
      `}</style>
    </Modal>
  );
}
