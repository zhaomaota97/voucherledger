#!/bin/bash
# 用法：PGPASSWORD='***' ./voucher_id_map.sh
# 不要把数据库密码写进仓库（曾经写死过，历史已清理）
: "${PGPASSWORD:?请先设置环境变量 PGPASSWORD}"
psql -h 127.0.0.1 -U voucherledger -d voucherledger -A -F'|' -c "
select id, number from vouchers
where number like '记-202610-%'
order by number
limit 5;
"
