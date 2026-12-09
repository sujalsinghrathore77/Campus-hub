-- Expand-only compatibility schema. Original JSON bytes remain text.
SELECT pg_advisory_xact_lock(hashtext('campus-extension-install'));
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;
CREATE TABLE IF NOT EXISTS poster_assets (
	college_id text NOT NULL,
	id text NOT NULL,
	club_id text NOT NULL,
	user_id text NOT NULL,
	object_key text NOT NULL,
	mime text NOT NULL,
	width integer NOT NULL,
	height integer NOT NULL,
	size integer NOT NULL,
	created_at text NOT NULL,
	status text DEFAULT 'uploaded' NOT NULL,
	PRIMARY KEY(college_id, id)
);
CREATE INDEX IF NOT EXISTS asset_cleanup ON poster_assets (college_id,status,created_at);
CREATE TABLE IF NOT EXISTS audit_records (
	id text PRIMARY KEY NOT NULL,
	college_id text NOT NULL,
	user_id text NOT NULL,
	operation text NOT NULL,
	request_id text NOT NULL,
	created_at text NOT NULL
);
CREATE INDEX IF NOT EXISTS audit_trace ON audit_records (college_id,request_id,created_at);
CREATE TABLE IF NOT EXISTS booking_requests (
	college_id text NOT NULL,
	id text NOT NULL,
	user_id text NOT NULL,
	venue_id text NOT NULL,
	date text NOT NULL,
	start_minutes integer NOT NULL,
	end_minutes integer NOT NULL,
	status text DEFAULT 'pending' NOT NULL,
	expires_at text NOT NULL,
	data text NOT NULL,
	PRIMARY KEY(college_id, id)
);
CREATE INDEX IF NOT EXISTS booking_availability ON booking_requests (college_id,venue_id,date,status,expires_at,start_minutes,end_minutes);
CREATE TABLE IF NOT EXISTS club_memberships (
	college_id text NOT NULL,
	id text NOT NULL,
	club_id text NOT NULL,
	user_id text NOT NULL,
	role text NOT NULL,
	PRIMARY KEY(college_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS club_user_unique ON club_memberships (college_id,club_id,user_id);
CREATE TABLE IF NOT EXISTS clubs (
	college_id text NOT NULL,
	id text NOT NULL,
	name text NOT NULL,
	initials text NOT NULL,
	verified integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(college_id, id)
);
CREATE TABLE IF NOT EXISTS college_memberships (
	college_id text NOT NULL,
	user_id text NOT NULL,
	year integer DEFAULT 0 NOT NULL,
	active integer DEFAULT 1 NOT NULL,
	PRIMARY KEY(college_id, user_id)
);
CREATE TABLE IF NOT EXISTS colleges (
	id text PRIMARY KEY NOT NULL,
	name text NOT NULL,
	pilot integer DEFAULT 1 NOT NULL,
	revision integer DEFAULT 0 NOT NULL
);
CREATE TABLE IF NOT EXISTS company_opt_ins (
	college_id text NOT NULL,
	id text NOT NULL,
	created_at text NOT NULL,
	data text NOT NULL,
	event_id text NOT NULL,
	user_id text NOT NULL,
	PRIMARY KEY(college_id, id)
);
CREATE INDEX IF NOT EXISTS company_opt_ins_event_page ON company_opt_ins (college_id,event_id,created_at,id);
CREATE INDEX IF NOT EXISTS company_opt_ins_user_page ON company_opt_ins (college_id,user_id,created_at,id);
CREATE UNIQUE INDEX IF NOT EXISTS company_opt_ins_one_per_user ON company_opt_ins (college_id,event_id,user_id);
CREATE TABLE IF NOT EXISTS connection_requests (
	college_id text NOT NULL,
	id text NOT NULL,
	created_at text NOT NULL,
	data text NOT NULL,
	event_id text NOT NULL,
	from_user_id text NOT NULL,
	to_user_id text NOT NULL,
	PRIMARY KEY(college_id, id)
);
CREATE INDEX IF NOT EXISTS connection_requests_event_page ON connection_requests (college_id,event_id,created_at,id);
CREATE UNIQUE INDEX IF NOT EXISTS connection_pair_unique ON connection_requests (college_id,event_id,from_user_id,to_user_id);
CREATE TABLE IF NOT EXISTS college_domains (
	college_id text NOT NULL,
	domain text NOT NULL,
	PRIMARY KEY(college_id, domain)
);
CREATE UNIQUE INDEX IF NOT EXISTS college_domain_unique ON college_domains (domain);
CREATE TABLE IF NOT EXISTS event_updates (
	college_id text NOT NULL,
	id text NOT NULL,
	created_at text NOT NULL,
	data text NOT NULL,
	event_id text NOT NULL,
	club_id text NOT NULL,
	PRIMARY KEY(college_id, id)
);
CREATE INDEX IF NOT EXISTS event_updates_event_page ON event_updates (college_id,event_id,created_at,id);
CREATE TABLE IF NOT EXISTS events (
	college_id text NOT NULL,
	id text NOT NULL,
	club_id text NOT NULL,
	author_id text NOT NULL,
	status text NOT NULL,
	created_at text NOT NULL,
	data text NOT NULL,
	PRIMARY KEY(college_id, id)
);
CREATE INDEX IF NOT EXISTS event_feed ON events (college_id,status,created_at,id);
CREATE TABLE IF NOT EXISTS follows (
	college_id text NOT NULL,
	id text NOT NULL,
	created_at text NOT NULL,
	data text NOT NULL,
	user_id text NOT NULL,
	club_id text NOT NULL,
	PRIMARY KEY(college_id, id)
);
CREATE INDEX IF NOT EXISTS follows_user_page ON follows (college_id,user_id,created_at,id);
CREATE UNIQUE INDEX IF NOT EXISTS follow_one_per_user ON follows (college_id,club_id,user_id);
CREATE TABLE IF NOT EXISTS transaction_guards (
	id text PRIMARY KEY NOT NULL,
	college_id text NOT NULL,
	expected_revision integer NOT NULL
);
CREATE TABLE IF NOT EXISTS interests (
	college_id text NOT NULL,
	id text NOT NULL,
	created_at text NOT NULL,
	data text NOT NULL,
	event_id text NOT NULL,
	user_id text NOT NULL,
	PRIMARY KEY(college_id, id)
);
CREATE INDEX IF NOT EXISTS interests_event_page ON interests (college_id,event_id,created_at,id);
CREATE INDEX IF NOT EXISTS interests_user_page ON interests (college_id,user_id,created_at,id);
CREATE UNIQUE INDEX IF NOT EXISTS interests_one_per_user ON interests (college_id,event_id,user_id);
CREATE TABLE IF NOT EXISTS invitations (
	college_id text NOT NULL,
	email text NOT NULL,
	year integer DEFAULT 0 NOT NULL,
	expires_at text,
	PRIMARY KEY(college_id, email)
);
CREATE TABLE IF NOT EXISTS moderation_reports (
	college_id text NOT NULL,
	id text NOT NULL,
	created_at text NOT NULL,
	data text NOT NULL,
	user_id text NOT NULL,
	question_id text NOT NULL,
	PRIMARY KEY(college_id, id)
);
CREATE INDEX IF NOT EXISTS moderation_reports_user_page ON moderation_reports (college_id,user_id,created_at,id);
CREATE TABLE IF NOT EXISTS mutations (
	college_id text NOT NULL,
	user_id text NOT NULL,
	id text NOT NULL,
	fingerprint text NOT NULL,
	result text NOT NULL,
	created_at text NOT NULL,
	PRIMARY KEY(college_id, user_id, id)
);
CREATE TABLE IF NOT EXISTS notifications (
	college_id text NOT NULL,
	id text NOT NULL,
	created_at text NOT NULL,
	data text NOT NULL,
	event_id text NOT NULL,
	user_id text NOT NULL,
	PRIMARY KEY(college_id, id)
);
CREATE INDEX IF NOT EXISTS notifications_event_page ON notifications (college_id,event_id,created_at,id);
CREATE INDEX IF NOT EXISTS notifications_user_page ON notifications (college_id,user_id,created_at,id);
CREATE TABLE IF NOT EXISTS questions (
	college_id text NOT NULL,
	id text NOT NULL,
	created_at text NOT NULL,
	data text NOT NULL,
	event_id text NOT NULL,
	user_id text NOT NULL,
	PRIMARY KEY(college_id, id)
);
CREATE INDEX IF NOT EXISTS questions_event_page ON questions (college_id,event_id,created_at,id);
CREATE INDEX IF NOT EXISTS questions_user_page ON questions (college_id,user_id,created_at,id);
CREATE TABLE IF NOT EXISTS registrations (
	college_id text NOT NULL,
	id text NOT NULL,
	created_at text NOT NULL,
	data text NOT NULL,
	event_id text NOT NULL,
	user_id text NOT NULL,
	queue_order integer NOT NULL,
	status text NOT NULL,
	PRIMARY KEY(college_id, id)
);
CREATE INDEX IF NOT EXISTS registrations_event_page ON registrations (college_id,event_id,created_at,id);
CREATE INDEX IF NOT EXISTS registrations_user_page ON registrations (college_id,user_id,created_at,id);
CREATE UNIQUE INDEX IF NOT EXISTS registrations_one_per_user ON registrations (college_id,event_id,user_id);
CREATE TABLE IF NOT EXISTS saved_events (
	college_id text NOT NULL,
	id text NOT NULL,
	created_at text NOT NULL,
	data text NOT NULL,
	event_id text NOT NULL,
	user_id text NOT NULL,
	PRIMARY KEY(college_id, id)
);
CREATE INDEX IF NOT EXISTS saved_events_event_page ON saved_events (college_id,event_id,created_at,id);
CREATE INDEX IF NOT EXISTS saved_events_user_page ON saved_events (college_id,user_id,created_at,id);
CREATE UNIQUE INDEX IF NOT EXISTS saved_events_one_per_user ON saved_events (college_id,event_id,user_id);
CREATE TABLE IF NOT EXISTS user_blocks (
	college_id text NOT NULL,
	id text NOT NULL,
	created_at text NOT NULL,
	data text NOT NULL,
	user_id text NOT NULL,
	blocked_user_id text NOT NULL,
	PRIMARY KEY(college_id, id)
);
CREATE INDEX IF NOT EXISTS user_blocks_user_page ON user_blocks (college_id,user_id,created_at,id);
CREATE TABLE IF NOT EXISTS users (
	id text PRIMARY KEY NOT NULL,
	email text NOT NULL,
	name text NOT NULL,
	created_at text NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users (email);
CREATE TABLE IF NOT EXISTS venue_resources (
	college_id text NOT NULL,
	id text NOT NULL,
	name text NOT NULL,
	data text NOT NULL,
	opens_minutes integer NOT NULL,
	closes_minutes integer NOT NULL,
	increment_minutes integer NOT NULL,
	approval_chain text NOT NULL,
	PRIMARY KEY(college_id, id)
);
CREATE TABLE IF NOT EXISTS volunteer_applications (
	college_id text NOT NULL,
	id text NOT NULL,
	created_at text NOT NULL,
	data text NOT NULL,
	event_id text NOT NULL,
	user_id text NOT NULL,
	PRIMARY KEY(college_id, id)
);
CREATE INDEX IF NOT EXISTS volunteer_applications_event_page ON volunteer_applications (college_id,event_id,created_at,id);
CREATE INDEX IF NOT EXISTS volunteer_applications_user_page ON volunteer_applications (college_id,user_id,created_at,id);
CREATE UNIQUE INDEX IF NOT EXISTS volunteer_applications_one_per_user ON volunteer_applications (college_id,event_id,user_id);
CREATE TABLE IF NOT EXISTS booking_audit (
	college_id text NOT NULL,
	id text NOT NULL,
	actor_id text NOT NULL,
	request_id text NOT NULL,
	created_at text NOT NULL,
	data text NOT NULL,
	PRIMARY KEY(college_id, id)
);
CREATE TABLE IF NOT EXISTS booking_notices (
	college_id text NOT NULL,
	id text NOT NULL,
	club_id text NOT NULL,
	request_id text NOT NULL,
	created_at text NOT NULL,
	data text NOT NULL,
	PRIMARY KEY(college_id, id)
);
CREATE TABLE IF NOT EXISTS resource_blocks (
	college_id text NOT NULL,
	id text NOT NULL,
	venue_id text NOT NULL,
	date text NOT NULL,
	start_minutes integer NOT NULL,
	end_minutes integer NOT NULL,
	data text NOT NULL,
	PRIMARY KEY(college_id, id)
);
CREATE TABLE IF NOT EXISTS workflow_chains (
	college_id text NOT NULL,
	venue_id text NOT NULL,
	version integer NOT NULL,
	steps text NOT NULL,
	PRIMARY KEY(college_id, venue_id)
);
CREATE TABLE IF NOT EXISTS workflow_staff (
	college_id text NOT NULL,
	user_id text NOT NULL,
	role text NOT NULL,
	departments text NOT NULL,
	venues text NOT NULL,
	clubs text NOT NULL,
	PRIMARY KEY(college_id, user_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS event_booking_unique ON events(college_id,((data::jsonb)#>>'{details,linkedBookingId}')) WHERE (data::jsonb)#>>'{details,linkedBookingId}' IS NOT NULL;
CREATE TABLE IF NOT EXISTS maintenance_runs (
	college_id text NOT NULL,
	id text PRIMARY KEY NOT NULL,
	actor_id text NOT NULL,
	ran_at text NOT NULL,
	data text NOT NULL
);
ALTER TABLE poster_assets ADD FOREIGN KEY (college_id,club_id) REFERENCES clubs(college_id,id) ON UPDATE no action ON DELETE no action;
ALTER TABLE poster_assets ADD FOREIGN KEY (college_id,user_id) REFERENCES college_memberships(college_id,user_id) ON UPDATE no action ON DELETE no action;
ALTER TABLE audit_records ADD FOREIGN KEY (college_id) REFERENCES colleges(id) ON UPDATE no action ON DELETE no action;
ALTER TABLE booking_requests ADD FOREIGN KEY (college_id,user_id) REFERENCES college_memberships(college_id,user_id) ON UPDATE no action ON DELETE no action;
ALTER TABLE booking_requests ADD FOREIGN KEY (college_id,venue_id) REFERENCES venue_resources(college_id,id) ON UPDATE no action ON DELETE no action;
ALTER TABLE club_memberships ADD FOREIGN KEY (college_id,club_id) REFERENCES clubs(college_id,id) ON UPDATE no action ON DELETE no action;
ALTER TABLE club_memberships ADD FOREIGN KEY (college_id,user_id) REFERENCES college_memberships(college_id,user_id) ON UPDATE no action ON DELETE no action;
ALTER TABLE clubs ADD FOREIGN KEY (college_id) REFERENCES colleges(id) ON UPDATE no action ON DELETE no action;
ALTER TABLE college_memberships ADD FOREIGN KEY (college_id) REFERENCES colleges(id) ON UPDATE no action ON DELETE no action;
ALTER TABLE college_memberships ADD FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE no action ON DELETE no action;
ALTER TABLE company_opt_ins ADD FOREIGN KEY (college_id,event_id) REFERENCES events(college_id,id) ON UPDATE no action ON DELETE no action;
ALTER TABLE company_opt_ins ADD FOREIGN KEY (college_id,user_id) REFERENCES college_memberships(college_id,user_id) ON UPDATE no action ON DELETE no action;
ALTER TABLE connection_requests ADD FOREIGN KEY (college_id,event_id) REFERENCES events(college_id,id) ON UPDATE no action ON DELETE no action;
ALTER TABLE connection_requests ADD FOREIGN KEY (college_id,from_user_id) REFERENCES college_memberships(college_id,user_id) ON UPDATE no action ON DELETE no action;
ALTER TABLE connection_requests ADD FOREIGN KEY (college_id,to_user_id) REFERENCES college_memberships(college_id,user_id) ON UPDATE no action ON DELETE no action;
ALTER TABLE college_domains ADD FOREIGN KEY (college_id) REFERENCES colleges(id) ON UPDATE no action ON DELETE no action;
ALTER TABLE event_updates ADD FOREIGN KEY (college_id,event_id) REFERENCES events(college_id,id) ON UPDATE no action ON DELETE no action;
ALTER TABLE event_updates ADD FOREIGN KEY (college_id,club_id) REFERENCES clubs(college_id,id) ON UPDATE no action ON DELETE no action;
ALTER TABLE events ADD FOREIGN KEY (college_id,club_id) REFERENCES clubs(college_id,id) ON UPDATE no action ON DELETE no action;
ALTER TABLE events ADD FOREIGN KEY (college_id,author_id) REFERENCES college_memberships(college_id,user_id) ON UPDATE no action ON DELETE no action;
ALTER TABLE follows ADD FOREIGN KEY (college_id,user_id) REFERENCES college_memberships(college_id,user_id) ON UPDATE no action ON DELETE no action;
ALTER TABLE follows ADD FOREIGN KEY (college_id,club_id) REFERENCES clubs(college_id,id) ON UPDATE no action ON DELETE no action;
ALTER TABLE transaction_guards ADD FOREIGN KEY (college_id) REFERENCES colleges(id) ON UPDATE no action ON DELETE no action;
ALTER TABLE interests ADD FOREIGN KEY (college_id,event_id) REFERENCES events(college_id,id) ON UPDATE no action ON DELETE no action;
ALTER TABLE interests ADD FOREIGN KEY (college_id,user_id) REFERENCES college_memberships(college_id,user_id) ON UPDATE no action ON DELETE no action;
ALTER TABLE invitations ADD FOREIGN KEY (college_id) REFERENCES colleges(id) ON UPDATE no action ON DELETE no action;
ALTER TABLE moderation_reports ADD FOREIGN KEY (college_id,user_id) REFERENCES college_memberships(college_id,user_id) ON UPDATE no action ON DELETE no action;
ALTER TABLE moderation_reports ADD FOREIGN KEY (college_id,question_id) REFERENCES questions(college_id,id) ON UPDATE no action ON DELETE no action;
ALTER TABLE mutations ADD FOREIGN KEY (college_id,user_id) REFERENCES college_memberships(college_id,user_id) ON UPDATE no action ON DELETE no action;
ALTER TABLE notifications ADD FOREIGN KEY (college_id,event_id) REFERENCES events(college_id,id) ON UPDATE no action ON DELETE no action;
ALTER TABLE notifications ADD FOREIGN KEY (college_id,user_id) REFERENCES college_memberships(college_id,user_id) ON UPDATE no action ON DELETE no action;
ALTER TABLE questions ADD FOREIGN KEY (college_id,event_id) REFERENCES events(college_id,id) ON UPDATE no action ON DELETE no action;
ALTER TABLE questions ADD FOREIGN KEY (college_id,user_id) REFERENCES college_memberships(college_id,user_id) ON UPDATE no action ON DELETE no action;
ALTER TABLE registrations ADD FOREIGN KEY (college_id,event_id) REFERENCES events(college_id,id) ON UPDATE no action ON DELETE no action;
ALTER TABLE registrations ADD FOREIGN KEY (college_id,user_id) REFERENCES college_memberships(college_id,user_id) ON UPDATE no action ON DELETE no action;
ALTER TABLE saved_events ADD FOREIGN KEY (college_id,event_id) REFERENCES events(college_id,id) ON UPDATE no action ON DELETE no action;
ALTER TABLE saved_events ADD FOREIGN KEY (college_id,user_id) REFERENCES college_memberships(college_id,user_id) ON UPDATE no action ON DELETE no action;
ALTER TABLE user_blocks ADD FOREIGN KEY (college_id,user_id) REFERENCES college_memberships(college_id,user_id) ON UPDATE no action ON DELETE no action;
ALTER TABLE user_blocks ADD FOREIGN KEY (college_id,blocked_user_id) REFERENCES college_memberships(college_id,user_id) ON UPDATE no action ON DELETE no action;
ALTER TABLE venue_resources ADD FOREIGN KEY (college_id) REFERENCES colleges(id) ON UPDATE no action ON DELETE no action;
ALTER TABLE volunteer_applications ADD FOREIGN KEY (college_id,event_id) REFERENCES events(college_id,id) ON UPDATE no action ON DELETE no action;
ALTER TABLE volunteer_applications ADD FOREIGN KEY (college_id,user_id) REFERENCES college_memberships(college_id,user_id) ON UPDATE no action ON DELETE no action;
ALTER TABLE booking_audit ADD FOREIGN KEY (college_id) REFERENCES colleges(id) ON UPDATE no action ON DELETE no action;
ALTER TABLE booking_notices ADD FOREIGN KEY (college_id) REFERENCES colleges(id) ON UPDATE no action ON DELETE no action;
ALTER TABLE resource_blocks ADD FOREIGN KEY (college_id,venue_id) REFERENCES venue_resources(college_id,id) ON UPDATE no action ON DELETE no action;
ALTER TABLE workflow_chains ADD FOREIGN KEY (college_id,venue_id) REFERENCES venue_resources(college_id,id) ON UPDATE no action ON DELETE no action;
ALTER TABLE workflow_staff ADD FOREIGN KEY (college_id,user_id) REFERENCES college_memberships(college_id,user_id) ON UPDATE no action ON DELETE no action;
ALTER TABLE maintenance_runs ADD FOREIGN KEY (college_id) REFERENCES colleges(id) ON UPDATE no action ON DELETE no action;
CREATE OR REPLACE FUNCTION revision_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 UPDATE colleges SET revision=revision+1 WHERE id=NEW.college_id AND revision=NEW.expected_revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'REVISION_CONFLICT'; END IF;RETURN NEW;END $$;
CREATE TRIGGER college_revision_guard BEFORE INSERT ON transaction_guards FOR EACH ROW EXECUTE FUNCTION revision_guard();
CREATE OR REPLACE FUNCTION membership_revision() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 UPDATE colleges SET revision=revision+1 WHERE id=COALESCE(NEW.college_id,OLD.college_id);RETURN COALESCE(NEW,OLD);END $$;
CREATE TRIGGER membership_revision AFTER INSERT OR UPDATE OR DELETE ON club_memberships FOR EACH ROW EXECUTE FUNCTION membership_revision();
CREATE TRIGGER staff_revision AFTER INSERT OR UPDATE OR DELETE ON workflow_staff FOR EACH ROW EXECUTE FUNCTION membership_revision();
CREATE TRIGGER chain_revision AFTER INSERT OR UPDATE OR DELETE ON workflow_chains FOR EACH ROW EXECUTE FUNCTION membership_revision();
-- A range exclusion cannot use now() in a partial predicate. Expired holds are
-- explicitly released transactionally by the indexed expiry job / slot submission.
ALTER TABLE booking_requests ADD CONSTRAINT booking_interval_valid CHECK(start_minutes>=0 AND end_minutes<=1440 AND end_minutes>start_minutes);
ALTER TABLE booking_requests ADD CONSTRAINT booking_no_overlap EXCLUDE USING gist
 (college_id WITH =,venue_id WITH =,date WITH =,int4range(start_minutes,end_minutes,'[)') WITH &&) WHERE(status IN ('pending','confirmed'));
CREATE OR REPLACE FUNCTION booking_checks() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NEW.status NOT IN('pending','confirmed','declined','expired','cancelled','overridden') THEN RAISE EXCEPTION 'INVALID_BOOKING_STATUS';END IF;
 IF TG_OP='UPDATE' THEN
 IF (OLD.status IN('declined','expired','cancelled','overridden') AND NEW.status IN('pending','confirmed')) OR (OLD.status='confirmed' AND NEW.status='pending') THEN RAISE EXCEPTION 'TERMINAL_BOOKING';END IF;
 IF EXISTS(SELECT 1 FROM events WHERE college_id=OLD.college_id AND data::jsonb#>>'{details,linkedBookingId}'=OLD.id) AND (NEW.venue_id,NEW.date,NEW.start_minutes,NEW.end_minutes,NEW.data::jsonb->>'clubId') IS DISTINCT FROM (OLD.venue_id,OLD.date,OLD.start_minutes,OLD.end_minutes,OLD.data::jsonb->>'clubId') THEN RAISE EXCEPTION 'NEW_BOOKING_REQUIRED';END IF;END IF;
 PERFORM 1 FROM venue_resources WHERE college_id=NEW.college_id AND id=NEW.venue_id FOR UPDATE;
 IF NEW.status IN('pending','confirmed') AND EXISTS(SELECT 1 FROM resource_blocks b WHERE b.college_id=NEW.college_id AND b.venue_id=NEW.venue_id AND b.date=NEW.date AND NEW.start_minutes<b.end_minutes AND NEW.end_minutes>b.start_minutes) THEN RAISE EXCEPTION 'SLOT_CONFLICT';END IF;RETURN NEW;END $$;
CREATE TRIGGER booking_checks BEFORE INSERT OR UPDATE ON booking_requests FOR EACH ROW EXECUTE FUNCTION booking_checks();
CREATE OR REPLACE FUNCTION block_checks() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 PERFORM 1 FROM venue_resources WHERE college_id=NEW.college_id AND id=NEW.venue_id FOR UPDATE;
 IF NEW.start_minutes<0 OR NEW.end_minutes>1440 OR NEW.end_minutes<=NEW.start_minutes THEN RAISE EXCEPTION 'INVALID_TIME_RANGE';END IF;
 IF EXISTS(SELECT 1 FROM booking_requests b WHERE b.college_id=NEW.college_id AND b.venue_id=NEW.venue_id AND b.date=NEW.date AND b.status IN('pending','confirmed') AND NEW.start_minutes<b.end_minutes AND NEW.end_minutes>b.start_minutes) OR EXISTS(SELECT 1 FROM resource_blocks b WHERE b.college_id=NEW.college_id AND b.id<>NEW.id AND b.venue_id=NEW.venue_id AND b.date=NEW.date AND NEW.start_minutes<b.end_minutes AND NEW.end_minutes>b.start_minutes) THEN RAISE EXCEPTION 'SLOT_CONFLICT';END IF;RETURN NEW;END $$;
CREATE TRIGGER block_checks BEFORE INSERT OR UPDATE ON resource_blocks FOR EACH ROW EXECUTE FUNCTION block_checks();
CREATE OR REPLACE FUNCTION event_checks() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE d jsonb:=NEW.data::jsonb->'details';BEGIN
 IF TG_OP='UPDATE' AND OLD.data::jsonb#>>'{details,linkedBookingId}' IS NOT NULL AND (d->>'linkedBookingId',NEW.club_id) IS DISTINCT FROM (OLD.data::jsonb#>>'{details,linkedBookingId}',OLD.club_id) THEN RAISE EXCEPTION 'EVENT_BOOKING_IMMUTABLE';END IF;
 IF d->>'linkedBookingId' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM booking_requests b JOIN venue_resources v USING(college_id) WHERE b.college_id=NEW.college_id AND b.id=d->>'linkedBookingId' AND v.id=b.venue_id AND b.data::jsonb->>'clubId'=NEW.club_id AND d->>'bookingId'=b.id AND d->>'venueMode'='booking' AND d->>'eventDate'=b.date AND d->>'startTime'=lpad((b.start_minutes/60)::text,2,'0')||':'||lpad((b.start_minutes%60)::text,2,'0') AND d->>'endTime'=lpad((b.end_minutes/60)::text,2,'0')||':'||lpad((b.end_minutes%60)::text,2,'0') AND (d->>'capacity')::int BETWEEN 1 AND (v.data::jsonb->>'capacity')::int AND (NEW.status<>'published' OR b.status='confirmed' OR d->>'venueState'='changed')) THEN RAISE EXCEPTION 'EVENT_BOOKING_INVALID';END IF;RETURN NEW;END $$;
CREATE TRIGGER event_checks BEFORE INSERT OR UPDATE ON events FOR EACH ROW EXECUTE FUNCTION event_checks();
CREATE OR REPLACE FUNCTION registration_checks() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE e events;BEGIN
 SELECT * INTO e FROM events WHERE college_id=NEW.college_id AND id=NEW.event_id FOR UPDATE;
 IF NEW.status NOT IN('registered','waitlisted','cancelled','event-cancelled') THEN RAISE EXCEPTION 'INVALID_STATUS';END IF;
 IF NEW.status IN('registered','waitlisted') AND e.data::jsonb#>>'{details,linkedBookingId}' IS NOT NULL AND (e.data::jsonb#>>'{details,venueState}'='changed' OR NOT EXISTS(SELECT 1 FROM booking_requests b WHERE b.college_id=NEW.college_id AND b.id=e.data::jsonb#>>'{details,linkedBookingId}' AND b.status='confirmed')) THEN RAISE EXCEPTION 'EVENT_VENUE_CHANGED';END IF;
 IF NEW.status='registered' AND (SELECT count(*) FROM registrations r WHERE r.college_id=NEW.college_id AND r.event_id=NEW.event_id AND r.status='registered' AND r.id<>NEW.id)>=COALESCE((e.data::jsonb#>>'{details,capacity}')::int,2147483647) THEN RAISE EXCEPTION 'CAPACITY_CONFLICT';END IF;RETURN NEW;END $$;
CREATE TRIGGER registration_checks BEFORE INSERT OR UPDATE ON registrations FOR EACH ROW EXECUTE FUNCTION registration_checks();
CREATE OR REPLACE FUNCTION immutable_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'IMMUTABLE_AUDIT';END $$;
CREATE TRIGGER immutable_booking_audit BEFORE UPDATE OR DELETE ON booking_audit FOR EACH ROW EXECUTE FUNCTION immutable_audit();
