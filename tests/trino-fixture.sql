CREATE TABLE default.events (country VARCHAR, amount BIGINT, occurred_at TIMESTAMP(3), tenant VARCHAR);
INSERT INTO default.events VALUES ('US', 1200, TIMESTAMP '2026-01-31 23:30:00', 'alpha'), ('CN', 1800, TIMESTAMP '2026-02-01 01:00:00', 'alpha'), ('US', 50, NULL, 'alpha'), ('US', 99000, TIMESTAMP '2026-02-01 01:00:00', 'beta');
CREATE TABLE default.typed_values (id BIGINT, precise DECIMAL(38,9), enabled BOOLEAN, "odd""\field" VARCHAR);
INSERT INTO default.typed_values VALUES (9007199254740993, DECIMAL '12345678901234567890.123456789', TRUE, 'quoted value');
