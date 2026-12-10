# 部署到云服务器

## 先说结论

**可以，而且很轻。** 一台最低配的云服务器（1 核 1G、20G 系统盘）绰绰有余。

但有一件事必须先做：**当前登录页是演示用的假登录，不能直接暴露到公网。**
必须按下面第 3 节打开访问口令，否则任何人拿到网址就能看到全部客户账目。

---

## 1. 数据到底多大

以现有真实账套（1 户、948 张凭证、404 个科目、12 个月期初）实测：

| 内容 | 体积 |
|---|---|
| 整个账套状态（JSON） | **709 KB** |
| 其中：凭证 | 655 KB（单张约 708 字节）|
| 其中：科目表 | 48 KB（单科目约 122 字节）|
| 其中：期初余额 | 6 KB（单月约 0.5 KB）|
| SQLite 数据库文件 | 1.6 MB |
| 自动备份（30 份） | 22.8 MB，单份 777 KB |

### 按规模推算

| 场景 | 预估体积 |
|---|---|
| 1 户 1 年（约 1000 张凭证） | ≈ 0.8 MB |
| 1 户 3 年 | ≈ 2.3 MB |
| 20 户 × 3 年 | ≈ 46 MB |
| 50 户 × 3 年 | ≈ 115 MB |

备份按 30 份滚动，取最近状态的大小：50 户 × 3 年时约 **3.5 GB** 上限（可调 `VL_BACKUP_KEEP`）。

**结论：磁盘压力很小，20G 系统盘能撑很久。** 真正占空间的是凭证附件（图片/PDF），当前单张上限 3 MB、账套总量提醒阈值 4 MB，需要按实际使用评估。

## 2. 需要什么环境

- Python 3.8+（只用标准库，**不需要 pip install 任何东西**）
- 能够访问的端口（默认 8787）
- 已构建的前端 `dist/`（在本地跑 `npx vite build` 后一起上传）

## 3. 启动（必须设置访问口令）

```bash
# 上传项目目录（含 dist/、server/）
cd /opt/voucherledger

# 关键：设置访问口令，用户名:密码
export VL_AUTH='caiwu:换成你的强密码'

# 监听所有网卡，端口 8787
export VL_HOST=0.0.0.0
export VL_PORT=8787

python3 server/server.py
```

环境变量说明：

| 变量 | 默认 | 说明 |
|---|---|---|
| `VL_HOST` | `127.0.0.1` | 部署到云服务器要设 `0.0.0.0` |
| `VL_PORT` | `8787` | 监听端口 |
| `VL_AUTH` | 空（不校验） | `用户名:密码`，设置后所有请求需 HTTP 基本认证；`/api/health` 除外 |
| `VL_BACKUP_INTERVAL` | `300` | 自动备份最小间隔（秒）|
| `VL_BACKUP_KEEP` | `30` | 保留备份份数 |

启动后浏览器访问 `http://服务器IP:8787`，会先弹出用户名密码框，输入 `VL_AUTH` 里设置的值。

## 4. 强烈建议再加一层 HTTPS

基本认证的密码是**明文 Base64**，只能防止「随手访问」，不能防网络窃听。公网部署请用 Nginx 套一层 TLS：

```nginx
server {
    listen 443 ssl;
    server_name caiwu.example.com;

    ssl_certificate     /etc/letsencrypt/live/caiwu.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/caiwu.example.com/privkey.pem;

    client_max_body_size 40m;

    location / {
        proxy_pass http://127.0.0.1:8787;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }
}
```

这样还可以把 `VL_HOST` 改回 `127.0.0.1`，只允许 Nginx 访问。

## 5. 安全清单（部署前逐条确认）

- [ ] 设置了 `VL_AUTH`，且不是弱口令
- [ ] 配了 HTTPS（Nginx / Caddy / 云厂商证书）
- [ ] 云安全组只放行 443（和你的 SSH 端口），**不要**把 8787 直接暴露
- [ ] `data/` 目录**不要**提交到代码仓库、不要放进静态目录
- [ ] 定一个异地备份：把 `data/backups/` 定时同步到对象存储或另一台机器
- [ ] 想好谁可以访问：目前是单账套、无多用户隔离，拿到口令的人可以看到全部客户

## 6. 开机自启（systemd）

```ini
# /etc/systemd/system/voucherledger.service
[Unit]
Description=VoucherLedger
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/voucherledger
Environment=VL_HOST=127.0.0.1
Environment=VL_PORT=8787
Environment=VL_AUTH=caiwu:你的密码
ExecStart=/usr/bin/python3 server/server.py
Restart=always

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now voucherledger
```

## 7. 备份与恢复

- **自动**：保存数据时按间隔自动快照，保留最近 `VL_BACKUP_KEEP` 份；每次启动也会强制备份一次
- **手动**：数据管理页「立即备份」按钮，或 `curl -u 用户:密码 -X POST http://127.0.0.1:8787/api/backups`
- **恢复**：数据管理页的备份列表点「恢复」，会先给当前数据再打一份快照
- **异地**：建议 cron 定时把 `data/backups/` 同步出去，例如
  ```bash
  0 3 * * * rsync -a /opt/voucherledger/data/backups/ /backup/ledger/
  ```

## 8. 已知限制

| 限制 | 说明 |
|---|---|
| 单账套，无用户隔离 | 所有人看到的是同一份数据；没有多租户、没有按客户分配权限 |
| 登录页是演示登录 | 真正生效的是 `VL_AUTH` 的 HTTP 基本认证 |
| 文件存储 | 凭证附件与票据影像以 data URL 存在数据库里，量大时数据库会明显变大 |
| 并发写 | 多个浏览器同时编辑会以后保存的为准（没有冲突检测） |
