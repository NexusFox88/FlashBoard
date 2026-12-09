USE flashboard_fixture;
CREATE TABLE events (country VARCHAR(32), amount DECIMAL(18,2), occurred_at DATETIME, tenant VARCHAR(32)) DUPLICATE KEY(country) DISTRIBUTED BY HASH(country) BUCKETS 1 PROPERTIES("replication_num"="1");
INSERT INTO events VALUES ('US',1200,'2026-01-31 23:30:00','alpha'),('CN',1800,'2026-02-01 00:00:00','alpha'),('US',99000,'2026-02-01 00:00:00','beta'),('US',50,NULL,'alpha');
CREATE TABLE exact_values (id BIGINT, amount DECIMAL(38,9)) DUPLICATE KEY(id) DISTRIBUTED BY HASH(id) BUCKETS 1 PROPERTIES("replication_num"="1");
INSERT INTO exact_values VALUES (9007199254740993,12345678901234567890.123456789);
CREATE VIEW wide_many AS SELECT REPEAT('x',1000000) AS payload FROM events a CROSS JOIN events b CROSS JOIN events c;
CREATE VIEW slow_query AS SELECT SLEEP(12) AS value;
CREATE USER 'fixture_reader'@'%' IDENTIFIED BY 'doris-fixture-only';
GRANT SELECT_PRIV ON flashboard_fixture.* TO 'fixture_reader'@'%';
