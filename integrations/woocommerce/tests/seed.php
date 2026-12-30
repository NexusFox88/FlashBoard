<?php
// Run only in the disposable, mail-disabled WordPress test network.
if ( ! defined( 'FB_WC_FIXTURE' ) || ! FB_WC_FIXTURE ) {
    throw new RuntimeException( 'Fixture network required.' );
}
function fixture_order( $amount, $currency, $days, $status, $refund = null ) {
    $order = new WC_Order();
    $order->set_currency( $currency );
    $order->set_status( $status );
    $order->set_total( $amount );
    $order->set_date_created( time() - DAY_IN_SECONDS * $days );
    $order->save();
    if ( null !== $refund ) {
        $item = new WC_Order_Refund();
        $item->set_parent_id( $order->get_id() );
        $item->set_currency( $currency );
        $item->set_amount( $refund );
        $item->set_total( '-' . $refund );
        $item->save();
    }
}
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
