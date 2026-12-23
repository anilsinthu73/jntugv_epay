-- 2026-12-23: mark partner test payments (Rs 1-10) with their own column, so the admin panel, reports and
-- receipts can tell them apart from real fee payments. Additive: no existing column or value changes.
-- Run once per database BEFORE the backend restarts on the matching code (the code reads is_test).
-- Test orders are still real SBI payments; they stay in the table for reconciliation with SBI's report.
ALTER TABLE `payments`
  ADD COLUMN `is_test` TINYINT(1) NOT NULL DEFAULT 0 AFTER `remarks`,
  ADD INDEX `payments_is_test_created_at` (`is_test`, `createdAt`);

-- Orders made before the column existed carry "[TEST Rs.<n> for fee Rs.<fee>]" at the start of their remarks.
UPDATE `payments` SET `is_test` = 1 WHERE `remarks` LIKE '[TEST%';
