-- 2026-12-17: lowercase (snake_case) names for the fee-detail tables, as the models now declare (tableName).
-- Run once per database, at the same time as the backend restarts on the matching code.
-- RENAME TABLE is atomic: data, indexes and foreign keys move with the tables, and MySQL 8 renames the
-- generated foreign keys with them (ExamFeeDetails_ibfk_1 -> exam_fee_details_ibfk_1; rules stay CASCADE).
RENAME TABLE `ExamFeeDetails` TO `exam_fee_details`,
  `PhdFeeDetails` TO `phd_fee_details`,
  `CertificateFeeDetails` TO `certificate_fee_details`,
  `AdmissionFeeDetails` TO `admission_fee_details`,
  `AffiliationFeeDetails` TO `affiliation_fee_details`;
