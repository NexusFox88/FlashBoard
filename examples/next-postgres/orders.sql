\getenv secret READER_PASSWORD
CREATE ROLE reporter LOGIN PASSWORD :'secret';
ALTER ROLE reporter SET default_transaction_read_only = on;
CREATE EXTENSION pg_stat_statements;
CREATE TABLE orders (id integer PRIMARY KEY, tenant text NOT NULL, country text NOT NULL, amount integer NOT NULL);
INSERT INTO orders VALUES
  (1,'acme','US',1600),(2,'acme','GB',1400),(3,'acme','US',1000),
  (4,'beta','US',5200),(5,'beta','GB',3800);
GRANT SELECT ON orders TO reporter;
