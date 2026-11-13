CREATE TABLE `poster_assets` (
	`college_id` text NOT NULL,
	`id` text NOT NULL,
	`club_id` text NOT NULL,
	`user_id` text NOT NULL,
	`object_key` text NOT NULL,
	`mime` text NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`size` integer NOT NULL,
	`created_at` text NOT NULL,
	`status` text DEFAULT 'uploaded' NOT NULL,
	PRIMARY KEY(`college_id`, `id`),
	FOREIGN KEY (`college_id`,`club_id`) REFERENCES `clubs`(`college_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`college_id`,`user_id`) REFERENCES `college_memberships`(`college_id`,`user_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `asset_cleanup` ON `poster_assets` (`college_id`,`status`,`created_at`);--> statement-breakpoint
CREATE TABLE `audit_records` (
	`id` text PRIMARY KEY NOT NULL,
	`college_id` text NOT NULL,
	`user_id` text NOT NULL,
	`operation` text NOT NULL,
	`request_id` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`college_id`) REFERENCES `colleges`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `audit_trace` ON `audit_records` (`college_id`,`request_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `booking_requests` (
	`college_id` text NOT NULL,
	`id` text NOT NULL,
	`user_id` text NOT NULL,
	`venue_id` text NOT NULL,
	`date` text NOT NULL,
	`start_minutes` integer NOT NULL,
	`end_minutes` integer NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`expires_at` text NOT NULL,
	`data` text NOT NULL,
	PRIMARY KEY(`college_id`, `id`),
	FOREIGN KEY (`college_id`,`user_id`) REFERENCES `college_memberships`(`college_id`,`user_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`college_id`,`venue_id`) REFERENCES `venue_resources`(`college_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `booking_availability` ON `booking_requests` (`college_id`,`venue_id`,`date`,`status`,`expires_at`,`start_minutes`,`end_minutes`);--> statement-breakpoint
CREATE TABLE `club_memberships` (
	`college_id` text NOT NULL,
	`id` text NOT NULL,
	`club_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	PRIMARY KEY(`college_id`, `id`),
	FOREIGN KEY (`college_id`,`club_id`) REFERENCES `clubs`(`college_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`college_id`,`user_id`) REFERENCES `college_memberships`(`college_id`,`user_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `club_user_unique` ON `club_memberships` (`college_id`,`club_id`,`user_id`);--> statement-breakpoint
CREATE TABLE `clubs` (
	`college_id` text NOT NULL,
	`id` text NOT NULL,
	`name` text NOT NULL,
	`initials` text NOT NULL,
	`verified` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`college_id`, `id`),
	FOREIGN KEY (`college_id`) REFERENCES `colleges`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `college_memberships` (
	`college_id` text NOT NULL,
	`user_id` text NOT NULL,
	`year` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	PRIMARY KEY(`college_id`, `user_id`),
	FOREIGN KEY (`college_id`) REFERENCES `colleges`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `colleges` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`pilot` integer DEFAULT 1 NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `company_opt_ins` (
	`college_id` text NOT NULL,
	`id` text NOT NULL,
	`created_at` text NOT NULL,
	`data` text NOT NULL,
	`event_id` text NOT NULL,
	`user_id` text NOT NULL,
	PRIMARY KEY(`college_id`, `id`),
	FOREIGN KEY (`college_id`,`event_id`) REFERENCES `events`(`college_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`college_id`,`user_id`) REFERENCES `college_memberships`(`college_id`,`user_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `company_opt_ins_event_page` ON `company_opt_ins` (`college_id`,`event_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `company_opt_ins_user_page` ON `company_opt_ins` (`college_id`,`user_id`,`created_at`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `company_opt_ins_one_per_user` ON `company_opt_ins` (`college_id`,`event_id`,`user_id`);--> statement-breakpoint
CREATE TABLE `connection_requests` (
	`college_id` text NOT NULL,
	`id` text NOT NULL,
	`created_at` text NOT NULL,
	`data` text NOT NULL,
	`event_id` text NOT NULL,
	`from_user_id` text NOT NULL,
	`to_user_id` text NOT NULL,
	PRIMARY KEY(`college_id`, `id`),
	FOREIGN KEY (`college_id`,`event_id`) REFERENCES `events`(`college_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`college_id`,`from_user_id`) REFERENCES `college_memberships`(`college_id`,`user_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`college_id`,`to_user_id`) REFERENCES `college_memberships`(`college_id`,`user_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `connection_requests_event_page` ON `connection_requests` (`college_id`,`event_id`,`created_at`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `connection_pair_unique` ON `connection_requests` (`college_id`,`event_id`,`from_user_id`,`to_user_id`);--> statement-breakpoint
CREATE TABLE `college_domains` (
	`college_id` text NOT NULL,
	`domain` text NOT NULL,
	PRIMARY KEY(`college_id`, `domain`),
	FOREIGN KEY (`college_id`) REFERENCES `colleges`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `college_domain_unique` ON `college_domains` (`domain`);--> statement-breakpoint
CREATE TABLE `event_updates` (
	`college_id` text NOT NULL,
	`id` text NOT NULL,
	`created_at` text NOT NULL,
	`data` text NOT NULL,
	`event_id` text NOT NULL,
	`club_id` text NOT NULL,
	PRIMARY KEY(`college_id`, `id`),
	FOREIGN KEY (`college_id`,`event_id`) REFERENCES `events`(`college_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`college_id`,`club_id`) REFERENCES `clubs`(`college_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `event_updates_event_page` ON `event_updates` (`college_id`,`event_id`,`created_at`,`id`);--> statement-breakpoint
CREATE TABLE `events` (
	`college_id` text NOT NULL,
	`id` text NOT NULL,
	`club_id` text NOT NULL,
	`author_id` text NOT NULL,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	`data` text NOT NULL,
	PRIMARY KEY(`college_id`, `id`),
	FOREIGN KEY (`college_id`,`club_id`) REFERENCES `clubs`(`college_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`college_id`,`author_id`) REFERENCES `college_memberships`(`college_id`,`user_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `event_feed` ON `events` (`college_id`,`status`,`created_at`,`id`);--> statement-breakpoint
CREATE TABLE `follows` (
	`college_id` text NOT NULL,
	`id` text NOT NULL,
	`created_at` text NOT NULL,
	`data` text NOT NULL,
	`user_id` text NOT NULL,
	`club_id` text NOT NULL,
	PRIMARY KEY(`college_id`, `id`),
	FOREIGN KEY (`college_id`,`user_id`) REFERENCES `college_memberships`(`college_id`,`user_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`college_id`,`club_id`) REFERENCES `clubs`(`college_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `follows_user_page` ON `follows` (`college_id`,`user_id`,`created_at`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `follow_one_per_user` ON `follows` (`college_id`,`club_id`,`user_id`);--> statement-breakpoint
CREATE TABLE `transaction_guards` (
	`id` text PRIMARY KEY NOT NULL,
	`college_id` text NOT NULL,
	`expected_revision` integer NOT NULL,
	FOREIGN KEY (`college_id`) REFERENCES `colleges`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `interests` (
	`college_id` text NOT NULL,
	`id` text NOT NULL,
	`created_at` text NOT NULL,
	`data` text NOT NULL,
	`event_id` text NOT NULL,
	`user_id` text NOT NULL,
	PRIMARY KEY(`college_id`, `id`),
	FOREIGN KEY (`college_id`,`event_id`) REFERENCES `events`(`college_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`college_id`,`user_id`) REFERENCES `college_memberships`(`college_id`,`user_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `interests_event_page` ON `interests` (`college_id`,`event_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `interests_user_page` ON `interests` (`college_id`,`user_id`,`created_at`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `interests_one_per_user` ON `interests` (`college_id`,`event_id`,`user_id`);--> statement-breakpoint
CREATE TABLE `invitations` (
	`college_id` text NOT NULL,
	`email` text NOT NULL,
	`year` integer DEFAULT 0 NOT NULL,
	`expires_at` text,
	PRIMARY KEY(`college_id`, `email`),
	FOREIGN KEY (`college_id`) REFERENCES `colleges`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `moderation_reports` (
	`college_id` text NOT NULL,
	`id` text NOT NULL,
	`created_at` text NOT NULL,
	`data` text NOT NULL,
	`user_id` text NOT NULL,
	`question_id` text NOT NULL,
	PRIMARY KEY(`college_id`, `id`),
	FOREIGN KEY (`college_id`,`user_id`) REFERENCES `college_memberships`(`college_id`,`user_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`college_id`,`question_id`) REFERENCES `questions`(`college_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `moderation_reports_user_page` ON `moderation_reports` (`college_id`,`user_id`,`created_at`,`id`);--> statement-breakpoint
CREATE TABLE `mutations` (
	`college_id` text NOT NULL,
	`user_id` text NOT NULL,
	`id` text NOT NULL,
	`fingerprint` text NOT NULL,
	`result` text NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`college_id`, `user_id`, `id`),
	FOREIGN KEY (`college_id`,`user_id`) REFERENCES `college_memberships`(`college_id`,`user_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `notifications` (
	`college_id` text NOT NULL,
	`id` text NOT NULL,
	`created_at` text NOT NULL,
	`data` text NOT NULL,
	`event_id` text NOT NULL,
	`user_id` text NOT NULL,
	PRIMARY KEY(`college_id`, `id`),
	FOREIGN KEY (`college_id`,`event_id`) REFERENCES `events`(`college_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`college_id`,`user_id`) REFERENCES `college_memberships`(`college_id`,`user_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `notifications_event_page` ON `notifications` (`college_id`,`event_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `notifications_user_page` ON `notifications` (`college_id`,`user_id`,`created_at`,`id`);--> statement-breakpoint
CREATE TABLE `questions` (
	`college_id` text NOT NULL,
	`id` text NOT NULL,
	`created_at` text NOT NULL,
	`data` text NOT NULL,
	`event_id` text NOT NULL,
	`user_id` text NOT NULL,
	PRIMARY KEY(`college_id`, `id`),
	FOREIGN KEY (`college_id`,`event_id`) REFERENCES `events`(`college_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`college_id`,`user_id`) REFERENCES `college_memberships`(`college_id`,`user_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `questions_event_page` ON `questions` (`college_id`,`event_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `questions_user_page` ON `questions` (`college_id`,`user_id`,`created_at`,`id`);--> statement-breakpoint
CREATE TABLE `registrations` (
	`college_id` text NOT NULL,
	`id` text NOT NULL,
	`created_at` text NOT NULL,
	`data` text NOT NULL,
	`event_id` text NOT NULL,
	`user_id` text NOT NULL,
	`queue_order` integer NOT NULL,
	`status` text NOT NULL,
	PRIMARY KEY(`college_id`, `id`),
	FOREIGN KEY (`college_id`,`event_id`) REFERENCES `events`(`college_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`college_id`,`user_id`) REFERENCES `college_memberships`(`college_id`,`user_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `registrations_event_page` ON `registrations` (`college_id`,`event_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `registrations_user_page` ON `registrations` (`college_id`,`user_id`,`created_at`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `registrations_one_per_user` ON `registrations` (`college_id`,`event_id`,`user_id`);--> statement-breakpoint
CREATE TABLE `saved_events` (
	`college_id` text NOT NULL,
	`id` text NOT NULL,
	`created_at` text NOT NULL,
	`data` text NOT NULL,
	`event_id` text NOT NULL,
	`user_id` text NOT NULL,
	PRIMARY KEY(`college_id`, `id`),
	FOREIGN KEY (`college_id`,`event_id`) REFERENCES `events`(`college_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`college_id`,`user_id`) REFERENCES `college_memberships`(`college_id`,`user_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `saved_events_event_page` ON `saved_events` (`college_id`,`event_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `saved_events_user_page` ON `saved_events` (`college_id`,`user_id`,`created_at`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `saved_events_one_per_user` ON `saved_events` (`college_id`,`event_id`,`user_id`);--> statement-breakpoint
CREATE TABLE `user_blocks` (
	`college_id` text NOT NULL,
	`id` text NOT NULL,
	`created_at` text NOT NULL,
	`data` text NOT NULL,
	`user_id` text NOT NULL,
	`blocked_user_id` text NOT NULL,
	PRIMARY KEY(`college_id`, `id`),
	FOREIGN KEY (`college_id`,`user_id`) REFERENCES `college_memberships`(`college_id`,`user_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`college_id`,`blocked_user_id`) REFERENCES `college_memberships`(`college_id`,`user_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `user_blocks_user_page` ON `user_blocks` (`college_id`,`user_id`,`created_at`,`id`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`name` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email` ON `users` (`email`);--> statement-breakpoint
CREATE TABLE `venue_resources` (
	`college_id` text NOT NULL,
	`id` text NOT NULL,
	`name` text NOT NULL,
	`data` text NOT NULL,
	`opens_minutes` integer NOT NULL,
	`closes_minutes` integer NOT NULL,
	`increment_minutes` integer NOT NULL,
	`approval_chain` text NOT NULL,
	PRIMARY KEY(`college_id`, `id`),
	FOREIGN KEY (`college_id`) REFERENCES `colleges`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `volunteer_applications` (
	`college_id` text NOT NULL,
	`id` text NOT NULL,
	`created_at` text NOT NULL,
	`data` text NOT NULL,
	`event_id` text NOT NULL,
	`user_id` text NOT NULL,
	PRIMARY KEY(`college_id`, `id`),
	FOREIGN KEY (`college_id`,`event_id`) REFERENCES `events`(`college_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`college_id`,`user_id`) REFERENCES `college_memberships`(`college_id`,`user_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `volunteer_applications_event_page` ON `volunteer_applications` (`college_id`,`event_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `volunteer_applications_user_page` ON `volunteer_applications` (`college_id`,`user_id`,`created_at`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `volunteer_applications_one_per_user` ON `volunteer_applications` (`college_id`,`event_id`,`user_id`);