CREATE TABLE orders (
 id INTEGER PRIMARY KEY, tenant TEXT NOT NULL, country TEXT NOT NULL,
 gross INTEGER NOT NULL, refund INTEGER NOT NULL,
 net INTEGER GENERATED ALWAYS AS (gross - refund) STORED
);
INSERT INTO orders(id, tenant, country, gross, refund) VALUES
(1,'acme','US',1200,100),(2,'acme','GB',800,0),
(3,'acme','US',1400,200),(4,'acme','GB',600,0),
(5,'beta','US',9000,500);
