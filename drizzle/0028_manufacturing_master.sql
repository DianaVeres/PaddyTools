CREATE TABLE `manufacturing_garments` (
  `id` text PRIMARY KEY NOT NULL,
  `garment` text NOT NULL,
  `article` text DEFAULT '' NOT NULL,
  `description` text DEFAULT '' NOT NULL,
  `main_fabric_ref` text DEFAULT '' NOT NULL,
  `main_fabric_maker` text DEFAULT '' NOT NULL,
  `coord1_ref` text DEFAULT '' NOT NULL,
  `coord1_maker` text DEFAULT '' NOT NULL,
  `coord2_ref` text DEFAULT '' NOT NULL,
  `coord2_maker` text DEFAULT '' NOT NULL,
  `observations` text DEFAULT '' NOT NULL,
  `marking_notes` text DEFAULT '' NOT NULL,
  `active` integer DEFAULT true NOT NULL,
  `created_by` text DEFAULT '' NOT NULL,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL
);
CREATE INDEX `idx_manufacturing_garments_name` ON `manufacturing_garments` (`garment`);
CREATE INDEX `idx_manufacturing_garments_article` ON `manufacturing_garments` (`article`);

INSERT OR IGNORE INTO `manufacturing_garments` (
  `id`, `garment`, `article`, `description`, `main_fabric_ref`, `main_fabric_maker`,
  `coord1_ref`, `coord1_maker`, `coord2_ref`, `coord2_maker`, `observations`,
  `marking_notes`, `active`, `created_by`, `created_at`, `updated_at`
)
SELECT
  'STM-' || `id`,
  CASE WHEN TRIM(`description`) <> '' THEN TRIM(`description`) ELSE TRIM(`garment_type`) END,
  TRIM(`code`), TRIM(`description`), TRIM(`supplier1_reference`), TRIM(`supplier1_name`),
  TRIM(`supplier2_reference`), TRIM(`supplier2_name`), '', '', TRIM(`notes`), '',
  1, 'IMPORTACIÓN STM', `imported_at`, `imported_at`
FROM `stm_technical_sheets`
WHERE TRIM(`code`) <> '' AND (TRIM(`garment_type`) <> '' OR TRIM(`description`) <> '');
