-- Expand: counters stay correct for both compatibility writers and native operations.
CREATE OR REPLACE FUNCTION registration_checks() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE e events; occupied integer; own integer; BEGIN
 SELECT * INTO e FROM events WHERE college_id=NEW.college_id AND id=NEW.event_id FOR UPDATE;
 IF NEW.status NOT IN('registered','waitlisted','cancelled','event-cancelled') THEN RAISE EXCEPTION 'INVALID_STATUS';END IF;
 IF NEW.status IN('registered','waitlisted') AND e.data::jsonb#>>'{details,linkedBookingId}' IS NOT NULL AND (e.data::jsonb#>>'{details,venueState}'='changed' OR NOT EXISTS(SELECT 1 FROM booking_requests b WHERE b.college_id=NEW.college_id AND b.id=e.data::jsonb#>>'{details,linkedBookingId}' AND b.status='confirmed')) THEN RAISE EXCEPTION 'EVENT_VENUE_CHANGED';END IF;
 INSERT INTO event_inventory(college_id,event_id,registered,next_order) SELECT NEW.college_id,NEW.event_id,count(*) FILTER(WHERE status='registered'),COALESCE(max(queue_order),0) FROM registrations WHERE college_id=NEW.college_id AND event_id=NEW.event_id ON CONFLICT DO NOTHING;
 SELECT registered INTO occupied FROM event_inventory WHERE college_id=NEW.college_id AND event_id=NEW.event_id;
 SELECT count(*) INTO own FROM registrations WHERE college_id=NEW.college_id AND id=NEW.id AND status='registered';
 IF NEW.status='registered' AND occupied-own+COALESCE((e.data::jsonb#>>'{details,seedRegistrationCount}')::int,0)>=COALESCE((e.data::jsonb#>>'{details,capacity}')::int,2147483647) THEN RAISE EXCEPTION 'CAPACITY_CONFLICT';END IF;RETURN NEW;END $$;
CREATE OR REPLACE FUNCTION registration_inventory() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 UPDATE event_inventory SET registered=registered+(CASE WHEN TG_OP<>'DELETE' AND NEW.status='registered' THEN 1 ELSE 0 END)-(CASE WHEN TG_OP<>'INSERT' AND OLD.status='registered' THEN 1 ELSE 0 END),next_order=GREATEST(next_order,COALESCE(NEW.queue_order,0)) WHERE college_id=COALESCE(NEW.college_id,OLD.college_id) AND event_id=COALESCE(NEW.event_id,OLD.event_id);RETURN COALESCE(NEW,OLD);END $$;
CREATE TRIGGER registration_inventory AFTER INSERT OR UPDATE OR DELETE ON registrations FOR EACH ROW EXECUTE FUNCTION registration_inventory();
CREATE SEQUENCE audience_versions;
CREATE TABLE registration_audience(id bigserial PRIMARY KEY,college_id text NOT NULL,event_id text NOT NULL,user_id text NOT NULL,joined bigint NOT NULL DEFAULT nextval('audience_versions'),departed bigint,FOREIGN KEY(college_id,event_id) REFERENCES events(college_id,id),FOREIGN KEY(college_id,user_id) REFERENCES college_memberships(college_id,user_id));
CREATE UNIQUE INDEX audience_active ON registration_audience(college_id,event_id,user_id) WHERE departed IS NULL;
CREATE INDEX audience_batch ON registration_audience(college_id,event_id,id);
INSERT INTO registration_audience(college_id,event_id,user_id) SELECT college_id,event_id,user_id FROM registrations WHERE status IN('registered','waitlisted');
CREATE OR REPLACE FUNCTION audience_change() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP<>'INSERT' AND OLD.status IN('registered','waitlisted') AND (TG_OP='DELETE' OR NEW.status NOT IN('registered','waitlisted')) THEN UPDATE registration_audience SET departed=nextval('audience_versions') WHERE college_id=OLD.college_id AND event_id=OLD.event_id AND user_id=OLD.user_id AND departed IS NULL; END IF;
 IF TG_OP<>'DELETE' AND NEW.status IN('registered','waitlisted') AND (TG_OP='INSERT' OR OLD.status NOT IN('registered','waitlisted')) THEN INSERT INTO registration_audience(college_id,event_id,user_id) VALUES(NEW.college_id,NEW.event_id,NEW.user_id) ON CONFLICT DO NOTHING; END IF;RETURN COALESCE(NEW,OLD);END $$;
CREATE TRIGGER audience_change AFTER INSERT OR UPDATE OR DELETE ON registrations FOR EACH ROW EXECUTE FUNCTION audience_change();
ALTER TABLE notification_outbox ADD COLUMN audience_cutoff bigint NOT NULL DEFAULT nextval('audience_versions');
ALTER TABLE notification_outbox ADD COLUMN lead_ids text[] NOT NULL DEFAULT '{}';
CREATE OR REPLACE FUNCTION freeze_notice_leads() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 SELECT COALESCE(array_agg(user_id),'{}') INTO NEW.lead_ids FROM club_memberships m JOIN events e ON e.college_id=m.college_id AND e.club_id=m.club_id WHERE e.college_id=NEW.college_id AND e.id=NEW.event_id AND m.role='lead';RETURN NEW;END $$;
CREATE TRIGGER freeze_notice_leads BEFORE INSERT ON notification_outbox FOR EACH ROW EXECUTE FUNCTION freeze_notice_leads();
CREATE INDEX bookings_club_keyset ON booking_requests(college_id,(data::jsonb->>'clubId'),id);
CREATE INDEX bookings_department_keyset ON booking_requests(college_id,(data::jsonb->>'department'),id);
CREATE INDEX linked_event_lookup ON events(college_id,(data::jsonb#>>'{details,linkedBookingId}'));
