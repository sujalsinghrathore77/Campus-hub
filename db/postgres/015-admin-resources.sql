CREATE TABLE admin_resources (
 college_id TEXT NOT NULL, venue_id TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0,
 minimum_minutes INTEGER NOT NULL DEFAULT 30, maximum_minutes INTEGER NOT NULL DEFAULT 660,
 advance_minutes INTEGER NOT NULL DEFAULT 0, updated_by TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(college_id,venue_id), FOREIGN KEY(college_id,venue_id) REFERENCES venue_resources(college_id,id)
);
CREATE TABLE admin_college_profile (
 college_id TEXT PRIMARY KEY REFERENCES colleges(id), data TEXT NOT NULL,
 updated_by TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX admin_audit_filters ON administration_audit(college_id,operation,actor_id,subject_id,id);
CREATE OR REPLACE FUNCTION admin_resource_names() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 PERFORM 1 FROM colleges WHERE id=NEW.college_id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM venue_resources WHERE college_id=NEW.college_id AND id<>NEW.id AND lower(trim(name))=lower(trim(NEW.name))) THEN RAISE EXCEPTION 'DUPLICATE_RESOURCE';END IF; RETURN NEW;END $$;
CREATE TRIGGER admin_resource_names BEFORE INSERT OR UPDATE OF name ON venue_resources FOR EACH ROW EXECUTE FUNCTION admin_resource_names();
CREATE OR REPLACE FUNCTION admin_archived_resource() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NEW.status IN ('pending','confirmed') AND EXISTS(SELECT 1 FROM admin_resources WHERE college_id=NEW.college_id AND venue_id=NEW.venue_id AND archived=1) THEN RAISE EXCEPTION 'RESOURCE_ARCHIVED';END IF; RETURN NEW;END $$;
CREATE TRIGGER admin_archived_resource BEFORE INSERT ON booking_requests FOR EACH ROW EXECUTE FUNCTION admin_archived_resource();
CREATE OR REPLACE FUNCTION block_checks() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 PERFORM 1 FROM venue_resources WHERE college_id=NEW.college_id AND id=NEW.venue_id FOR UPDATE;
 IF NEW.start_minutes<0 OR NEW.end_minutes>1440 OR NEW.end_minutes<=NEW.start_minutes THEN RAISE EXCEPTION 'INVALID_TIME_RANGE';END IF;
 IF EXISTS(SELECT 1 FROM booking_requests b WHERE b.college_id=NEW.college_id AND b.venue_id=NEW.venue_id AND b.date=NEW.date AND b.status IN('pending','confirmed') AND NEW.start_minutes<b.end_minutes AND NEW.end_minutes>b.start_minutes AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements_text(COALESCE(NEW.data::jsonb->'kept','[]'::jsonb)) k(value) WHERE k.value=b.id)) OR EXISTS(SELECT 1 FROM resource_blocks b WHERE b.college_id=NEW.college_id AND b.id<>NEW.id AND b.venue_id=NEW.venue_id AND b.date=NEW.date AND NEW.start_minutes<b.end_minutes AND NEW.end_minutes>b.start_minutes) THEN RAISE EXCEPTION 'SLOT_CONFLICT';END IF;RETURN NEW;END $$;
CREATE OR REPLACE FUNCTION booking_checks() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NEW.status NOT IN('pending','confirmed','declined','expired','cancelled','overridden') THEN RAISE EXCEPTION 'INVALID_BOOKING_STATUS';END IF;
 IF TG_OP='UPDATE' THEN
 IF (OLD.status IN('declined','expired','cancelled','overridden') AND NEW.status IN('pending','confirmed')) OR (OLD.status='confirmed' AND NEW.status='pending') THEN RAISE EXCEPTION 'TERMINAL_BOOKING';END IF;
 IF EXISTS(SELECT 1 FROM events WHERE college_id=OLD.college_id AND data::jsonb#>>'{details,linkedBookingId}'=OLD.id) AND (NEW.venue_id,NEW.date,NEW.start_minutes,NEW.end_minutes,NEW.data::jsonb->>'clubId') IS DISTINCT FROM (OLD.venue_id,OLD.date,OLD.start_minutes,OLD.end_minutes,OLD.data::jsonb->>'clubId') THEN RAISE EXCEPTION 'NEW_BOOKING_REQUIRED';END IF;END IF;
 PERFORM 1 FROM venue_resources WHERE college_id=NEW.college_id AND id=NEW.venue_id FOR UPDATE;
 IF NEW.status IN('pending','confirmed') AND EXISTS(SELECT 1 FROM resource_blocks b WHERE b.college_id=NEW.college_id AND b.venue_id=NEW.venue_id AND b.date=NEW.date AND NEW.start_minutes<b.end_minutes AND NEW.end_minutes>b.start_minutes AND NOT (TG_OP='UPDATE' AND NEW.venue_id=OLD.venue_id AND NEW.date=OLD.date AND NEW.start_minutes=OLD.start_minutes AND NEW.end_minutes=OLD.end_minutes AND EXISTS(SELECT 1 FROM jsonb_array_elements_text(COALESCE(b.data::jsonb->'kept','[]'::jsonb)) k(value) WHERE k.value=OLD.id))) THEN RAISE EXCEPTION 'SLOT_CONFLICT';END IF;RETURN NEW;END $$;

CREATE FUNCTION log_admin_chain() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.data::jsonb->>'action'='chain' THEN
 INSERT INTO administration_audit VALUES(NEW.college_id,'chain:'||NEW.id,NEW.actor_id,NEW.request_id,'chain',NEW.data::jsonb->>'reason',NEW.created_at,
 jsonb_build_object('before',(NEW.data::jsonb->>'previousState')::jsonb,'after',(NEW.data::jsonb->>'newState')::jsonb)::text);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER admin_chain_audit AFTER INSERT ON booking_audit FOR EACH ROW EXECUTE FUNCTION log_admin_chain();
