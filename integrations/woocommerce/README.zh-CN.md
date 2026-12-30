# WooCommerce 分店销售与退款报表

[下载 WordPress 插件 ZIP](https://github.com/NexusFox88/FlashBoard/releases/download/woocommerce-v0.1.0/flashboard-woocommerce.zip) · [English](README.md)

店长登录自己的 WordPress 站点，打开 **WooCommerce → Store reports**，选择订单原币和最近 7、30 或 90 个自然日。可以按订单状态筛选，核对每日趋势、订单总额、退款和退款后余额。欧元订单不会计入美元合计。

插件由 FlashBoard 独立维护。适合在一个可信 WordPress 多站点网络里运营多家店、共用数据库和自托管 FlashBoard 的团队。每个站点只显示本店报表，不提供跨店总计。ZIP 安装 WordPress 端，网络运维人员还需要 WP-CLI 和创建数据库只读账号的权限。

## 用三笔订单核对金额

一笔 120.25 美元的已完成订单退款 20.10，剩余 100.15 美元。再加入一笔 30.10 美元的处理中订单，以及一笔全额退回的 25 美元订单。结果应为 **3 笔订单，订单总额 175.35，退款 45.10，退款后余额 130.25 美元**。一周后发生的退款也计回原订单日期。

| 口径     | 规则                                                                                  |
| -------- | ------------------------------------------------------------------------------------- |
| 订单     | 只计入当前状态为 processing、completed、refunded 的普通订单。排除已取消和待支付订单。 |
| 金额     | 使用折后订单总额，含运费和税费。退款取自 WooCommerce 退款记录，不换汇。               |
| 日期     | 按店铺时区和订单创建日统计，包含今天。趋势图只展示有订单的日期。                      |
| 数据更新 | 看板上方显示同步时间。退款、金额更正和状态变化会在下次成功同步后体现。                |

这张报表不能用于支付渠道结算对账。到账日期和手续费请查支付渠道账本。插件接受三个大写字母组成的币种代码和最多八位小数的非负金额。

## 网络管理员安装

每个参与站点需要启用 WooCommerce。准备好 PHP 8.1 以上版本、MySQL 8 和 FlashBoard 0.8.1。以 PHP 服务账号在 WordPress 根目录运行 WP-CLI。建议先在测试网络确认权限和负载。

1. **安装 ZIP。** 在网络管理后台打开插件，选择添加和上传插件。上传上面的 ZIP，只在需要报表的站点启用。也可以用以下命令安装一次、分别启用。

   ```sh
   wp plugin install /path/to/flashboard-woocommerce.zip
   wp plugin activate flashboard-woocommerce --url=https://shops.example.com/north/
   wp plugin activate flashboard-woocommerce --url=https://shops.example.com/south/
   ```

2. **指定私有配置路径。** 在网站根目录之外创建由 PHP 服务账号持有、权限为 0700 的目录。在 `wp-config.php` 加载 WordPress 之前加入下面这行。不要预建文件，初始化命令会以 0600 权限创建它。

   ```php
   define( 'FLASHBOARD_WC_CONFIG', '/srv/private/flash/store.json' );
   ```

3. **同步各店订单。** 命令通过 WooCommerce API 每批读取 100 笔订单。首次执行会创建使用网络基础前缀的报表表，并输出真实表名。WordPress 数据库用户需要建表和创建临时表的权限。

   ```sh
   wp flashboard sync --url=https://shops.example.com/north/
   wp flashboard sync --url=https://shops.example.com/south/
   ```

4. **限制数据库读取权限。** 为 FlashBoard 单独创建只允许从服务主机连接的数据库账号，只授予报表表的 SELECT 权限。将以下示例中的数据库、表前缀和账号替换为实际值。

   ```sql
   GRANT SELECT ON `wordpress`.`wp_flashboard_sales` TO 'reports'@'BI_HOST';
   ```

   报表表只保留站点 ID、币种、订单日期、状态和金额。这个数据库账号可以读取网络中所有参与站点的这些字段。请确保 WordPress 网络与 FlashBoard 由彼此信任的团队运营。互不信任的运营方应部署独立实例。

5. **为整个网络连接一次 FlashBoard。** 为 [FlashBoard 服务](https://github.com/NexusFox88/FlashBoard/blob/main/docs/DEPLOYMENT.md) 配置独立的 HTTPS 地址。将 `PUBLIC_APP_URL` 设为该地址。用 JSON 数组在 `EMBED_PARENT_ORIGINS` 中列出精确的 WordPress 后台来源，例如 `["https://shops.example.com"]`。若 WordPress 限制 iframe 来源，也需要允许 FlashBoard 的来源。

   将 `FLASHBOARD_URL` 设为同一个地址，末尾不带斜杠。通过密钥管理工具只向初始化进程注入 `FLASHBOARD_ADMIN_TOKEN` 和 `FLASHBOARD_READER_URL`。后者格式为 `mysql://reports:ENCODED_PASSWORD@db.example.com/wordpress?tls=verify`，库名必须与 WordPress 相同。WordPress 会在同一进程中加载其他已启用的插件，请仅在可信环境中执行。

   ```sh
   wp flashboard setup --url=https://shops.example.com/north/
   unset FLASHBOARD_ADMIN_TOKEN FLASHBOARD_READER_URL
   ```

   该命令注册数据源、数据集和看板。配置文件只保存限定连接的会话签发凭证和必要标识，不保存管理令牌。若初始化中途失败，在重试前清理 FlashBoard 中已创建的残留资源。

6. **验收并设置同步频率。** 用属于该站点且具备 `view_woocommerce_reports` 权限的店长账号打开 Store reports，选一天核对金额，切换币种，再验证普通顾客无权查看。用已有的系统调度器定期为每个店铺执行同步命令。每次同步重建最近 90 天的快照，只替换本店数据。大店应先测量数据库负载，同步间隔要长于一次实际运行时间。

## 日常维护与卸载

- 查看会话有效期为 90 秒。点击 **Refresh report** 可重新检查权限。切换签名筛选范围会替换同一用户在该店铺的旧视图。看板允许筛选，禁用明细和 CSV 导出。
- 角色变更、移除站点成员或登出时，插件会向 FlashBoard 请求撤销对应店铺的会话。若服务不可达，已有授权最长仍可使用 90 秒。已经显示的内容无法追回。请勿缓存已登录的后台和 AJAX 响应。
- 在 90 天内提供 `FLASHBOARD_URL` 和管理令牌，运行 `wp flashboard rotate --url=https://shops.example.com/north/`。该命令替换网络签发凭证并请求撤销旧凭证。若撤销失败，请检查服务凭证列表并撤销旧 ID。
- 移除单店时停止该店的调度、停用插件、等待旧会话到期，再按 `site_id` 清理对应记录。整个网络卸载时，撤销签发凭证，依次移除看板、数据集与连接，撤销数据库账号，删除私有配置文件，最后删除报表表。停用插件不会自动删除数据。
