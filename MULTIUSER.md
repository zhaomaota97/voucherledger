# 多用户改造方案

## 为什么必须改

现在云端跑的是**单文档存储**：一个 `app_state` 表里存一整份 JSON（当前 729 KB），
每次保存把全部客户、全部凭证重写一遍。这带来三个硬限制：

| 限制 | 实测/推算 | 后果 |
|---|---|---|
| 单次写入上限 32 MB | 50 MB 直接被拒 | 约 46 个客户·年就写不进去了 |
| 每次保存全量重写 | 0.7 MB → 27 ms，20 MB → 298 ms | 客户越多越慢 |
| 无版本校验 | 后保存覆盖先保存 | **两人同时改会静默丢数据** |

10 个人用，前两条还能忍，**第三条不能忍**——记账软件丢数据是致命的。

## 改造后的结构

```
用户层   users / sessions / user_clients（谁能看哪个客户）
数据层   按客户分片：enterprises / vouchers / voucher_entries / invoices /
         accounts / openings / attachments / pendings / shares
留痕层   audit（带 user_id，谁改的）
```

关键变化：

1. **按客户分片**：改一张凭证只写一行，不再重写整份；32 MB 上限消失
2. **乐观锁**：`enterprises.version`，保存时比对，落后则返回冲突
3. **真正的登录**：密码哈希 + 会话 cookie，替代现在的 HTTP 基本认证
4. **权限**：管理员 / 普通会计，按客户分配

## 会计逻辑不动

所有报表、结转、勾稽都是纯函数（`src/bookkeeping/*.ts`），
迁移只需保证**数据形状不变**，这部分已经验证：

```
科目余额表   ✓ 完全一致
资产负债表   ✓ 完全一致
利润表       ✓ 完全一致
现金流量表   ✓ 完全一致
勾稽自检     ✓ 完全一致
```

真实账套（948 张凭证）迁移核对：凭证数、借贷合计、科目数、期初净额全部相符。

## 迁移工具（已就绪）

```bash
# 看数据量，建表但不导入
python3 server/migrate.py data/voucherledger.db --dry-run

# 正式迁移：先备份旧 JSON → 建表 → 导入 → 逐项核对
python3 server/migrate.py data/voucherledger.db

# 导出原始与重建 JSON，用于报表等价性验证
python3 server/verify_migration.py data/voucherledger.db /tmp/out
```

安全措施：

- 迁移前自动备份旧 JSON 到 `data/backups/legacy-*.json`
- 原 `app_state` 表**保持不动**，随时可按旧逻辑回退
- 核对不通过时返回码 2，不会静默成功

## 实施顺序

| 阶段 | 内容 | 状态 |
|---|---|---|
| 1 | 关系表 schema + 迁移 + 等价性验证 | ✅ 完成 |
| 2 | 用户 / 会话 / 密码（后端） | 待做 |
| 3 | 按客户分片 CRUD API + 版本锁 | 待做 |
| 4 | 前端接入：登录态、按需加载、冲突提示 | 待做 |
| 5 | 权限：管理员、按客户分配 | 待做 |
| 6 | 云端部署：Nginx + HTTPS + 备份 | 待做 |

## 兼容策略

改造期间**旧接口保持可用**：`GET/PUT /api/state` 继续读写 `app_state`，
新接口并行开发。等前端全部切到新接口，再关掉旧接口。

这样任何一步出问题都能退回，不会出现「改到一半不能用」。
