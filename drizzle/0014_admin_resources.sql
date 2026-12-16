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
CREATE TRIGGER admin_venue_name_insert BEFORE INSERT ON venue_resources BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM venue_resources WHERE college_id=NEW.college_id AND id<>NEW.id AND lower(trim(name))=lower(trim(NEW.name))) THEN RAISE(ABORT,'DUPLICATE_RESOURCE') END;
END;
CREATE TRIGGER admin_venue_name_update BEFORE UPDATE OF name ON venue_resources BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM venue_resources WHERE college_id=NEW.college_id AND id<>NEW.id AND lower(trim(name))=lower(trim(NEW.name))) THEN RAISE(ABORT,'DUPLICATE_RESOURCE') END;
END;
CREATE TRIGGER admin_booking_resource_insert BEFORE INSERT ON booking_requests WHEN NEW.status IN ('pending','confirmed') BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM admin_resources WHERE college_id=NEW.college_id AND venue_id=NEW.venue_id AND archived=1) THEN RAISE(ABORT,'RESOURCE_ARCHIVED') END;
END;
DROP TRIGGER resource_block_insert;
CREATE TRIGGER resource_block_insert BEFORE INSERT ON resource_blocks BEGIN
 SELECT CASE WHEN NEW.end_minutes<=NEW.start_minutes OR NEW.start_minutes<0 OR NEW.end_minutes>1440 THEN RAISE(ABORT,'INVALID_TIME_RANGE') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM booking_requests b WHERE b.college_id=NEW.college_id AND b.venue_id=NEW.venue_id AND b.date=NEW.date AND (b.status='confirmed' OR (b.status='pending' AND b.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now'))) AND NEW.start_minutes<b.end_minutes AND NEW.end_minutes>b.start_minutes AND NOT EXISTS(SELECT 1 FROM json_each(NEW.data,'$.kept') k WHERE k.value=b.id)) OR EXISTS(SELECT 1 FROM resource_blocks b WHERE b.college_id=NEW.college_id AND b.venue_id=NEW.venue_id AND b.date=NEW.date AND NEW.start_minutes<b.end_minutes AND NEW.end_minutes>b.start_minutes) THEN RAISE(ABORT,'SLOT_CONFLICT') END;
END;

DROP TRIGGER resource_block_update;
CREATE TRIGGER resource_block_update BEFORE UPDATE ON resource_blocks BEGIN
 SELECT CASE WHEN NEW.end_minutes<=NEW.start_minutes OR NEW.start_minutes<0 OR NEW.end_minutes>1440 THEN RAISE(ABORT,'INVALID_TIME_RANGE') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM booking_requests b WHERE b.college_id=NEW.college_id AND b.venue_id=NEW.venue_id AND b.date=NEW.date AND (b.status='confirmed' OR (b.status='pending' AND b.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now'))) AND NEW.start_minutes<b.end_minutes AND NEW.end_minutes>b.start_minutes AND NOT EXISTS(SELECT 1 FROM json_each(NEW.data,'$.kept') k WHERE k.value=b.id)) OR EXISTS(SELECT 1 FROM resource_blocks b WHERE b.college_id=NEW.college_id AND b.id!=NEW.id AND b.venue_id=NEW.venue_id AND b.date=NEW.date AND NEW.start_minutes<b.end_minutes AND NEW.end_minutes>b.start_minutes) THEN RAISE(ABORT,'SLOT_CONFLICT') END;
END;

DROP TRIGGER booking_overlap_update;
CREATE TRIGGER booking_overlap_update BEFORE UPDATE ON booking_requests BEGIN
 SELECT CASE WHEN NEW.status NOT IN ('pending','confirmed','declined','expired','cancelled','overridden') THEN RAISE(ABORT,'INVALID_BOOKING_STATUS') END;
 SELECT CASE WHEN typeof(NEW.start_minutes)!='integer' OR typeof(NEW.end_minutes)!='integer' OR NEW.start_minutes<0 OR NEW.end_minutes>1440 OR NEW.end_minutes<=NEW.start_minutes THEN RAISE(ABORT,'INVALID_TIME_RANGE') END;
 SELECT CASE WHEN (OLD.status IN ('declined','expired','cancelled','overridden') AND NEW.status IN ('pending','confirmed')) OR (OLD.status='confirmed' AND NEW.status='pending') THEN RAISE(ABORT,'TERMINAL_BOOKING') END;
 SELECT CASE WHEN NEW.status IN ('pending','confirmed') AND (NEW.status='confirmed' OR NEW.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')) AND (EXISTS(SELECT 1 FROM booking_requests b WHERE b.college_id=NEW.college_id AND b.id!=NEW.id AND b.venue_id=NEW.venue_id AND b.date=NEW.date AND (b.status='confirmed' OR (b.status='pending' AND b.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now'))) AND NEW.start_minutes<b.end_minutes AND NEW.end_minutes>b.start_minutes) OR EXISTS(SELECT 1 FROM resource_blocks b WHERE b.college_id=NEW.college_id AND b.venue_id=NEW.venue_id AND b.date=NEW.date AND NEW.start_minutes<b.end_minutes AND NEW.end_minutes>b.start_minutes AND NOT (NEW.venue_id=OLD.venue_id AND NEW.date=OLD.date AND NEW.start_minutes=OLD.start_minutes AND NEW.end_minutes=OLD.end_minutes AND EXISTS(SELECT 1 FROM json_each(b.data,'$.kept') k WHERE k.value=OLD.id)))) THEN RAISE(ABORT,'SLOT_CONFLICT') END;
END;

CREATE TRIGGER admin_chain_audit AFTER INSERT ON booking_audit
WHEN json_extract(NEW.data,'$.action')='chain' BEGIN
 INSERT INTO administration_audit VALUES(NEW.college_id,'chain:'||NEW.id,NEW.actor_id,NEW.request_id,'chain',json_extract(NEW.data,'$.reason'),NEW.created_at,
 json_object('before',json(json_extract(NEW.data,'$.previousState')),'after',json(json_extract(NEW.data,'$.newState'))));
END;
