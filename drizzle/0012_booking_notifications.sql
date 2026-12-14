-- Snapshot assigned recipients in the same transaction as the audited transition.
ALTER TABLE notification_outbox ADD COLUMN booking_request_id text;
CREATE TRIGGER enqueue_booking_notices AFTER INSERT ON booking_audit
WHEN json_extract(NEW.data,'$.action') IN ('submit','approve','decline','expire','override') BEGIN
INSERT INTO notification_outbox(id,college_id,event_id,kind,title,message,created_at,available_at,booking_request_id,audience_kind)
SELECT json_array('booking',NEW.college_id,NEW.request_id,step_key,kind,recipient),
       NEW.college_id,'',kind,title,message,NEW.created_at,NEW.created_at,NEW.request_id,'user:'||recipient
FROM (
  WITH request AS (
    SELECT b.user_id AS owner,b.venue_id AS venue,b.status,
           json_extract(b.data,'$.department') AS department,json_extract(b.data,'$.clubId') AS club,
           json_extract(b.data,'$.eventName') AS title,json_extract(b.data,'$.chain['||json_extract(b.data,'$.step')||'].role') AS next_role,json_extract(b.data,'$.chain['||json_extract(b.data,'$.step')||'].label') AS next_label,
           json_extract(b.data,'$.step') AS position
    FROM booking_requests b WHERE b.college_id=NEW.college_id AND b.id=NEW.request_id
  )
  SELECT s.user_id AS recipient,r.position AS step_key,'booking-review' AS kind,r.title,
         'Awaiting your approval · '||r.next_label AS message
  FROM request r JOIN workflow_staff s ON s.college_id=NEW.college_id AND s.role=r.next_role
  WHERE json_extract(NEW.data,'$.action') IN ('submit','approve') AND r.status='pending' AND s.user_id<>r.owner
    AND ((s.role='resource-admin' AND r.venue IN (SELECT value FROM json_each(s.venues)))
      OR (s.role IN ('faculty','hod') AND (s.venues='[]' OR r.venue IN (SELECT value FROM json_each(s.venues)))
        AND (r.department IN (SELECT value FROM json_each(s.departments)) OR (s.role='faculty' AND r.club IN (SELECT value FROM json_each(s.clubs))))))
  UNION ALL
  SELECT r.owner,r.position,'booking-progress',r.title,
         substr(json_extract(NEW.data,'$.previousState'),9)||' approved. Next: '||r.next_label
  FROM request r WHERE json_extract(NEW.data,'$.action')='approve' AND r.status='pending'
    AND json_extract(NEW.data,'$.previousState') LIKE 'pending:%'
  UNION ALL
  SELECT DISTINCT a.actor_id,r.position,'booking-'||json_extract(NEW.data,'$.action'),r.title,
         json_extract(NEW.data,'$.newState')||' · '||json_extract(NEW.data,'$.reason')
  FROM request r JOIN booking_audit a ON a.college_id=NEW.college_id AND a.request_id=NEW.request_id
  WHERE json_extract(NEW.data,'$.action') IN ('decline','expire','override') AND json_extract(a.data,'$.action')='approve'
) recipients
WHERE EXISTS (SELECT 1 FROM college_memberships m WHERE m.college_id=NEW.college_id AND m.user_id=recipient AND m.active=1)
ON CONFLICT DO NOTHING;
END;
