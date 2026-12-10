#!/usr/bin/env bash
# 账账包一键部署脚本（在云服务器上以 root 执行）
#
# 用法：
#   tar -xzf voucherledger-deploy.tar.gz -C /opt/voucherledger --strip-components=1
#   cd /opt/voucherledger && bash deploy/install.sh
#
# 可选环境变量：
#   VL_PORT   监听端口（默认 8787，只监听本机，由 Nginx 反代）
#   VL_AUTH   用户名:密码；不设置则自动生成随机强口令
#   VL_HOST   监听地址（默认 127.0.0.1）

set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA_DIR="$APP_DIR/data"
SERVICE=/etc/systemd/system/voucherledger.service
PORT="${VL_PORT:-8787}"
HOST="${VL_HOST:-127.0.0.1}"

echo "== 账账包部署 =="
echo "  目录: $APP_DIR"
echo "  端口: $HOST:$PORT"

# 1. 检查 python3
if ! command -v python3 >/dev/null 2>&1; then
  echo "❌ 未找到 python3，请先安装：apt install -y python3 / yum install -y python3" >&2
  exit 1
fi
echo "  python3: $(python3 --version)"

# 2. 检查前端产物
if [ ! -f "$APP_DIR/dist/index.html" ]; then
  echo "❌ 缺少 dist/index.html —— 请在本地执行 npx vite build 后一起上传" >&2
  exit 1
fi
echo "  前端: $(du -sh "$APP_DIR/dist" | cut -f1)"

# 3. 数据目录
mkdir -p "$DATA_DIR/backups"
chmod 700 "$DATA_DIR"
echo "  数据目录: $DATA_DIR（权限 700）"

# 4. 访问口令
if [ -z "${VL_AUTH:-}" ]; then
  PASS="$(python3 -c 'import secrets,string; print("caiwu" + "".join(secrets.choice(string.ascii_letters+string.digits) for _ in range(12)))')"
  VL_AUTH="caiwu:$PASS"
  echo ""
  echo "  已生成访问口令（请立即保存）："
  echo "    用户名: caiwu"
  echo "    密码:   $PASS"
  echo ""
else
  echo "  使用传入的 VL_AUTH"
fi

# 5. 写 systemd 服务
cat > "$SERVICE" <<EOF
[Unit]
Description=VoucherLedger (账账包)
After=network.target

[Service]
Type=simple
WorkingDirectory=$APP_DIR
Environment=VL_HOST=$HOST
Environment=VL_PORT=$PORT
Environment=VL_AUTH=$VL_AUTH
ExecStart=/usr/bin/env python3 $APP_DIR/server/server.py
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
chmod 600 "$SERVICE"
systemctl daemon-reload
systemctl enable voucheredger 2>/dev/null || systemctl enable voucherledger
systemctl restart voucherledger
sleep 2

# 6. 健康检查
if curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then
  echo "✅ 服务已启动并通过健康检查"
else
  echo "❌ 服务启动失败，查看日志：journalctl -u voucherledger -n 50" >&2
  exit 1
fi

# 7. 认证自检
CODE="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/state")"
if [ "$CODE" != "401" ]; then
  echo "⚠️  未开启访问口令时 /api/state 应返回 401，实际 $CODE" >&2
else
  echo "✅ 访问口令生效（无凭证返回 401）"
fi

echo ""
echo "部署完成。"
echo "  本机访问: http://$HOST:$PORT"
echo "  对外访问: 请用 Nginx 反代到 127.0.0.1:$PORT 并配置 HTTPS"
echo "  备份目录: $DATA_DIR/backups"
echo "  查看日志: journalctl -u voucherledger -f"
