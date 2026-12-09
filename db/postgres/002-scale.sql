CREATE TABLE event_inventory(
 college_id text NOT NULL,event_id text NOT NULL,registered integer NOT NULL DEFAULT 0 CHECK(registered>=0),next_order bigint NOT NULL DEFAULT 0,
 PRIMARY KEY(college_id,event_id),FOREIGN KEY(college_id,event_id) REFERENCES events(college_id,id));
CREATE TABLE notification_outbox(
 id text PRIMARY KEY,college_id text NOT NULL,event_id text NOT NULL,kind text NOT NULL,title text NOT NULL,message text NOT NULL,
 cursor_order bigint NOT NULL DEFAULT -1,cursor_id text NOT NULL DEFAULT '',created_at timestamptz NOT NULL DEFAULT now(),available_at timestamptz NOT NULL DEFAULT now(),done boolean NOT NULL DEFAULT false,
 UNIQUE(college_id,event_id,kind),FOREIGN KEY(college_id,event_id) REFERENCES events(college_id,id));
CREATE INDEX outbox_ready ON notification_outbox(available_at,id) WHERE NOT done;
CREATE TABLE cache_epochs(college_id text PRIMARY KEY REFERENCES colleges(id),version bigint NOT NULL DEFAULT 0);
CREATE TABLE rate_buckets(scope_hash text NOT NULL,bucket bigint NOT NULL,n integer NOT NULL,PRIMARY KEY(scope_hash,bucket));
CREATE INDEX rate_bucket_expiry ON rate_buckets(bucket);
CREATE INDEX events_feed_keyset ON events(college_id,created_at DESC,id) WHERE status='published';
CREATE INDEX registrations_waitlist_keyset ON registrations(college_id,event_id,queue_order,id) WHERE status='waitlisted';
CREATE INDEX registrations_audience ON registrations(college_id,event_id,queue_order,id) WHERE status IN('registered','waitlisted');
CREATE INDEX bookings_deadline ON booking_requests(expires_at,college_id,id) WHERE status='pending';
CREATE INDEX bookings_owner_keyset ON booking_requests(college_id,user_id,id);
CREATE INDEX bookings_staff_step ON booking_requests(college_id,venue_id,id) WHERE status='pending';
CREATE INDEX notifications_user_keyset ON notifications(college_id,user_id,created_at DESC,id);
CREATE INDEX booking_notices_club_keyset ON booking_notices(college_id,club_id,created_at,id);
CREATE INDEX maintenance_runs_latest ON maintenance_runs(college_id,ran_at DESC,id DESC);
CREATE TABLE reminder_receipts(college_id text NOT NULL,booking_id text NOT NULL,threshold integer NOT NULL,PRIMARY KEY(college_id,booking_id,threshold),FOREIGN KEY(college_id,booking_id) REFERENCES booking_requests(college_id,id));
CREATE OR REPLACE FUNCTION expire_hold_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF OLD.status='pending' AND NEW.status='expired' THEN
 INSERT INTO booking_audit(college_id,id,actor_id,request_id,created_at,data) VALUES(NEW.college_id,'expire:'||NEW.id,'system',NEW.id,to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),json_build_object('id','expire:'||NEW.id,'actorId','system','role','system','requestId',NEW.id,'action','expire','previousState','pending','newState','expired','reason','Hold deadline passed','occurredAt',now())::text) ON CONFLICT DO NOTHING;
 END IF; RETURN NEW;END $$;
CREATE TRIGGER expiry_audit AFTER UPDATE ON booking_requests FOR EACH ROW EXECUTE FUNCTION expire_hold_audit();
CREATE OR REPLACE FUNCTION bump_epoch() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 INSERT INTO cache_epochs(college_id,version) VALUES(COALESCE(NEW.college_id,OLD.college_id),1) ON CONFLICT(college_id) DO UPDATE SET version=cache_epochs.version+1;RETURN COALESCE(NEW,OLD);END $$;
CREATE TRIGGER event_cache_epoch AFTER INSERT OR UPDATE OR DELETE ON events FOR EACH ROW EXECUTE FUNCTION bump_epoch();
CREATE TRIGGER booking_cache_epoch AFTER INSERT OR UPDATE OR DELETE ON booking_requests FOR EACH ROW EXECUTE FUNCTION bump_epoch();
CREATE TRIGGER block_cache_epoch AFTER INSERT OR UPDATE OR DELETE ON resource_blocks FOR EACH ROW EXECUTE FUNCTION bump_epoch();
