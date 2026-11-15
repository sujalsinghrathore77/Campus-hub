CREATE TABLE `booking_audit` (
	`college_id` text NOT NULL,
	`id` text NOT NULL,
	`actor_id` text NOT NULL,
	`request_id` text NOT NULL,
	`created_at` text NOT NULL,
	`data` text NOT NULL,
	PRIMARY KEY(`college_id`, `id`),
	FOREIGN KEY (`college_id`) REFERENCES `colleges`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `booking_notices` (
	`college_id` text NOT NULL,
	`id` text NOT NULL,
	`club_id` text NOT NULL,
	`request_id` text NOT NULL,
	`created_at` text NOT NULL,
	`data` text NOT NULL,
	PRIMARY KEY(`college_id`, `id`),
	FOREIGN KEY (`college_id`) REFERENCES `colleges`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `resource_blocks` (
	`college_id` text NOT NULL,
	`id` text NOT NULL,
	`venue_id` text NOT NULL,
	`date` text NOT NULL,
	`start_minutes` integer NOT NULL,
	`end_minutes` integer NOT NULL,
	`data` text NOT NULL,
	PRIMARY KEY(`college_id`, `id`),
	FOREIGN KEY (`college_id`,`venue_id`) REFERENCES `venue_resources`(`college_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `workflow_chains` (
	`college_id` text NOT NULL,
	`venue_id` text NOT NULL,
	`version` integer NOT NULL,
	`steps` text NOT NULL,
	PRIMARY KEY(`college_id`, `venue_id`),
	FOREIGN KEY (`college_id`,`venue_id`) REFERENCES `venue_resources`(`college_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `workflow_staff` (
	`college_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`departments` text NOT NULL,
	`venues` text NOT NULL,
	`clubs` text NOT NULL,
	PRIMARY KEY(`college_id`, `user_id`),
	FOREIGN KEY (`college_id`,`user_id`) REFERENCES `college_memberships`(`college_id`,`user_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
DROP TRIGGER booking_overlap_insert;
--> statement-breakpoint
CREATE TRIGGER booking_overlap_insert BEFORE INSERT ON booking_requests BEGIN
 SELECT CASE WHEN NEW.status NOT IN ('pending','confirmed','declined','expired','cancelled','overridden') THEN RAISE(ABORT,'INVALID_BOOKING_STATUS') END;
 SELECT CASE WHEN typeof(NEW.start_minutes)!='integer' OR typeof(NEW.end_minutes)!='integer' OR NEW.start_minutes<0 OR NEW.end_minutes>1440 OR NEW.end_minutes<=NEW.start_minutes THEN RAISE(ABORT,'INVALID_TIME_RANGE') END;
 SELECT CASE WHEN NEW.status IN ('pending','confirmed') AND (NEW.status='confirmed' OR NEW.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')) AND (EXISTS(SELECT 1 FROM booking_requests b WHERE b.college_id=NEW.college_id AND b.id!=NEW.id AND b.venue_id=NEW.venue_id AND b.date=NEW.date AND (b.status='confirmed' OR (b.status='pending' AND b.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now'))) AND NEW.start_minutes<b.end_minutes AND NEW.end_minutes>b.start_minutes) OR EXISTS(SELECT 1 FROM resource_blocks b WHERE b.college_id=NEW.college_id AND b.venue_id=NEW.venue_id AND b.date=NEW.date AND NEW.start_minutes<b.end_minutes AND NEW.end_minutes>b.start_minutes)) THEN RAISE(ABORT,'SLOT_CONFLICT') END;
END;
--> statement-breakpoint
CREATE TRIGGER booking_overlap_update BEFORE UPDATE ON booking_requests BEGIN
 SELECT CASE WHEN NEW.status NOT IN ('pending','confirmed','declined','expired','cancelled','overridden') THEN RAISE(ABORT,'INVALID_BOOKING_STATUS') END;
 SELECT CASE WHEN typeof(NEW.start_minutes)!='integer' OR typeof(NEW.end_minutes)!='integer' OR NEW.start_minutes<0 OR NEW.end_minutes>1440 OR NEW.end_minutes<=NEW.start_minutes THEN RAISE(ABORT,'INVALID_TIME_RANGE') END;
 SELECT CASE WHEN (OLD.status IN ('declined','expired','cancelled','overridden') AND NEW.status IN ('pending','confirmed')) OR (OLD.status='confirmed' AND NEW.status='pending') THEN RAISE(ABORT,'TERMINAL_BOOKING') END;
 SELECT CASE WHEN NEW.status IN ('pending','confirmed') AND (NEW.status='confirmed' OR NEW.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')) AND (EXISTS(SELECT 1 FROM booking_requests b WHERE b.college_id=NEW.college_id AND b.id!=NEW.id AND b.venue_id=NEW.venue_id AND b.date=NEW.date AND (b.status='confirmed' OR (b.status='pending' AND b.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now'))) AND NEW.start_minutes<b.end_minutes AND NEW.end_minutes>b.start_minutes) OR EXISTS(SELECT 1 FROM resource_blocks b WHERE b.college_id=NEW.college_id AND b.venue_id=NEW.venue_id AND b.date=NEW.date AND NEW.start_minutes<b.end_minutes AND NEW.end_minutes>b.start_minutes)) THEN RAISE(ABORT,'SLOT_CONFLICT') END;
END;
--> statement-breakpoint
CREATE TRIGGER resource_block_insert BEFORE INSERT ON resource_blocks BEGIN
 SELECT CASE WHEN NEW.end_minutes<=NEW.start_minutes OR NEW.start_minutes<0 OR NEW.end_minutes>1440 THEN RAISE(ABORT,'INVALID_TIME_RANGE') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM booking_requests b WHERE b.college_id=NEW.college_id AND b.venue_id=NEW.venue_id AND b.date=NEW.date AND (b.status='confirmed' OR (b.status='pending' AND b.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now'))) AND NEW.start_minutes<b.end_minutes AND NEW.end_minutes>b.start_minutes) OR EXISTS(SELECT 1 FROM resource_blocks b WHERE b.college_id=NEW.college_id AND b.venue_id=NEW.venue_id AND b.date=NEW.date AND NEW.start_minutes<b.end_minutes AND NEW.end_minutes>b.start_minutes) THEN RAISE(ABORT,'SLOT_CONFLICT') END;
END;
--> statement-breakpoint
CREATE TRIGGER resource_block_update BEFORE UPDATE ON resource_blocks BEGIN
 SELECT CASE WHEN NEW.end_minutes<=NEW.start_minutes OR NEW.start_minutes<0 OR NEW.end_minutes>1440 THEN RAISE(ABORT,'INVALID_TIME_RANGE') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM booking_requests b WHERE b.college_id=NEW.college_id AND b.venue_id=NEW.venue_id AND b.date=NEW.date AND (b.status='confirmed' OR (b.status='pending' AND b.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now'))) AND NEW.start_minutes<b.end_minutes AND NEW.end_minutes>b.start_minutes) OR EXISTS(SELECT 1 FROM resource_blocks b WHERE b.college_id=NEW.college_id AND b.id!=NEW.id AND b.venue_id=NEW.venue_id AND b.date=NEW.date AND NEW.start_minutes<b.end_minutes AND NEW.end_minutes>b.start_minutes) THEN RAISE(ABORT,'SLOT_CONFLICT') END;
END;
--> statement-breakpoint
CREATE TRIGGER booking_audit_immutable_update BEFORE UPDATE ON booking_audit BEGIN SELECT RAISE(ABORT,'IMMUTABLE_AUDIT'); END;
--> statement-breakpoint
CREATE TRIGGER booking_audit_immutable_delete BEFORE DELETE ON booking_audit BEGIN SELECT RAISE(ABORT,'IMMUTABLE_AUDIT'); END;
--> statement-breakpoint
CREATE TRIGGER workflow_staff_insert_revision AFTER INSERT ON workflow_staff BEGIN UPDATE colleges SET revision=revision+1 WHERE id=NEW.college_id; END;
--> statement-breakpoint
CREATE TRIGGER workflow_staff_update_revision AFTER UPDATE ON workflow_staff BEGIN UPDATE colleges SET revision=revision+1 WHERE id=NEW.college_id; END;
--> statement-breakpoint
CREATE TRIGGER workflow_staff_delete_revision AFTER DELETE ON workflow_staff BEGIN UPDATE colleges SET revision=revision+1 WHERE id=OLD.college_id; END;
--> statement-breakpoint
CREATE TRIGGER workflow_chain_update_revision AFTER UPDATE ON workflow_chains BEGIN UPDATE colleges SET revision=revision+1 WHERE id=NEW.college_id; END;
--> statement-breakpoint
CREATE TRIGGER workflow_chain_insert_revision AFTER INSERT ON workflow_chains BEGIN UPDATE colleges SET revision=revision+1 WHERE id=NEW.college_id; END;
