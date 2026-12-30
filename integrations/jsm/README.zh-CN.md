# Jira Service Management Cloud 客户服务报表

[下载 Forge 项目](https://github.com/NexusFox88/FlashBoard/releases/download/jsm-v0.1.0/flashboard-jsm.zip) · [English](README.md)

在客户门户的个人菜单打开 **My service report**，选择过去 7、30 或 90 天。先看服务目标达标率，再把明细切到 **Missed**。点击工单号可以核对原单，也可以下载当前筛选结果。

单张工单的时间目标可以用 Jira [原生支持时间线](https://support.atlassian.com/jira-service-management-cloud/docs/support-timelines-in-the-portal/) 查看。这里解决跨工单对账。FlashBoard 独立维护此集成。下载包包含源码、依赖锁和安装脚本，需在自己的站点注册并部署 Forge 应用。上线前请先在开发租户验收。

## 如何核算

- 只取 Jira 在当前服务台返回给该登录用户的最近活跃的最多 100 张工单，再按创建日期筛选，含 UTC 当天。命中上限会出现提示。此时请勿用于完整合同对账或组织级汇总。
- 每张工单最多计一次。重开后有活动计时，优先标为运行中、暂停或已超时。其余只看最后完成的一次计时。1 张达标、1 张未达标、8 张暂停，达标率为 **50%**。没有完成记录时显示横线。
- **No cycle** 表示该指标没有计时记录，**Not synced** 表示缺少新鲜的匹配数据。两者都不进入分母。结果筛选只影响明细表和 CSV，时间选择同时更新图表和总数。
- 打开、刷新、切回页面、前台每分钟以及导出前，都会重新向 Jira 核对可见范围。CSV 只含工单号、UTC 日期和结果。已下载的文件无法远程撤回。

## 准备一个服务台

先在开发站点操作。需要站点管理员、仅有门户权限的测试客户、具备浏览项目和读取 SLA 权限的坐席，以及至少一张近期含目标 SLA 的工单。只能选一个获准让相关工单全部可见用户查看名称和结果的 SLA。它独立于 Jira 时间线的显示开关，禁止选择内部指标。

1. 用[服务台接口](https://developer.atlassian.com/cloud/jira/service-desk/rest/api-group-servicedesk/)查服务台 ID，通过[工单 SLA 接口](https://developer.atlassian.com/cloud/jira/service-desk/rest/api-group-request/)查 SLA 数字 ID。不要把自定义字段 ID 当作 SLA ID。
2. 用 Forge 可访问的 HTTPS 域名部署 [FlashBoard 0.8.1](https://github.com/NexusFox88/FlashBoard#start-building)。将该精确来源加入 `EMBED_PARENT_ORIGINS`，反向代理转发 Authorization 和 Origin。把独立的私有快照目录以相同绝对路径只读挂载给 FlashBoard，同步进程与读取进程使用相同 UID。每次更新都会原子替换文件，需挂载整个目录。目录放在项目外。
3. 使用 Node 24.22.1 以上的 24.x、npm 和 [Forge CLI 16](https://developer.atlassian.com/platform/forge/getting-started/)。解压到新目录。从密钥管理器向操作终端注入 `JIRA_EMAIL`、`JIRA_API_TOKEN`、`ADMIN_TOKEN`。使用兼容站点域名[基础认证](https://developer.atlassian.com/cloud/jira/platform/basic-auth-for-rest-apis/)的专用坐席令牌。只支持 api.atlassian.com 的令牌不适用。

```sh
cd flashboard-jsm
npm ci --ignore-scripts
export JIRA_SITE=https://your-site.atlassian.net
export JSM_DESK_ID=5 JSM_PUBLIC_SLA_ID=13
export FLASHBOARD_ORIGIN=https://reports.example.com
export SNAPSHOT_PATH=/srv/jsm-snapshots/portal.sqlite
export ISSUER_FILE="$HOME/.jsm-issuer.secret"
npm run setup
unset ADMIN_TOKEN JIRA_EMAIL JIRA_API_TOKEN
npm run build
```

替换示例值。初始化读取云站点及项目 ID，查询近 91 天的请求，逐单读取计时记录，创建 SQLite 快照、连接、数据集、看板和仅能对该连接签发嵌入会话的 90 天凭据。保留输出的凭据 ID 供轮换。若中途失败，先在 FlashBoard 核对并清理未使用的资源再重试。

## 部署到开发站点

```sh
npm install -g @forge/cli@16.2.0
forge login
forge register
forge variables set --encrypt --read-secret-value -e development FLASHBOARD_ISSUER < "$ISSUER_FILE"
forge lint
forge deploy -e development
forge install -e development --site your-site.atlassian.net --product jira
```

只注册一次并保存分配的应用 ID，涉及协议请自行核对。将签发凭据安全保存到项目外，完成配置后移除本地副本。只有 Forge 服务端访问指定的 FlashBoard 域名。每次用[当前用户身份](https://developer.atlassian.com/platform/forge/access-to-forge-apps-for-unlicensed-users/)取可见工单，按站点、服务台、指标、工单 ID 和快照时间限定 60 秒查询会话。浏览器拿不到坐席、管理员或查询令牌。

## 验收与日常运行

- 准备两张已完成计时和一张暂停的测试单，用两个权限不重叠的已有客户分别登录。核对达标率和工单链接，移除一张单的访问权后重新导出，确认已无此单。扩大范围前一定要用纯门户客户实际验收。
- 在项目目录每 15 分钟串行运行一次 `npm run sync`，只提供 Jira 变量及快照路径。每张工单至少读取一页 SLA，适合能在间隔内完成同步的小型服务台。分页失败保留旧文件，超过一小时的数据不再计入。监控异常退出和 Jira 限流。
- 搜索失败时核对请求类型字段，名称不同可设置 `JSM_REQUEST_TYPE_FIELD_ID` 为数字字段 ID。403 时检查坐席及项目权限。门户没有数据时检查服务台、客户可见工单、快照权限、签发凭据有效期和最近同步。
- 在第 90 天前为同一连接签发仅含 `embeds:write` 的新凭据，重复变量加密和部署，确认可用后撤销旧凭据。需要立即停止公开时，撤销凭据并卸载应用。停掉同步后删除快照和专用看板、数据集与连接。集成不修改 Jira 工单。
