<?php
// Run only in the disposable, mail-disabled WordPress test network.
if ( ! defined( 'FB_WC_FIXTURE' ) || ! FB_WC_FIXTURE ) {
    throw new RuntimeException( 'Fixture network required.' );
}
global $wpdb;
$taxonomies = $wpdb->prefix . 'woocommerce_attribute_taxonomies';
if ( $wpdb->get_var( $wpdb->prepare( 'SHOW TABLES LIKE %s', $wpdb->esc_like( $taxonomies ) ) ) !== $taxonomies ) {
    throw new RuntimeException( 'Missing WooCommerce tables after activation.' );
}
function fixture_order( $amount, $currency, $days, $status, $refund = null ) {
    $order = new WC_Order();
    $order->set_currency( $currency );
    $order->set_status( 'refunded' === $status ? 'completed' : $status );
    $order->set_total( $amount );
    $order->set_date_created( time() - DAY_IN_SECONDS * $days );
    $order->save();
    if ( null !== $refund ) {
        $item = wc_create_refund( array(
            'order_id' => $order->get_id(),
            'amount' => $refund,
            'refund_payment' => false,
            'restock_items' => false,
        ) );
        $saved = wc_get_order( $order->get_id() );
        if ( is_wp_error( $item ) || count( $saved->get_refunds() ) !== 1 ||
            $saved->get_status() !== $status ||
            wc_format_decimal( $saved->get_total_refunded(), 2 ) !== $refund ) {
            throw new RuntimeException( 'WooCommerce refund fixture did not reconcile.' );
        }
    }
}
update_option( 'woocommerce_currency', 'USD' );
if ( is_main_site() ) {
    fixture_order( '120.25', 'USD', 1, 'completed', '20.10' );
    fixture_order( '30.10', 'USD', 3, 'processing' );
    fixture_order( '25.00', 'USD', 2, 'refunded', '25.00' );
    fixture_order( '90.00', 'USD', 43, 'completed' );
    fixture_order( '45.00', 'EUR', 2, 'completed' );
    fixture_order( '345.00', 'USD', 4, 'cancelled' );
    fixture_order( '456.00', 'USD', 95, 'completed' );
    // Exercise pagination across two batches without affecting the USD totals.
    for ( $n = 0; $n < 101; ++$n ) {
        fixture_order( '1.00', 'GBP', 2, 'completed' );
    }
} else {
    fixture_order( '9900.00', 'USD', 1, 'completed' );
}
