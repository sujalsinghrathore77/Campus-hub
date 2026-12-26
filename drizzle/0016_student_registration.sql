CREATE TABLE student_registration (
  college_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  usn TEXT NOT NULL CHECK(usn=upper(usn) AND usn NOT GLOB '*[^A-Z0-9]*' AND length(usn) BETWEEN 5 AND 20),
  phone TEXT NOT NULL,
  requested_mentor_id TEXT,
  PRIMARY KEY(college_id,user_id),
  UNIQUE(college_id,usn),
  FOREIGN KEY(college_id,user_id) REFERENCES college_memberships(college_id,user_id),
  FOREIGN KEY(college_id,requested_mentor_id) REFERENCES college_memberships(college_id,user_id)
);
