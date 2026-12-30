<?php
namespace FlashBoard\Commerce;

defined( 'ABSPATH' ) || exit;

function execute_sql( $query ) {
    global $wpdb;
    if ( false === $wpdb->query( $query ) ) {
        throw new \RuntimeException( 'Could not update the sales snapshot.' );
    }
}

function amount( $value ) {
    if ( ! preg_match( '/^[0-9]{1,18}(?:\.[0-9]{1,8})?$/D', (string) $value ) ) {
        throw new \RuntimeException( 'Unsupported monetary amount. Check precision and sign.' );
    }
    return (string) $value;
}

// Only the temporary staging table contains order identifiers. Never query Woo tables directly.
function snapshot() {
    global $wpdb;
    $site = get_current_blog_id();
    $table = table_name();
    $lock = 'fb_' . md5( DB_NAME . '/' . $table . '/' . $site );
    if ( '1' !== (string) $wpdb->get_var( $wpdb->prepare( 'SELECT GET_LOCK(%s, 0)', $lock ) ) ) {
        throw new \RuntimeException( 'Another sync is running for this store.' );
    }
    try {
        execute_sql( $wpdb->prepare( 'CREATE TABLE IF NOT EXISTS %i (
            site_id BIGINT UNSIGNED NOT NULL, currency CHAR(3) NOT NULL, ordered_on DATE NOT NULL,
            order_status VARCHAR(32) NOT NULL, gross DECIMAL(26,8) NOT NULL, refunds DECIMAL(26,8) NOT NULL,
            retained DECIMAL(26,8) GENERATED ALWAYS AS (gross - refunds) STORED,
            KEY store_window (site_id,currency,ordered_on)
        ) ENGINE=InnoDB', $table ) );
        execute_sql( 'CREATE TEMPORARY TABLE fb_batch (
            order_id BIGINT UNSIGNED PRIMARY KEY, currency CHAR(3) NOT NULL, ordered_on DATE NOT NULL,
            order_status VARCHAR(32) NOT NULL, gross DECIMAL(26,8) NOT NULL, refunds DECIMAL(26,8) NOT NULL
        ) ENGINE=InnoDB' );
        $now = current_datetime();
        $start = $now->modify( '-89 days' )->setTime( 0, 0 );
        $page = 0;
        $loaded = 0;
        $expected = null;
        do {
            $wpdb->last_error = '';
            $batch = wc_get_orders( array(
                'type' => 'shop_order', 'status' => array( 'wc-completed', 'wc-processing', 'wc-refunded' ),
                'date_created' => $start->getTimestamp() . '...' . $now->getTimestamp(),
                'orderby' => 'ID', 'order' => 'ASC', 'limit' => 100, 'paged' => ++$page, 'paginate' => true,
            ) );
            $expected ??= (int) $batch->total;
            if ( $wpdb->last_error || ! isset( $batch->orders ) || (int) $batch->total !== $expected ) {
                throw new \RuntimeException( 'Order list changed or failed. Retry sync.' );
            }
            foreach ( $batch->orders as $order ) {
                $code = $order->get_currency( 'edit' );
                if ( ! preg_match( '/^[A-Z]{3}$/D', $code ) || ! $order->get_date_created() ) {
                    throw new \RuntimeException( 'Expected an order date and a three-letter currency.' );
                }
                execute_sql( $wpdb->prepare(
                    'INSERT INTO fb_batch VALUES (%d,%s,%s,%s,%s,0)',
                    $order->get_id(), $code, wp_date( 'Y-m-d', $order->get_date_created()->getTimestamp() ),
                    $order->get_status( 'edit' ), amount( $order->get_total( 'edit' ) )
                ) );
                foreach ( $order->get_refunds() as $refund ) {
                    execute_sql( $wpdb->prepare(
                        'UPDATE fb_batch SET refunds = refunds + CAST(%s AS DECIMAL(26,8)) WHERE order_id = %d',
                        amount( $refund->get_amount( 'edit' ) ), $order->get_id()
                    ) );
                }
                ++$loaded;
            }
        } while ( $page < $batch->max_num_pages );
        if ( $loaded !== $expected ) {
            throw new \RuntimeException( 'Incomplete order snapshot. Retry sync.' );
        }
        execute_sql( 'START TRANSACTION' );
        try {
            execute_sql( $wpdb->prepare( 'DELETE FROM %i WHERE site_id = %d', $table, $site ) );
            execute_sql( $wpdb->prepare(
                'INSERT INTO %i (site_id,currency,ordered_on,order_status,gross,refunds)
                 SELECT %d,currency,ordered_on,order_status,gross,refunds FROM fb_batch', $table, $site
            ) );
            execute_sql( 'COMMIT' );
        } catch ( \Throwable $e ) {
            $wpdb->query( 'ROLLBACK' );
            throw $e;
        }
        update_option( 'flashboard_snapshot', $now->getTimestamp(), false );
        return $loaded;
    } finally {
        $wpdb->query( 'DROP TEMPORARY TABLE IF EXISTS fb_batch' );
        $wpdb->get_var( $wpdb->prepare( 'SELECT RELEASE_LOCK(%s)', $lock ) );
    }
}

function board( $dataset ) {
    $query = static function ( $dimensions, $fields ) use ( $dataset ) {
        return array(
            'datasetId' => $dataset, 'dimensions' => $dimensions,
            'metrics' => array_map( static function ( $field ) {
                return 'orders' === $field ? array( 'op' => 'count', 'as' => 'orders' ) :
                    array( 'op' => 'sum', 'field' => $field, 'as' => 'total_' . $field );
            }, $fields ),
        );
    };
    $trend = $query( array( 'ordered_on' ), array( 'retained' ) );
    $trend['orderBy'] = array( array( 'field' => 'ordered_on', 'direction' => 'asc' ) );
    return array(
        'title' => 'Sales & refunds',
        'permissions' => array( 'filters' => true ),
        'filters' => array( array( 'field' => 'order_status', 'label' => 'Status', 'type' => 'text' ) ),
        'charts' => array(
            array( 'id' => 'net', 'type' => 'metric', 'title' => 'After refunds', 'y' => 'total_retained',
                'query' => $query( array(), array( 'retained' ) ) ),
            array( 'id' => 'count', 'type' => 'metric', 'title' => 'Orders', 'y' => 'orders',
                'query' => $query( array(), array( 'orders' ) ) ),
            array( 'id' => 'daily', 'type' => 'bar', 'title' => 'After refunds by order date',
                'x' => 'ordered_on', 'y' => 'total_retained', 'query' => $trend ),
            array( 'id' => 'breakdown', 'type' => 'table', 'title' => 'Reconcile by status',
                'query' => $query( array( 'order_status' ), array( 'orders', 'gross', 'refunds', 'retained' ) ) ),
        ),
    );
}

function provision( $rotate ) {
    global $wpdb;
    $admin = getenv( 'FLASHBOARD_ADMIN_TOKEN' );
    $base = origin( (string) getenv( 'FLASHBOARD_URL' ) );
    $path = config_path();
    $dir = realpath( dirname( $path ) );
    if ( ! $admin || ! $dir || ! is_writable( $dir ) || str_starts_with( $dir . '/', realpath( ABSPATH ) . '/' ) ) {
        throw new \RuntimeException( 'Check admin token and private configuration directory outside WordPress.' );
    }
    $previous = $rotate ? config() : null;
    if ( $rotate && $base !== $previous['origin'] ) {
        throw new \RuntimeException( 'Rotation requires the original FlashBoard origin.' );
    }
    $reader = getenv( 'FLASHBOARD_READER_URL' );
    if ( ! $rotate && ( ! $reader || ! preg_match( '~^(mysql|mariadb)://~', $reader ) ||
        ! get_option( 'flashboard_snapshot' ) ) ) {
        throw new \RuntimeException( 'Sync this store and set FLASHBOARD_READER_URL first.' );
    }
    $tmp = $rotate ? $path . '.new' : $path;
    $mask = umask( 0077 );
    $file = @fopen( $tmp, 'xb' );
    umask( $mask );
    if ( ! $file ) {
        throw new \RuntimeException( 'Cannot reserve configuration. Use rotate for existing installs.' );
    }
    try {
        if ( ! $rotate ) {
            $connection = request( $base, $admin, 'connections', array(
                'name' => 'WooCommerce reports', 'connectionString' => $reader,
            ) );
            $dataset = request( $base, $admin, 'datasets', array(
                'name' => 'Store sales', 'connectionId' => $connection['id'],
                'schema' => DB_NAME, 'table' => table_name(),
                'columns' => array( 'site_id', 'currency', 'ordered_on', 'order_status', 'gross', 'refunds', 'retained' ),
            ) );
            $report = request( $base, $admin, 'dashboards', board( $dataset['id'] ) );
            $settings = array( 'origin' => $base, 'board' => $report['id'], 'connection' => $connection['id'] );
        } else {
            $settings = $previous;
        }
        $grant = request( $base, $admin, 'service-credentials', array(
            'name' => 'WooCommerce viewers', 'connectionIds' => array( $settings['connection'] ),
            'scopes' => array( 'embeds:write' ), 'expiresIn' => 90 * DAY_IN_SECONDS,
        ) );
        $settings['issuer'] = $grant['token'];
        $settings['credential'] = $grant['credential']['id'];
        $data = wp_json_encode( $settings );
        if ( fwrite( $file, $data ) !== strlen( $data ) || ! fflush( $file ) || ( $rotate && ! rename( $tmp, $path ) ) ) {
            throw new \RuntimeException( 'Could not install configuration. Revoke the unused credential.' );
        }
    } catch ( \Throwable $e ) {
        unlink( $tmp );
        throw $e;
    } finally {
        fclose( $file );
    }
    if ( $rotate ) {
        request( $base, $admin, 'service-credentials/' . rawurlencode( $previous['credential'] ), array(), 'DELETE' );
    }
}

foreach ( array( 'sync', 'setup', 'rotate' ) as $operation ) {
    \WP_CLI::add_command( 'flashboard ' . $operation, static function () use ( $operation ) {
        try {
            if ( 'sync' === $operation ) {
                $count = snapshot();
                \WP_CLI::success( "Refreshed $count orders in " . table_name() . '.' );
            } else {
                provision( 'rotate' === $operation );
                \WP_CLI::success( 'Viewer issuer installed for 90 days. Rotate before expiry.' );
            }
        } catch ( \Throwable $e ) {
            \WP_CLI::error( $e instanceof \RuntimeException ? $e->getMessage() : 'Check the WooCommerce and FlashBoard configuration.' );
        }
    } );
}
