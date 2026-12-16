CREATE TABLE admin_club_state(college_id text NOT NULL,club_id text NOT NULL,state text NOT NULL CHECK(state IN('pending','verified','rejected','suspended','archived')),coordinator text,PRIMARY KEY(college_id,club_id),FOREIGN KEY(college_id,club_id) REFERENCES clubs(college_id,id),FOREIGN KEY(college_id,coordinator) REFERENCES college_memberships(college_id,user_id));
CREATE TABLE admin_invites(college_id text NOT NULL,id text NOT NULL,email text NOT NULL,role text NOT NULL,scope text NOT NULL,replace_user text,state text NOT NULL CHECK(state IN('pending','accepted','revoked')),updated_at text NOT NULL,PRIMARY KEY(college_id,id),FOREIGN KEY(college_id) REFERENCES colleges(id));
CREATE UNIQUE INDEX admin_invite_pending ON admin_invites(college_id,email,role,scope) WHERE state='pending';
CREATE INDEX admin_invite_match ON admin_invites(college_id,email,state,id);
CREATE TABLE admin_activity(college_id text NOT NULL,user_id text NOT NULL,day text NOT NULL,PRIMARY KEY(college_id,user_id,day),FOREIGN KEY(college_id,user_id) REFERENCES college_memberships(college_id,user_id));
CREATE INDEX admin_activity_day ON admin_activity(college_id,day,user_id);
CREATE TABLE admin_sessions(token text PRIMARY KEY,college_id text NOT NULL,user_id text NOT NULL,expires_at text NOT NULL,FOREIGN KEY(college_id,user_id) REFERENCES college_memberships(college_id,user_id));
CREATE INDEX admin_sessions_expiry ON admin_sessions(expires_at);
CREATE FUNCTION admin_block_event() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP='INSERT' OR (OLD.status<>'published' AND NEW.status='published') THEN
 IF EXISTS(SELECT 1 FROM admin_club_state WHERE college_id=NEW.college_id AND club_id=NEW.club_id AND state IN('suspended','archived')) THEN RAISE EXCEPTION 'CLUB_INACTIVE'; END IF;
 END IF;
 RETURN NEW; END $$;
CREATE TRIGGER admin_block_event BEFORE INSERT OR UPDATE OF status ON events FOR EACH ROW EXECUTE FUNCTION admin_block_event();
