CREATE TABLE `maintenance_runs` (
	`college_id` text NOT NULL,
	`id` text PRIMARY KEY NOT NULL,
	`actor_id` text NOT NULL,
	`ran_at` text NOT NULL,
	`data` text NOT NULL,
	FOREIGN KEY (`college_id`) REFERENCES `colleges`(`id`) ON UPDATE no action ON DELETE no action
);
