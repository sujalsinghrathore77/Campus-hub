import {existsSync} from "node:fs";
import {SqliteDatabase} from "../testing/sqlite";
import {runReminderJob} from "./reminders";
import type {Account} from "../types";
const file=process.env.CAMPUS_LOCAL_DATABASE??".local-data/development.sqlite",id=process.env.CAMPUS_MAINTENANCE_USER_ID;
if(!existsSync(file)||!id)throw Error("Provide an existing migrated CAMPUS_LOCAL_DATABASE and its configured CAMPUS_MAINTENANCE_USER_ID. No database was reset.");
const db=new SqliteDatabase(file);
try{const row=await db.prepare("SELECT u.id,u.email,u.name,c.id collegeId,c.name collegeName,m.year FROM users u JOIN college_memberships m ON m.user_id=u.id AND m.active=1 JOIN colleges c ON c.id=m.college_id WHERE u.id=?").bind(id).first();if(!row)throw Error("The reminder principal is not an existing active college account.");console.log(JSON.stringify(await runReminderJob(db,row as unknown as Account,{CAMPUS_MAINTENANCE_USER_ID:id,HOLD_TTL_MINUTES:process.env.HOLD_TTL_MINUTES,BOOKING_REMINDER_MINUTES:process.env.BOOKING_REMINDER_MINUTES})));}finally{db.close();}
