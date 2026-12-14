-- Snapshot assigned recipients in the same transaction as the audited transition.
ALTER TABLE notification_outbox ADD COLUMN booking_request_id text;
ALTER TABLE notification_outbox ALTER COLUMN event_id DROP NOT NULL;
ALTER TABLE notification_outbox ADD CHECK (event_id IS NOT NULL OR booking_request_id IS NOT NULL);
CREATE FUNCTION enqueue_booking_notices() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
INSERT INTO notification_outbox(id,college_id,event_id,kind,title,message,created_at,available_at,booking_request_id,audience_kind)
SELECT json_build_array('booking',NEW.college_id,NEW.request_id,step_key,kind,recipient)::text,
       NEW.college_id,NULL,kind,title,message,NEW.created_at::timestamptz,NEW.created_at::timestamptz,NEW.request_id,'user:'||recipient
FROM (
  WITH request AS (
    SELECT b.user_id AS owner,b.venue_id AS venue,b.status,
           (b.data::jsonb->>'department') AS department,(b.data::jsonb->>'clubId') AS club,
           (b.data::jsonb->>'eventName') AS title,(b.data::jsonb->'chain'->((b.data::jsonb->>'step'))::integer->>'role') AS next_role,(b.data::jsonb->'chain'->((b.data::jsonb->>'step'))::integer->>'label') AS next_label,
           (b.data::jsonb->>'step') AS position
    FROM booking_requests b WHERE b.college_id=NEW.college_id AND b.id=NEW.request_id
  )
  SELECT s.user_id AS recipient,r.position AS step_key,'booking-review' AS kind,r.title,
         'Awaiting your approval · '||r.next_label AS message
  FROM request r JOIN workflow_staff s ON s.college_id=NEW.college_id AND s.role=r.next_role
  WHERE (NEW.data::jsonb->>'action') IN ('submit','approve') AND r.status='pending' AND s.user_id<>r.owner
    AND ((s.role='resource-admin' AND (s.venues::jsonb ? r.venue))
      OR (s.role IN ('faculty','hod') AND (s.venues='[]' OR (s.venues::jsonb ? r.venue))
        AND ((s.departments::jsonb ? r.department) OR (s.role='faculty' AND (s.clubs::jsonb ? r.club)))))
  UNION ALL
  SELECT r.owner,r.position,'booking-progress',r.title,
         substr((NEW.data::jsonb->>'previousState'),9)||' approved. Next: '||r.next_label
  FROM request r WHERE (NEW.data::jsonb->>'action')='approve' AND r.status='pending'
    AND (NEW.data::jsonb->>'previousState') LIKE 'pending:%'
  UNION ALL
  SELECT DISTINCT a.actor_id,r.position,'booking-'||(NEW.data::jsonb->>'action'),r.title,
         (NEW.data::jsonb->>'newState')||' · '||(NEW.data::jsonb->>'reason')
  FROM request r JOIN booking_audit a ON a.college_id=NEW.college_id AND a.request_id=NEW.request_id
  WHERE (NEW.data::jsonb->>'action') IN ('decline','expire','override') AND (a.data::jsonb->>'action')='approve'
) recipients
WHERE EXISTS (SELECT 1 FROM college_memberships m WHERE m.college_id=NEW.college_id AND m.user_id=recipient AND m.active=1)
ON CONFLICT DO NOTHING;
RETURN NEW; END $$;
CREATE TRIGGER booking_decision_notifications AFTER INSERT ON booking_audit FOR EACH ROW WHEN ((NEW.data::jsonb->>'action') IN ('submit','approve','decline','expire','override')) EXECUTE FUNCTION enqueue_booking_notices();
