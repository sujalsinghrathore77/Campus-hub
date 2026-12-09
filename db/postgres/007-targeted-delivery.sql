CREATE TABLE delivery_clock(id bigserial PRIMARY KEY);
CREATE TABLE delivery_audience(id bigserial PRIMARY KEY,college_id text NOT NULL,scope_kind text NOT NULL,scope_id text NOT NULL,user_id text NOT NULL,status text NOT NULL,joined bigint NOT NULL,departed bigint);
CREATE UNIQUE INDEX delivery_active ON delivery_audience(college_id,scope_kind,scope_id,user_id) WHERE departed IS NULL;
CREATE INDEX delivery_page ON delivery_audience(college_id,scope_kind,scope_id,id);
ALTER TABLE notification_outbox ADD COLUMN audience_kind text NOT NULL DEFAULT 'all';
ALTER TABLE notification_outbox ADD COLUMN audience_mode text NOT NULL DEFAULT 'active';
ALTER TABLE notification_outbox ADD COLUMN club_id text NOT NULL DEFAULT '';
ALTER TABLE notification_outbox ADD COLUMN with_leads integer NOT NULL DEFAULT 0;
ALTER TABLE notification_outbox ADD COLUMN lease_token text;
ALTER TABLE notification_outbox ADD COLUMN lease_until text;
ALTER TABLE notification_outbox ADD COLUMN phase integer NOT NULL DEFAULT 0;
CREATE TABLE delivery_guards(id text PRIMARY KEY,job_id text NOT NULL,lease_token text NOT NULL);
INSERT INTO delivery_audience(college_id,scope_kind,scope_id,user_id,status,joined) SELECT college_id,'event',event_id,user_id,status,0 FROM registrations WHERE status IN('registered','waitlisted');
INSERT INTO delivery_audience(college_id,scope_kind,scope_id,user_id,status,joined) SELECT college_id,'lead',club_id,user_id,'lead',0 FROM club_memberships WHERE role='lead';
CREATE INDEX community_operation_limit ON audit_records(college_id,user_id,operation,created_at);
CREATE INDEX connection_pair_from ON connection_requests(college_id,from_user_id,to_user_id,event_id,id);
CREATE INDEX connection_pair_to ON connection_requests(college_id,to_user_id,from_user_id,event_id,id);
CREATE INDEX notice_request_page ON booking_audit(college_id,request_id,created_at,id);
CREATE FUNCTION delivery_registrations() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE v bigint;BEGIN
 
 IF TG_OP='UPDATE' AND NOT(OLD.status<>NEW.status) THEN RETURN NEW;END IF;
 INSERT INTO delivery_clock DEFAULT VALUES RETURNING id INTO v;
 IF TG_OP<>'INSERT' THEN UPDATE delivery_audience SET departed=v WHERE college_id=OLD.college_id AND scope_kind='event' AND scope_id=OLD.event_id AND user_id=OLD.user_id AND departed IS NULL;END IF;
 IF TG_OP<>'DELETE' AND NEW.status IN('registered','waitlisted') THEN INSERT INTO delivery_audience(college_id,scope_kind,scope_id,user_id,status,joined) VALUES(NEW.college_id,'event',NEW.event_id,NEW.user_id,NEW.status,v) ON CONFLICT DO NOTHING;END IF;RETURN COALESCE(NEW,OLD);END $$;
 CREATE TRIGGER delivery_registrations AFTER INSERT OR UPDATE OR DELETE ON registrations FOR EACH ROW EXECUTE FUNCTION delivery_registrations();
CREATE FUNCTION delivery_club_memberships() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE v bigint;BEGIN
 PERFORM 1 FROM colleges WHERE id=COALESCE(NEW.college_id,OLD.college_id) FOR UPDATE;
 IF TG_OP='UPDATE' AND NOT(OLD.role<>NEW.role) THEN RETURN NEW;END IF;
 INSERT INTO delivery_clock DEFAULT VALUES RETURNING id INTO v;
 IF TG_OP<>'INSERT' THEN UPDATE delivery_audience SET departed=v WHERE college_id=OLD.college_id AND scope_kind='lead' AND scope_id=OLD.club_id AND user_id=OLD.user_id AND departed IS NULL;END IF;
 IF TG_OP<>'DELETE' AND NEW.role='lead' THEN INSERT INTO delivery_audience(college_id,scope_kind,scope_id,user_id,status,joined) VALUES(NEW.college_id,'lead',NEW.club_id,NEW.user_id,'lead',v) ON CONFLICT DO NOTHING;END IF;RETURN COALESCE(NEW,OLD);END $$;
 CREATE TRIGGER delivery_club_memberships AFTER INSERT OR UPDATE OR DELETE ON club_memberships FOR EACH ROW EXECUTE FUNCTION delivery_club_memberships();
CREATE FUNCTION delivery_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 PERFORM 1 FROM notification_outbox WHERE id=NEW.job_id AND lease_token=NEW.lease_token FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'JOB_LEASE';END IF;RETURN NEW;END $$;
CREATE TRIGGER delivery_guard BEFORE INSERT ON delivery_guards FOR EACH ROW EXECUTE FUNCTION delivery_guard();
-- Retain and migrate any already-pending jobs without losing their frozen audience.
INSERT INTO delivery_audience(college_id,scope_kind,scope_id,user_id,status,joined) SELECT j.college_id,'job',j.id,a.user_id,a.status,0 FROM notification_outbox j JOIN (SELECT h.*,COALESCE(r.status,'registered') status FROM registration_audience h LEFT JOIN registrations r ON r.college_id=h.college_id AND r.event_id=h.event_id AND r.user_id=h.user_id) a ON a.college_id=j.college_id AND a.event_id=j.event_id AND a.joined<j.audience_cutoff AND(a.departed IS NULL OR a.departed>j.audience_cutoff) WHERE NOT j.done ON CONFLICT DO NOTHING;
INSERT INTO delivery_audience(college_id,scope_kind,scope_id,user_id,status,joined) SELECT j.college_id,'job',j.id,u,'lead',0 FROM notification_outbox j CROSS JOIN LATERAL unnest(j.lead_ids)u WHERE NOT j.done ON CONFLICT DO NOTHING;
UPDATE notification_outbox SET audience_mode='snapshot',audience_cutoff=1,cursor_order=-1,cursor_id='' WHERE NOT done;
DROP TRIGGER audience_change ON registrations;
DROP TRIGGER freeze_notice_leads ON notification_outbox;

CREATE TABLE job_cursors(id text PRIMARY KEY,cursor text NOT NULL DEFAULT '');
CREATE INDEX event_poster_lookup ON events(college_id,(data::jsonb#>>'{details,posterId}'));
