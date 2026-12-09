-- Preserve pending legacy holds, snapshot the configured chain, never infer approval.
CREATE OR REPLACE FUNCTION legacy_hold_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cfg workflow_chains; v venue_resources; cid text; cname text; BEGIN
 IF NEW.status<>'pending' OR NEW.data::jsonb ? 'chainVersion' THEN RETURN NEW;END IF;
 SELECT * INTO cfg FROM workflow_chains WHERE college_id=NEW.college_id AND venue_id=NEW.venue_id;
 IF NOT FOUND THEN RETURN NEW;END IF;
 SELECT * INTO v FROM venue_resources WHERE college_id=NEW.college_id AND id=NEW.venue_id;
 SELECT CASE WHEN count(*)=1 THEN min(club_id) ELSE '' END INTO cid FROM club_memberships WHERE college_id=NEW.college_id AND user_id=NEW.user_id AND role='lead';
 SELECT name INTO cname FROM clubs WHERE college_id=NEW.college_id AND id=cid;
 NEW.data=(NEW.data::jsonb||jsonb_build_object('id',NEW.id,'ownerId',NEW.user_id,'clubId',COALESCE(cid,''),'clubName',COALESCE(cname,'Unassigned legacy request'),'venueId',NEW.venue_id,'date',NEW.date,'start',NEW.start_minutes/60.0,'end',NEW.end_minutes/60.0,'status',NEW.status,'expiresAt',NEW.expires_at,'department',COALESCE(v.data::jsonb->>'department','unassigned'),'purpose','Legacy hold · operator must verify club and purpose','attendees',0,'revision',1,'chainVersion',cfg.version,'chain',cfg.steps::jsonb,'step',0))::text;
 INSERT INTO booking_audit VALUES(NEW.college_id,'legacy:'||NEW.id,NEW.user_id,NEW.id,COALESCE(NEW.data::jsonb->>'createdAt',NEW.expires_at),json_build_object('id','legacy:'||NEW.id,'actorId',NEW.user_id,'role','legacy-requester','requestId',NEW.id,'action','import','previousState','pending','newState','pending','reason','Existing hold preserved; operator must verify club and purpose','occurredAt',COALESCE(NEW.data::jsonb->>'createdAt',NEW.expires_at))::text) ON CONFLICT DO NOTHING;
 RETURN NEW;END $$;
CREATE TRIGGER legacy_hold_snapshot BEFORE INSERT OR UPDATE ON booking_requests FOR EACH ROW EXECUTE FUNCTION legacy_hold_snapshot();
-- Before changing a chain, snapshot remaining legacy requests using the OLD chain.
CREATE OR REPLACE FUNCTION preserve_legacy_chain() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 UPDATE booking_requests SET data=data WHERE college_id=NEW.college_id AND venue_id=NEW.venue_id AND status='pending' AND NOT(data::jsonb ? 'chainVersion');RETURN NEW;END $$;
CREATE TRIGGER preserve_legacy_chain BEFORE UPDATE ON workflow_chains FOR EACH ROW EXECUTE FUNCTION preserve_legacy_chain();
CREATE INDEX legacy_hold_queue ON booking_requests(college_id,venue_id,id) WHERE status='pending' AND NOT(data::jsonb ? 'chainVersion');
CREATE OR REPLACE FUNCTION expire_hold_audit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE stamp text:=to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');BEGIN
 IF OLD.status='pending' AND NEW.status='expired' THEN
 INSERT INTO booking_audit VALUES(NEW.college_id,'expire:'||NEW.id,'system',NEW.id,stamp,json_build_object('id','expire:'||NEW.id,'actorId','system','role','system','requestId',NEW.id,'action','expire','previousState','pending','newState','expired','reason','Hold deadline passed','occurredAt',stamp)::text) ON CONFLICT DO NOTHING;
 INSERT INTO booking_notices VALUES(NEW.college_id,'expire:'||NEW.id,COALESCE(NEW.data::jsonb->>'clubId',''),NEW.id,stamp,json_build_object('id','expire:'||NEW.id,'clubId',COALESCE(NEW.data::jsonb->>'clubId',''),'requestId',NEW.id,'message','Hold expired · '||COALESCE(NEW.data::jsonb->>'eventName','Booking request'),'createdAt',stamp)::text) ON CONFLICT DO NOTHING;
 END IF;RETURN NEW;END $$;

-- One-time expand migration for existing rows; new imports use the trigger above.
UPDATE booking_requests SET data=data WHERE status='pending' AND NOT(data::jsonb ? 'chainVersion') AND EXISTS(SELECT 1 FROM workflow_chains c WHERE c.college_id=booking_requests.college_id AND c.venue_id=booking_requests.venue_id);
