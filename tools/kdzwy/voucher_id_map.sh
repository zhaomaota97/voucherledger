#!/bin/bash
PGPASSWORD='***REMOVED***' psql -h 127.0.0.1 -U voucherledger -d voucherledger -A -F'|' -c "
select id, number from vouchers
where number like '记-202610-%'
order by number
limit 5;
"
