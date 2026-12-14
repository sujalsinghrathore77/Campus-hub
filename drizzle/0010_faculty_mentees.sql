CREATE TABLE faculty_mentees (
 college_id text NOT NULL, mentor_id text NOT NULL, student_id text NOT NULL, usn text NOT NULL,
 PRIMARY KEY(college_id,mentor_id,student_id),
 FOREIGN KEY(college_id,mentor_id) REFERENCES college_memberships(college_id,user_id),
 FOREIGN KEY(college_id,student_id) REFERENCES college_memberships(college_id,user_id)
);
--> statement-breakpoint
CREATE INDEX staff_decision_page ON booking_audit(college_id,actor_id,created_at DESC,id DESC);
--> statement-breakpoint
CREATE INDEX staff_request_page ON booking_requests(college_id,user_id,json_extract(data,'$.createdAt') DESC,id DESC);
