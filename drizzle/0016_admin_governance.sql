CREATE TABLE `knowledge_item_tombstones` (
	`id` text PRIMARY KEY NOT NULL,
	`deleted_by` text NOT NULL,
	`deleted_at` text NOT NULL
);
