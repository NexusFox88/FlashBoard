CREATE TABLE orders (
  id INTEGER PRIMARY KEY, tenant TEXT NOT NULL,
  gross INTEGER NOT NULL, refund INTEGER NOT NULL
);
INSERT INTO orders VALUES
  (1, 'acme', 1200, 100),
  (2, 'acme',  800,   0),
  (3, 'acme', 1400, 200),
  (4, 'acme',  600,   0),
  (5, 'beta', 9000, 500);
