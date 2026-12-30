<?php
/**
 * Plugin Name: Store reports for WooCommerce by FlashBoard
 * Description: Embed store-scoped sales and refund reports in the WooCommerce admin.
 * Version: 0.1.0
 * Requires PHP: 8.1
 * Requires at least: 6.5
 * Requires Plugins: woocommerce
 * WC requires at least: 9.0
 * Plugin URI: https://github.com/NexusFox88/FlashBoard/tree/main/integrations/woocommerce
 * License: MIT
 * Text Domain: flashboard-woocommerce
 */
namespace FlashBoard\Commerce;

defined( 'ABSPATH' ) || exit;

add_action( 'before_woocommerce_init', static function () {
    if ( class_exists( \Automattic\WooCommerce\Utilities\FeaturesUtil::class ) ) {
        \Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility(
            'custom_order_tables', __FILE__, true
        );
    }
} );

function table_name() {
    global $wpdb;
    return $wpdb->base_prefix . 'flashboard_sales';
}

function config_path() {
    if ( ! defined( 'FLASHBOARD_WC_CONFIG' ) || ! str_starts_with( FLASHBOARD_WC_CONFIG, '/' ) ) {
        throw new \RuntimeException( 'Set FLASHBOARD_WC_CONFIG to a private absolute path.' );
    }
    return FLASHBOARD_WC_CONFIG;
}

function origin( $value ) {
    $parts = wp_parse_url( $value );
    if ( ! isset( $parts['scheme'], $parts['host'] ) ||
        array_diff( array_keys( $parts ), array( 'scheme', 'host', 'port' ) ) ||
        ! ( 'https' === $parts['scheme'] ||
            ( 'http' === $parts['scheme'] && in_array( $parts['host'], array( '127.0.0.1', 'localhost' ), true ) ) ) ||
        ! filter_var( $value, FILTER_VALIDATE_URL ) ) {
        throw new \RuntimeException( 'Use a dedicated HTTPS FlashBoard origin, without a path.' );
    }
    return $value;
}

function config() {
    $path = config_path();
    if ( ! is_readable( $path ) ) {
        throw new \RuntimeException( 'Missing FlashBoard configuration.' );
    }
    $config = json_decode( file_get_contents( $path ), true );
    if ( empty( $config['board'] ) || empty( $config['issuer'] ) || empty( $config['origin'] ) ) {
        throw new \RuntimeException( 'Incomplete FlashBoard configuration.' );
    }
    origin( $config['origin'] );
    return $config;
}

function request( $base, $token, $path, $payload, $method = 'POST' ) {
    $res = wp_remote_request( origin( $base ) . '/api/' . $path, array(
        'method'      => $method,
        'redirection' => 0,
        'timeout'     => 8,
        'headers'     => array( 'Content-Type' => 'application/json', 'Authorization' => 'Bearer ' . $token ),
        'body'        => 'POST' === $method ? wp_json_encode( $payload ) : null,
    ) );
    $status = wp_remote_retrieve_response_code( $res );
    $result = json_decode( wp_remote_retrieve_body( $res ), true );
    if ( is_wp_error( $res ) || $status < 200 || $status >= 300 || ! is_array( $result ) ) {
        // The response can contain credentials or query details.
        throw new \RuntimeException( 'FlashBoard request failed for ' . $path . ' (HTTP ' . (int) $status . ').' );
    }
    return $result;
}

function access_key( $site, $user ) {
    return hash_hmac( 'sha256', "report/$site/$user", wp_salt( 'auth' ) );
}

function revoke( $user, $site = null ) {
    $site = $site ?: get_current_blog_id();
    if ( ! $user || ! defined( 'FLASHBOARD_WC_CONFIG' ) ) {
        return;
    }
    try {
        $config = config();
        request( $config['origin'], $config['issuer'], 'dashboards/' . rawurlencode( $config['board'] ) . '/embed/sessions/revoke',
            array( 'accessKey' => access_key( $site, $user ) ) );
    } catch ( \Throwable $e ) {
        // An outage must not prevent logout or changing a role.
        error_log( 'FlashBoard revocation unavailable. Issued viewers expire within 90 seconds.' );
    }
}

add_action( 'wp_logout', __NAMESPACE__ . '\revoke' );
add_action( 'remove_user_from_blog', __NAMESPACE__ . '\revoke', 10, 2 );
add_action( 'set_user_role', __NAMESPACE__ . '\revoke' );
add_action( 'remove_user_role', __NAMESPACE__ . '\revoke' );

if ( defined( 'WP_CLI' ) && WP_CLI ) {
    require_once __DIR__ . '/commands.php';
}

function can_report() {
    return current_user_can( 'view_woocommerce_reports' ) &&
        ( ! is_multisite() || is_user_member_of_blog( get_current_user_id(), get_current_blog_id() ) );
}

add_action( 'admin_menu', static function () {
    if ( function_exists( 'get_woocommerce_currency' ) && can_report() ) {
        add_submenu_page( 'woocommerce', 'Store reports', 'Store reports', 'view_woocommerce_reports',
            'flashboard-store', __NAMESPACE__ . '\render' );
    }
}, 65 );

function currencies() {
    global $wpdb;
    if ( ! get_option( 'flashboard_snapshot' ) ) {
        return array();
    }
    $list = $wpdb->get_col( $wpdb->prepare(
        'SELECT DISTINCT currency FROM %i WHERE site_id = %d ORDER BY currency',
        table_name(), get_current_blog_id()
    ) );
    if ( $wpdb->last_error ) {
        throw new \RuntimeException( 'Snapshot unavailable.' );
    }
    return $list;
}

function render() {
    if ( ! can_report() ) {
        wp_die( 'Access denied.', '', array( 'response' => 403 ) );
    }
    echo '<div class="wrap"><h1>Store reports</h1>';
    try {
        config();
        $choices = currencies();
    } catch ( \Throwable $e ) {
        echo '<p>Reports unavailable. Ask your network operator to check FlashBoard setup.</p></div>';
        return;
    }
    $synced = (int) get_option( 'flashboard_snapshot' );
    if ( ! $synced || ! $choices ) {
        echo $synced ? '<p>No qualifying orders in the last snapshot.</p></div>' : '<p>Waiting for the first order sync.</p></div>';
        return;
    }
    wp_enqueue_script( 'flashboard-store', plugins_url( 'report.js', __FILE__ ), array(), '0.1.0', true );
    ?>
    <p><?php echo esc_html( get_bloginfo( 'name' ) . ' · Synced ' . wp_date( 'M j, Y H:i T', $synced ) ); ?> · Order date, including tax and shipping. Refunds reduce the original order.</p>
    <form id="flashboard-options">
        <?php wp_nonce_field( 'flashboard-view', 'fb_nonce', false ); ?>
        <input type="hidden" name="action" value="flashboard_view">
        <label>Order currency
            <select name="currency">
                <?php foreach ( $choices as $currency ) : ?>
                    <option <?php selected( get_woocommerce_currency(), $currency ); ?>><?php echo esc_html( $currency ); ?></option>
                <?php endforeach; ?>
            </select>
        </label>
        <label>Period
            <select name="days">
                <option value="7">Last 7 days</option>
                <option value="30" selected>Last 30 days</option>
                <option value="90">Last 90 days</option>
            </select>
        </label>
        <button class="button button-primary" type="submit">Refresh report</button>
    </form>
    <p id="flashboard-message" role="status"></p>
    <div id="flashboard-view"></div></div>
    <?php
}

add_action( 'wp_ajax_flashboard_view', static function () {
    nocache_headers();
    if ( 'POST' !== $_SERVER['REQUEST_METHOD'] || ! function_exists( 'wc_get_orders' ) || ! can_report() ||
        ! check_ajax_referer( 'flashboard-view', 'fb_nonce', false ) ) {
        wp_send_json_error( null, 403 );
    }
    try {
        $config = config();
        $currency = $_POST['currency'] ?? '';
        $days = $_POST['days'] ?? '';
        if ( isset( $_POST['site_id'] ) || ! in_array( $currency, currencies(), true ) ||
            ! in_array( $days, array( '7', '30', '90' ), true ) ) {
            wp_send_json_error( null, 400 );
        }
        $site = get_current_blog_id();
        $today = current_datetime();
        $session = request( $config['origin'], $config['issuer'], 'dashboards/' . rawurlencode( $config['board'] ) . '/embed', array(
            'expiresIn'      => 90,
            'allowedOrigins' => array( $config['origin'] ),
            'permissions'    => array( 'filters' => true ),
            'accessKey'      => access_key( $site, get_current_user_id() ),
            'rowFilters'     => array(
                array( 'field' => 'site_id', 'op' => 'eq', 'value' => $site ),
                array( 'field' => 'currency', 'op' => 'eq', 'value' => $currency ),
                array( 'field' => 'ordered_on', 'op' => 'gte', 'value' => $today->modify( '-' . ( $days - 1 ) . ' days' )->format( 'Y-m-d' ) ),
                array( 'field' => 'ordered_on', 'op' => 'lte', 'value' => $today->format( 'Y-m-d' ) ),
            ),
        ) );
        $prefix = $config['origin'] . '/embed/' . rawurlencode( $config['board'] ) . '#token=';
        if ( ! str_starts_with( $session['url'] ?? '', $prefix ) ) {
            throw new \RuntimeException( 'Unexpected embed origin.' );
        }
        wp_send_json_success( array( 'url' => $session['url'] ) );
    } catch ( \Throwable $e ) {
        wp_send_json_error( null, 503 );
    }
} );
