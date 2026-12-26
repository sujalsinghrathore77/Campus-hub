CREATE TABLE admin_question_moderation (
 college_id TEXT NOT NULL,
 question_id TEXT NOT NULL,
 author_id TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('kept','warned','removed','restored')),
 previous_hidden_reason TEXT,
 removals INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(college_id,question_id),
 FOREIGN KEY(college_id,question_id) REFERENCES questions(college_id,id)
);
CREATE INDEX moderation_question_reporters ON moderation_reports(college_id,question_id,user_id);
CREATE INDEX moderation_author_history ON admin_question_moderation(college_id,author_id);
CREATE INDEX admin_booking_filters ON booking_requests(college_id,status,venue_id,id);
CREATE INDEX admin_booking_club ON booking_requests(college_id,json_extract(data,'$.clubId'),id);
CREATE TABLE admin_booking_reminders (
 college_id TEXT NOT NULL,
 request_id TEXT NOT NULL,
 reminded_at TEXT NOT NULL,
 PRIMARY KEY(college_id,request_id),
 FOREIGN KEY(college_id,request_id) REFERENCES booking_requests(college_id,id)
);
