CREATE DATABASE flashboard_fixture;
CREATE TABLE flashboard_fixture.events (country String, amount Decimal(18, 2), occurred_at Nullable(DateTime64(3, 'UTC')), tenant String) ENGINE = MergeTree ORDER BY (tenant, country);
INSERT INTO flashboard_fixture.events VALUES ('US', 1200, '2026-01-31 23:30:00', 'alpha'), ('CN', 1800, '2026-02-01 00:00:00', 'alpha'), ('US', 50, NULL, 'alpha'), ('US', 99000, '2026-03-01 00:00:00', 'beta');
CREATE USER fixture_reader IDENTIFIED WITH sha256_password BY 'clickhouse-fixture-only' SETTINGS readonly = 2;
GRANT SELECT ON flashboard_fixture.* TO fixture_reader;
CREATE TABLE flashboard_fixture.typed_values (id UInt64, precise Decimal(38, 9), enabled Bool, `odd"\\field` String) ENGINE = Memory;
INSERT INTO flashboard_fixture.typed_values VALUES (9007199254740993, '12345678901234567890.123456789', true, 'quoted value');
