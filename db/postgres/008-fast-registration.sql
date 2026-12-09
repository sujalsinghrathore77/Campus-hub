-- Remove repeated aggregate scans from the capacity trigger, preserving DB enforcement.
CREATE OR REPLACE FUNCTION registration_checks() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE e events; occupied integer; own integer; BEGIN
 SELECT * INTO e FROM events WHERE college_id=NEW.college_id AND id=NEW.event_id FOR UPDATE;
 IF NEW.status NOT IN('registered','waitlisted','cancelled','event-cancelled') THEN RAISE EXCEPTION 'INVALID_STATUS';END IF;
 IF NEW.status IN('registered','waitlisted') AND e.data::jsonb#>>'{details,linkedBookingId}' IS NOT NULL AND (e.data::jsonb#>>'{details,venueState}'='changed' OR NOT EXISTS(SELECT 1 FROM booking_requests b WHERE b.college_id=NEW.college_id AND b.id=e.data::jsonb#>>'{details,linkedBookingId}' AND b.status='confirmed')) THEN RAISE EXCEPTION 'EVENT_VENUE_CHANGED';END IF;
 IF NOT EXISTS(SELECT 1 FROM event_inventory WHERE college_id=NEW.college_id AND event_id=NEW.event_id) THEN INSERT INTO event_inventory(college_id,event_id,registered,next_order) SELECT NEW.college_id,NEW.event_id,count(*) FILTER(WHERE status='registered'),COALESCE(max(queue_order),0) FROM registrations WHERE college_id=NEW.college_id AND event_id=NEW.event_id; END IF;
 SELECT registered INTO occupied FROM event_inventory WHERE college_id=NEW.college_id AND event_id=NEW.event_id;
 SELECT count(*) INTO own FROM registrations WHERE college_id=NEW.college_id AND id=NEW.id AND status='registered';
 IF NEW.status='registered' AND occupied-own+COALESCE((e.data::jsonb#>>'{details,seedRegistrationCount}')::int,0)>=COALESCE((e.data::jsonb#>>'{details,capacity}')::int,2147483647) THEN RAISE EXCEPTION 'CAPACITY_CONFLICT';END IF;RETURN NEW;END $$;
-- One network round trip; membership, receipt, event and inventory stay in one transaction.
CREATE FUNCTION campus_register(p_col text,p_user text,p_event text,p_key text,p_ack boolean,p_fp text,p_now timestamptz) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE e events; d jsonb; member_year integer; prior mutations; own registrations; inv event_inventory; result jsonb; next_status text; stamp text:=to_char(p_now AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'); BEGIN
 SELECT year INTO member_year FROM college_memberships WHERE college_id=p_col AND user_id=p_user AND active=1 FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'CAMPUS|403|COLLEGE_ACCESS_REQUIRED|Your college access is inactive.';END IF;
 IF p_key !~ '^[A-Za-z0-9_-]{8,100}$' THEN RAISE EXCEPTION 'CAMPUS|400|REQUEST_ID|Use a stable request ID.';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_col||':'||p_user||':'||p_key,0));
 SELECT * INTO prior FROM mutations WHERE college_id=p_col AND user_id=p_user AND id=p_key;
 IF FOUND THEN IF prior.fingerprint<>p_fp THEN RAISE EXCEPTION 'CAMPUS|409|IDEMPOTENCY_CONFLICT|Request key already used.';END IF;RETURN prior.result::jsonb;END IF;
 SELECT * INTO e FROM events WHERE college_id=p_col AND id=p_event FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'CAMPUS|404|NOT_FOUND|Event unavailable.';END IF;d=e.data::jsonb->'details';
 IF e.status<>'published' OR d->>'status'<>'published' OR(d->>'registrationsClosed')::boolean OR p_now<(d->>'registrationOpensAt')::timestamptz OR p_now>=(d->>'registrationClosesAt')::timestamptz OR p_now>=((d->>'eventDate')||'T'||COALESCE(NULLIF(d->>'endTime',''),'23:59')||':00+05:30')::timestamptz THEN RAISE EXCEPTION 'CAMPUS|409|CONFLICT|Registration closed.';END IF;
 IF NOT p_ack THEN RAISE EXCEPTION 'CAMPUS|400|VALIDATION|Acknowledge eligibility and entry rules.';END IF;
 IF d->>'linkedBookingId' IS NOT NULL THEN
 PERFORM 1 FROM booking_requests WHERE college_id=p_col AND id=d->>'linkedBookingId' AND status='confirmed' FOR SHARE;
 IF NOT FOUND OR d->>'venueState'='changed' THEN RAISE EXCEPTION 'CAMPUS|409|CONFLICT|Venue changed.';END IF;END IF;
 IF(d->>'eligibilityRule'='year-1' AND member_year<>1) OR(d->>'eligibilityRule'='club-members' AND NOT EXISTS(SELECT 1 FROM club_memberships WHERE college_id=p_col AND club_id=e.club_id AND user_id=p_user)) THEN RAISE EXCEPTION 'CAMPUS|403|PERMISSION|You do not meet eligibility.';END IF;
 SELECT * INTO own FROM registrations WHERE college_id=p_col AND event_id=p_event AND user_id=p_user;
 IF FOUND AND own.status IN('registered','waitlisted') THEN result=own.data::jsonb;
 ELSE
 IF NOT EXISTS(SELECT 1 FROM event_inventory WHERE college_id=p_col AND event_id=p_event) THEN INSERT INTO event_inventory SELECT p_col,p_event,count(*) FILTER(WHERE status='registered'),COALESCE(max(queue_order),0) FROM registrations WHERE college_id=p_col AND event_id=p_event;END IF;
 UPDATE event_inventory SET next_order=next_order+1 WHERE college_id=p_col AND event_id=p_event RETURNING * INTO inv;
 next_status=CASE WHEN d->>'capacity' IS NULL OR inv.registered+COALESCE((d->>'seedRegistrationCount')::integer,0)<(d->>'capacity')::integer THEN 'registered' ELSE 'waitlisted' END;
 IF next_status='waitlisted' AND NOT(d->>'waitlistEnabled')::boolean THEN RAISE EXCEPTION 'CAMPUS|409|CONFLICT|No places remain.';END IF;
 result=jsonb_build_object('id',COALESCE(own.id,gen_random_uuid()::text),'eventId',p_event,'userId',p_user,'status',next_status,'createdAt',COALESCE(own.created_at,stamp),'changedAt',stamp);
 INSERT INTO registrations(college_id,id,event_id,user_id,status,queue_order,created_at,data) VALUES(p_col,result->>'id',p_event,p_user,next_status,inv.next_order,result->>'createdAt',result::text) ON CONFLICT(college_id,id) DO UPDATE SET status=excluded.status,queue_order=excluded.queue_order,data=excluded.data;
 END IF;
 INSERT INTO mutations VALUES(p_col,p_user,p_key,p_fp,result::text,stamp);
 INSERT INTO audit_records VALUES(gen_random_uuid()::text,p_col,p_user,'register',p_key,stamp);RETURN result;
END $$;
