CREATE TABLE mentor_assignments (
 id text PRIMARY KEY, college_id text NOT NULL, student_id text NOT NULL, mentor_id text NOT NULL,
 assigned_by text, from_date text NOT NULL, to_date text, usn text NOT NULL,
 FOREIGN KEY(college_id,student_id) REFERENCES college_memberships(college_id,user_id),
 FOREIGN KEY(college_id,mentor_id) REFERENCES college_memberships(college_id,user_id),
 FOREIGN KEY(college_id,assigned_by) REFERENCES college_memberships(college_id,user_id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX one_active_mentor ON mentor_assignments(college_id,student_id) WHERE to_date IS NULL;
--> statement-breakpoint
CREATE INDEX mentor_roster_page ON mentor_assignments(college_id,mentor_id,student_id) WHERE to_date IS NULL;
--> statement-breakpoint
INSERT INTO mentor_assignments SELECT 'legacy-' || row_number() OVER (ORDER BY college_id,student_id,mentor_id),college_id,student_id,mentor_id,NULL,CAST(CURRENT_DATE AS text),CASE WHEN count(*) OVER(PARTITION BY college_id,student_id)>1 THEN CAST(CURRENT_DATE AS text) ELSE NULL END,usn FROM faculty_mentees;
--> statement-breakpoint
CREATE TABLE record_consent_log (
 id text PRIMARY KEY,college_id text NOT NULL,student_id text NOT NULL,club_id text NOT NULL,shared integer NOT NULL CHECK(shared IN(0,1)),created_at text NOT NULL,
 FOREIGN KEY(college_id,student_id) REFERENCES college_memberships(college_id,user_id),
 FOREIGN KEY(college_id,club_id) REFERENCES clubs(college_id,id)
);
--> statement-breakpoint
CREATE INDEX record_consent_lookup ON record_consent_log(college_id,student_id,club_id,created_at DESC,id DESC);
--> statement-breakpoint
CREATE TABLE record_sharing(college_id text NOT NULL,student_id text NOT NULL,club_id text NOT NULL,consent_id text NOT NULL REFERENCES record_consent_log(id),PRIMARY KEY(college_id,student_id,club_id));
