#!/usr/bin/env bash
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "$PWD" == "$RUNNER_TEMP/suite" ]]
umask 077
suite=$PWD
root=$suite/wordpress
url=http://localhost:8987
bi=http://127.0.0.1:4170
config=$suite/issuer.json
fetch() {
  curl -fsSL --retry 3 --max-time 180 "$1" -o "$2"
  echo "$3  $2" | sha256sum -c -
}
fetch https://wordpress.org/wordpress-7.2.tar.gz wp.tgz acacf7a3a824549863e0815ad0f6b2733af8e57483957d44144bf1ba0fa8fc40
fetch https://downloads.wordpress.org/plugin/woocommerce.11.4.2.zip wc.zip 33b13884501c8365cbb413b7071604e2f0fa7e0bf9de7054b567f4e440498a79
fetch https://github.com/wp-cli/wp-cli/releases/download/v3.0.1/wp-cli-3.0.1.phar wp.phar 9fa301a5a49818abc77f5a0c70656978487cefc53150c1abc3ac2562d733a161
tar xzf wp.tgz
mkdir -p "$root/wp-content/mu-plugins"
cat > "$root/wp-content/mu-plugins/fixture.php" <<'PHP'
<?php
add_filter( 'pre_wp_mail', '__return_false', PHP_INT_MAX );
add_filter( 'woocommerce_prevent_automatic_wizard_redirect', '__return_true' );
add_filter( 'woocommerce_allow_tracking', '__return_false' );
PHP
cat > wp <<'BASH'
#!/usr/bin/env bash
exec php -d sendmail_path=/bin/false -d memory_limit=512M wp.phar --path="$PWD/wordpress" "$@"
BASH
chmod +x wp
./wp config create --dbname=store_test --dbuser=store_app --dbpass=fixture-app --dbhost=127.0.0.1:3360 --skip-check --extra-php <<PHP
define('FLASHBOARD_WC_CONFIG', '$config');
define('FB_WC_FIXTURE', true);
define('DISABLE_WP_CRON', true);
define('WP_ENVIRONMENT_TYPE', 'local');
PHP
./wp core multisite-install --url="$url" --title=North --admin_user=networkadmin --admin_password="$(openssl rand -hex 20)" --admin_email=fixture@example.invalid --skip-email
./wp site create --slug=south --title=South
./wp plugin install "$suite/wc.zip"
if [[ "${CHECK_PUBLIC_ZIP:-false}" == true ]]; then
  curl -fsSL --retry 3 --max-time 60 https://github.com/NexusFox88/FlashBoard/releases/download/woocommerce-v0.1.0/flashboard-woocommerce.zip -o public.zip
  cmp "$RUNNER_TEMP/flashboard-woocommerce.zip" public.zip
  ./wp plugin install "$suite/public.zip"
else
  ./wp plugin install "$RUNNER_TEMP/flashboard-woocommerce.zip"
fi
export SHOP_PASSWORD=$(openssl rand -hex 20)
echo "::add-mask::$SHOP_PASSWORD"
for site in north south; do
  base="$url"
  if [[ $site == south ]]; then base="$url/south"; fi
  ./wp plugin activate woocommerce flashboard-woocommerce --url="$base"
  # Also exercise installing into an existing, initialized WooCommerce site.
  ./wp plugin deactivate flashboard-woocommerce --url="$base"
  ./wp plugin activate flashboard-woocommerce --url="$base"

  ./wp plugin is-active flashboard-woocommerce --url="$base"
  ./wp eval 'if (!function_exists("FlashBoard\\Commerce\\snapshot")) { WP_CLI::error("Missing report commands"); }' --url="$base"
  ./wp user create "$site" "$site@example.invalid" --user_pass="$SHOP_PASSWORD" --role=shop_manager --url="$base"
  ./wp eval-file "$suite/seed.php" --url="$base"
  ./wp flashboard sync --url="$base"
done
./wp flashboard sync
./wp user create visitor visitor@example.invalid --role=customer --user_pass="$SHOP_PASSWORD"
reader=$(openssl rand -hex 18)
echo "::add-mask::$reader"
MYSQL_PWD=fixture-root mysql -h127.0.0.1 -P3360 -uroot <<SQL
CREATE USER 'sales_read'@'%' IDENTIFIED BY '$reader';
GRANT SELECT ON store_test.wp_flashboard_sales TO 'sales_read'@'%';
SQL
# Authenticate once over the local TLS socket to populate MySQL's SHA2 cache.
MYSQL_PWD="$reader" mysql -h127.0.0.1 -P3360 -usales_read store_test -e 'SELECT COUNT(*) FROM wp_flashboard_sales'
if MYSQL_PWD="$reader" mysql -h127.0.0.1 -P3360 -usales_read store_test -e 'SELECT 1 FROM wp_users LIMIT 1' 2>/dev/null; then exit 1; fi
admin=$(openssl rand -hex 32)
echo "::add-mask::$admin"
docker run --rm -d --name sales --network host \
  -e ADMIN_TOKEN="$admin" -e TOKEN_SECRET="$(openssl rand -hex 32)" -e CONNECTION_KEY="$(openssl rand -base64 32)" \
  -e PUBLIC_APP_URL="$bi" -e EMBED_PARENT_ORIGINS='["http://localhost:8987"]' \
  ghcr.io/nexusfox88/flashboard@sha256:0a4ec43117342c22da6e8b7813b5934fc13e7cec07058247c0878f226734b29d
trap 'docker stop sales >/dev/null; if [[ -n "${host:-}" ]]; then kill "$host" || true; fi' EXIT
curl --retry 15 --retry-connrefused --retry-delay 1 -fsS "$bi/api/health" >/dev/null
FLASHBOARD_ADMIN_TOKEN="$admin" FLASHBOARD_URL="$bi" FLASHBOARD_READER_URL="mysql://sales_read:$reader@127.0.0.1:3360/store_test?tls=disabled" ./wp flashboard setup
test "$(stat -c %a "$config")" = 600
FLASHBOARD_ADMIN_TOKEN="$admin" FLASHBOARD_URL="$bi" ./wp flashboard rotate
unset reader admin
# Route the second site's admin and login endpoints through the same WordPress install.
cat > router.php <<'PHP'
<?php
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
if (!str_starts_with($path, '/south/')) return false;
$relative = substr($path, 6);
if (str_ends_with($relative, '/')) $relative .= 'index.php';
$file = realpath(__DIR__.'/wordpress'.$relative);
if (!$file || !str_starts_with($file, __DIR__.'/wordpress/')) return false;
if (str_ends_with($file, '.php')) {
    $_SERVER['SCRIPT_NAME'] = $_SERVER['PHP_SELF'] = '/south'.$relative;
    $_SERVER['SCRIPT_FILENAME'] = $file;
    chdir(dirname($file));
    require $file;
} elseif (in_array(pathinfo($file, PATHINFO_EXTENSION), ['css','js','png','svg','woff2'], true)) {
    header('Content-Type: '.match(pathinfo($file, PATHINFO_EXTENSION)){'js'=>'text/javascript','css'=>'text/css',default=>'application/octet-stream'});
    readfile($file);
} else {
    http_response_code(404);
}
PHP
php -d sendmail_path=/bin/false -d memory_limit=512M -S 127.0.0.1:8987 -t "$root" "$suite/router.php" >"$suite/http.log" 2>&1 &
host=$!
node browser.mjs
