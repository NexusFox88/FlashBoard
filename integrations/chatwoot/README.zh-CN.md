# 在 Chatwoot 会话内查看客户订单

[English](README.md)

打开会话里的 **Order history**，就能筛选订单状态、查看订单笔数、美元总额、每日金额和订单号。该 Dashboard App 由 FlashBoard 独立维护。

## 先体验三个客户

本机需要 Node 22.20+、Docker Compose v2，以及能容纳 Chatwoot、带 pgvector 的 PostgreSQL、Redis 和 FlashBoard 镜像的空间。无需准备账号、密钥或源码。

```sh
npx --yes @flash_board/chatwoot@0.1.0 demo
```

1. 用终端打印的临时账号登录本机地址，在同一标签页打开第一条会话链接。点击 **Order history**，粘贴一次性配对码。需要新码时在终端按回车。
2. Alex 有两笔订单，共 160 美元。将 **Order status** 设成 `paid` 后为 120 美元。另一个账号相同联系人编号的 9,900 美元不计入。
3. 在同一标签页打开另两条链接。Mina 合计 315 美元，Sam 为 0 笔。用完点 **Disconnect**，回到终端按 Ctrl+C 删除演示服务和数据。下载的镜像会保留。

演示采用 Chatwoot 4.21.0、FlashBoard 0.8.1 和合成订单，只监听本机。不要公开终端输出。若进程被强制终止，用 `docker compose ls` 核对打印的项目名，只清理该演示项目。

## 接入自己的订单库

每个 Chatwoot 账号使用独立进程和私有目录。为应用和 FlashBoard 各分配独立 HTTPS 域名。FlashBoard 的 `EMBED_PARENT_ORIGINS` 必须同时包含客服系统和应用，如 `["https://support.example.org","https://orders.example.org"]`。Chatwoot 的嵌入策略需允许订单应用。反向代理将应用转发到 127.0.0.1:4297，保留 Origin 和 CSP，限制请求频率，禁用请求体日志。

Chatwoot 不提供你的业务订单。请在订单库按[英文指南的 SQL 契约](README.md#use-your-own-store)创建 public.chatwoot_orders 视图。account_id、contact_id 使用 Chatwoot 真实编号的文本形式，不靠邮箱推断。order_ref 在账号内唯一，每笔订单一行、一个联系人。ordered_on 使用 UTC 日期，order_status 为状态，total_usd 使用统一的美元金额。默认合计包含所有状态。表格和每日图受查询行数限制。请用独立只读角色，并确保 FlashBoard 服务可连接该数据库。

```sh
npm install --save-exact @flash_board/chatwoot@0.1.0
export CHATWOOT_REPORT_DIR="$HOME/.flashboard-chatwoot"
export CHATWOOT_ORIGIN=https://support.example.org CHATWOOT_ACCOUNT_ID=1
export APP_ORIGIN=https://orders.example.org FLASHBOARD_URL=https://bi.example.org
# 通过密钥管理器注入 ADMIN_TOKEN 和 DATABASE_URL
npx flashboard-chatwoot install
unset ADMIN_TOKEN DATABASE_URL
# 仅为本次注册注入 CHATWOOT_ADMIN_TOKEN
npx flashboard-chatwoot register
unset CHATWOOT_ADMIN_TOKEN
PORT=4297 npx flashboard-chatwoot serve
```

在空的私有目录（0700）执行一次 install，创建连接、数据集、看板和仅限该连接的嵌入签发凭证。config.json 只保存签发凭证和非敏感配置。若中断请先检查已创建的资源。register 可重复执行。标签未出现时刷新 Chatwoot 并检查 Dashboard Apps。

在同一服务器使用相同私有目录，由受信任的操作员注入当前坐席本人的 CHATWOOT_AGENT_TOKEN，运行 `npx flashboard-chatwoot pair`。只将五分钟有效的一次性配对码私下交给对应坐席。不要共享管理员令牌或给坐席目录权限。重启或一小时后需重新配对。不同坐席使用独立浏览器配置。

## 数据权限和维护

每次签发前，服务使用个人令牌复核账号成员资格和会话读取权限，再用返回的账号和联系人限制查询。能读取该会话的坐席可以查看该客户在该账号内的全部订单。如还需要逐订单授权，不应直接部署。

配对材料加密暂存，兑换后个人令牌只在服务内存中使用。浏览器仅持有标签页会话和最长 90 秒的查看凭证。每 75 秒会重验并刷新，筛选随之重置。Chatwoot 退出登录不会同步撤销查看凭证。共用设备需先点 Disconnect，再登出并关闭标签页。

在第 30 天前注入 ADMIN_TOKEN 并执行 `npx flashboard-chatwoot rotate`，重启 serve，确认旧签发凭证已撤销。卸载时注入 CHATWOOT_ADMIN_TOKEN 并执行 `npx flashboard-chatwoot unregister` 移除入口，停服、撤销凭证，再按看板、数据集、连接的顺序清理。卸载入口不会删除数据库对象。
