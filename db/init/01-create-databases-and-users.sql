-- Separate databases for development and automated testing
CREATE DATABASE IF NOT EXISTS omon_omon_dev CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE DATABASE IF NOT EXISTS omon_omon_test CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

-- Migration account (DDL + DML privileges)
CREATE USER IF NOT EXISTS 'omon_migrator'@'%' IDENTIFIED BY 'omon_migrator_dev_only';
GRANT ALL PRIVILEGES ON omon_omon_dev.* TO 'omon_migrator'@'%';
GRANT ALL PRIVILEGES ON omon_omon_test.* TO 'omon_migrator'@'%';

-- Application runtime account (least privilege: no DROP/ALTER/CREATE TABLE)
-- Note: audit_logs immutability is reinforced by omitting UPDATE/DELETE on audit_logs at DB level where supported;
-- we grant table-level or schema-level DML cleanly and protect audit_logs with triggers as well.
CREATE USER IF NOT EXISTS 'omon_app'@'%' IDENTIFIED BY 'omon_app_dev_only';
GRANT SELECT, INSERT, UPDATE, DELETE, EXECUTE, SHOW VIEW ON omon_omon_dev.* TO 'omon_app'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE, EXECUTE, SHOW VIEW ON omon_omon_test.* TO 'omon_app'@'%';

FLUSH PRIVILEGES;
