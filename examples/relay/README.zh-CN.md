# Relay · 多租户 AI 用量看板

[直接体验](https://nexusfox88.github.io/FlashBoard/relay/) · [中文演示](https://nexusfox88.github.io/FlashBoard/zh/built-with-flashboard/) · [English](README.md)

Relay 是 FlashBoard 团队维护的参考应用。一次模型调用，两次用量投递，费用应该怎么算？在线演示使用合成数据。下载版可连接真实模型和 PostgreSQL。

## 一行命令试用

```sh
npm create @flash_board/relay@latest my-relay
```

需要 Node.js 22+ 和 npm。选择不存在的目录，打开 [本机看板](http://127.0.0.1:4296/)，模拟 Swift 请求再重放，费用应维持在 17.31 美元。默认使用合成数据。在命令后追加 `-- --no-start` 只安装，或在准备好 Docker 和 Ollama 后追加 `-- --local` 进入真实登录模式。

[独立仓库](https://github.com/NexusFox88/relay-ai-usage-dashboard) · [发行版](https://github.com/NexusFox88/relay-ai-usage-dashboard/releases) · [服务端用量适配](usage/README.md)

## 启动

准备 Node.js 24、Docker Compose v2，启动 Ollama。在解压目录运行下列命令。如果模型已经安装，可跳过第一行。

```sh
ollama pull qwen3:4b-instruct
npm ci
npm run local
```

打开 [本机应用](http://127.0.0.1:4296/)。启动器在本机 55438 端口启动 PostgreSQL 17，在 11434 端口访问 Ollama。首次生成的两个密码在本地文件 `.relay-local.json` 中，请勿上传。再次启动时沿用原目录。按 Ctrl+C 停止应用，执行 `docker stop relay-local-postgres-1` 停止数据库。数据卷会保留。

本地模型的费率默认为零。用 `RELAY_INPUT_RATE=2 RELAY_OUTPUT_RATE=8 npm run local` 指定示例单价，单位为美元 / 百万 token。每次调用保留当时的费率。估算未处理缓存折扣、工具费用和其他账单调整。

## 将应用和数据库一起放进容器

确保端口 55438 未占用。只在首次启动时生成密码，安全保存，重启时沿用。数据库密码使用十六进制字符。

```sh
export RELAY_DATABASE_PASSWORD="$(openssl rand -hex 18)"
export RELAY_OWNER_PASSWORD="$(openssl rand -hex 18)"
export RELAY_VIEWER_PASSWORD="$(openssl rand -hex 18)"
docker compose -f compose.yaml -f compose.app.yaml up -d --build --wait
```

打开 [本机应用](http://127.0.0.1:4296/)。容器从 host.docker.internal:11434 访问 Ollama，若主机仅允许回环访问，可改用上面的 Node 启动方式。停止容器使用 `docker compose -f compose.yaml -f compose.app.yaml down`，数据卷保留。流式调用只在收到最终用量时记账，断流需向供应商核对。

## 使用已有数据库

在独立的 PostgreSQL 数据库中允许应用创建 relay schema。按本机配置设置 DATABASE_URL。以下命令使用环境中已有的数据库认证信息。

```sh
export DATABASE_URL=postgresql://127.0.0.1:5432/relay
export RELAY_OWNER_PASSWORD="$(openssl rand -hex 16)"
export RELAY_VIEWER_PASSWORD="$(openssl rand -hex 16)"
export RELAY_BASE_URL=http://127.0.0.1:11434/v1
export RELAY_MODEL=qwen3:4b-instruct
npm ci
npm start
```

alex 使用 RELAY_OWNER_PASSWORD，sam 使用 RELAY_VIEWER_PASSWORD。也可以通过 npm start 配置兼容 OpenAI Chat Completions 的 HTTPS 服务和服务端 RELAY_API_KEY。供应商必须返回输入和输出 token 数。请求可能产生费用。Relay 不保存提示词或回答，模型服务商可能保留。

## 验证

1. 用两个独立浏览器会话分别登录 alex 和 sam。alex 管理两个工作区，sam 只能查看 Northstar。
2. alex 发起一次调用，再点 Replay event。日志显示两次投递，调用次数仍为一。展开 Inspect latest delivery 核对请求 ID、单价和计算公式。切换到 Juniper，确认该工作区为空。
3. 回到 Northstar 撤销 sam 的权限。服务器拒绝下一次读取。前台页面每四秒刷新一次，撤权后会清空看板。恢复权限后可重复验证。
4. 在 PostgreSQL 核对同一请求对应的投递次数。

```sql
SELECT workspace, id, count(*) AS deliveries, max(input + output) AS tokens
FROM relay.calls JOIN relay.deliveries USING (workspace, id)
GROUP BY workspace, id;
```

[服务端](server.mjs)使用 Vercel AI SDK，禁用自动重试。[账本](store.mjs)在调用前按工作区预留 UUID，重复提交返回 409。重放只增加投递记录。pending 和 unconfirmed 不计入汇总，重试前先查供应商记录。[React 组件](report.jsx)只接收经过授权的工作区数据。

```sh
npx playwright install chromium
npm test
npm run test:browser
npm run test:live
npm run test:live -- --model
```

后两条命令要求本机 DATABASE_URL 具有创建数据库的权限。测试创建随机临时数据库并在结束时删除。默认使用本地 HTTP 固定响应测试 SDK，最后一条会向本机模型发送一次请求。测试覆盖登录、越权、重复投递、撤权、注销和重启后的数据持久性。

只想看合成数据可用 `npm run demo`。完整应用仅绑定本机，采用内存会话，一小时后过期，读取整个工作区历史。部署到公网前应接入自己的身份系统、TLS、安全 Cookie、服务端分页和未确认调用对账。
