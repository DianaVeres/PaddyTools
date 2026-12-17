CREATE TABLE IF NOT EXISTS `manufacturing_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`order_number` text NOT NULL,
	`article` text NOT NULL,
	`garment` text,
	`customer` text,
	`payload` text NOT NULL,
	`image_data` text,
	`monday_item_id` text,
	`created_by` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_manufacturing_orders_number` ON `manufacturing_orders` (`order_number`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_manufacturing_orders_created` ON `manufacturing_orders` (`created_at`);
