"""Closed, credential-free setup diagnostics for the private worker protocol."""
class ConnectorSetupError(Exception):
    code = "CONNECTOR_ERROR"


class ConnectorNotFound(ConnectorSetupError):
    code = 'CONNECTOR_NOT_FOUND'


class DriverUnavailable(ConnectorSetupError):
    code = 'DRIVER_UNAVAILABLE'


class UnsupportedQuery(ConnectorSetupError):
    code = 'UNSUPPORTED_QUERY'
