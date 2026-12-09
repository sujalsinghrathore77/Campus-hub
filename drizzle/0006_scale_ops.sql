CREATE TABLE `poster_variants` (
	`college_id` text NOT NULL,
	`asset_id` text NOT NULL,
	`variant` integer NOT NULL,
	`object_key` text NOT NULL,
	`mime` text NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`size` integer NOT NULL,
	PRIMARY KEY(`college_id`, `asset_id`, `variant`),
	FOREIGN KEY (`college_id`,`asset_id`) REFERENCES `poster_assets`(`college_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `rate_buckets` (
	`scope_hash` text NOT NULL,
	`bucket` integer NOT NULL,
	`n` integer NOT NULL,
	PRIMARY KEY(`scope_hash`, `bucket`)
);
--> statement-breakpoint
CREATE INDEX `rate_bucket_expiry` ON `rate_buckets` (`bucket`);--> statement-breakpoint
CREATE INDEX `bookings_deadline` ON `booking_requests` (`expires_at`,`college_id`,`id`) WHERE "booking_requests"."status"='pending';--> statement-breakpoint
CREATE INDEX `bookings_owner_keyset` ON `booking_requests` (`college_id`,`user_id`,`id`);--> statement-breakpoint
CREATE INDEX `events_feed_keyset` ON `events` (`college_id`,"created_at" DESC,`id`) WHERE "events"."status"='published';--> statement-breakpoint
CREATE INDEX `maintenance_runs_latest` ON `maintenance_runs` (`college_id`,"ran_at" DESC,"id" DESC);--> statement-breakpoint
CREATE INDEX `notifications_user_keyset` ON `notifications` (`college_id`,`user_id`,"created_at" DESC,`id`);--> statement-breakpoint
CREATE INDEX `registrations_waitlist_keyset` ON `registrations` (`college_id`,`event_id`,`queue_order`,`id`) WHERE "registrations"."status"='waitlisted';