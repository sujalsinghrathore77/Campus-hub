// The caller supplies the event alias and a bound parameter or trusted SQL expression.
export const canReadPost = (event: string, user: string) =>
  `(COALESCE(json_extract(${event}.data,'$.details.announcementAudience'),'college')<>'club-members'
     OR EXISTS(SELECT 1 FROM club_memberships am WHERE am.college_id=${event}.college_id
       AND am.club_id=${event}.club_id AND am.user_id=${user}))`;

export const restrictAnnouncementNotices = (notice: string) =>
  `NOT EXISTS(SELECT 1 FROM events ae WHERE ae.college_id=${notice}.college_id
    AND ae.id=${notice}.event_id AND NOT ${canReadPost("ae",notice+".user_id")})`;
