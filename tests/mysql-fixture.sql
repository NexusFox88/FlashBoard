CREATE DATABASE IF NOT EXISTS flashboard_fixture;
USE flashboard_fixture;
CREATE TABLE events (country VARCHAR(32), amount DECIMAL(18,2), occurred_at DATETIME, tenant VARCHAR(32));
INSERT INTO events VALUES ('US',1200,'2026-01-31 23:30:00','alpha'),('CN',1800,'2026-02-01 00:00:00','alpha'),('US',99000,'2026-02-01 00:00:00','beta'),('US',50,NULL,'alpha');
CREATE USER 'fixture_reader'@'%' IDENTIFIED BY 'mysql-fixture-only';
GRANT SELECT ON flashboard_fixture.* TO 'fixture_reader'@'%';
CREATE VIEW wide_single AS SELECT REPEAT(CHAR(10),9000000) AS payload;
CREATE VIEW wide_many AS SELECT REPEAT('x',1000000) AS payload FROM events a CROSS JOIN events b CROSS JOIN events c;
