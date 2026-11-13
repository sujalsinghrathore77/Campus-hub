CREATE TRIGGER college_revision_guard BEFORE INSERT ON transaction_guards BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM colleges WHERE id=NEW.college_id AND revision=NEW.expected_revision) THEN RAISE(ABORT,'REVISION_CONFLICT') END;
 UPDATE colleges SET revision=revision+1 WHERE id=NEW.college_id;
END;
--> statement-breakpoint
CREATE TRIGGER booking_overlap_insert BEFORE INSERT ON booking_requests WHEN NEW.status='pending' BEGIN
 SELECT CASE WHEN NEW.start_minutes<0 OR NEW.end_minutes>1440 OR NEW.end_minutes<=NEW.start_minutes THEN RAISE(ABORT,'INVALID_TIME_RANGE') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM booking_requests b WHERE b.college_id=NEW.college_id AND b.venue_id=NEW.venue_id AND b.date=NEW.date AND b.status='pending' AND b.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now') AND NEW.start_minutes<b.end_minutes AND NEW.end_minutes>b.start_minutes) THEN RAISE(ABORT,'SLOT_CONFLICT') END;
END;
--> statement-breakpoint
CREATE TRIGGER registration_capacity_insert BEFORE INSERT ON registrations WHEN NEW.status='registered' BEGIN
 SELECT CASE WHEN (SELECT json_extract(data,'$.details.capacity') FROM events WHERE college_id=NEW.college_id AND id=NEW.event_id) IS NOT NULL AND (SELECT COUNT(*) FROM registrations WHERE college_id=NEW.college_id AND event_id=NEW.event_id AND status='registered') >= (SELECT json_extract(data,'$.details.capacity') FROM events WHERE college_id=NEW.college_id AND id=NEW.event_id) THEN RAISE(ABORT,'CAPACITY_CONFLICT') END;
END;
--> statement-breakpoint
CREATE TRIGGER registration_capacity_update BEFORE UPDATE OF status ON registrations WHEN NEW.status='registered' AND OLD.status!='registered' BEGIN
 SELECT CASE WHEN (SELECT json_extract(data,'$.details.capacity') FROM events WHERE college_id=NEW.college_id AND id=NEW.event_id) IS NOT NULL AND (SELECT COUNT(*) FROM registrations WHERE college_id=NEW.college_id AND event_id=NEW.event_id AND status='registered') >= (SELECT json_extract(data,'$.details.capacity') FROM events WHERE college_id=NEW.college_id AND id=NEW.event_id) THEN RAISE(ABORT,'CAPACITY_CONFLICT') END;
END;
--> statement-breakpoint
CREATE TRIGGER lead_role_insert BEFORE INSERT ON club_memberships WHEN NEW.role NOT IN ('lead','member') BEGIN SELECT RAISE(ABORT,'INVALID_ROLE'); END;
--> statement-breakpoint
CREATE TRIGGER registration_status_insert BEFORE INSERT ON registrations WHEN NEW.status NOT IN ('registered','waitlisted','cancelled','event-cancelled') BEGIN SELECT RAISE(ABORT,'INVALID_STATUS'); END;
--> statement-breakpoint
CREATE TRIGGER registration_status_update BEFORE UPDATE OF status ON registrations WHEN NEW.status NOT IN ('registered','waitlisted','cancelled','event-cancelled') BEGIN SELECT RAISE(ABORT,'INVALID_STATUS'); END;
