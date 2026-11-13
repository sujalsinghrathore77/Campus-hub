CREATE TRIGGER college_memberships_insert_revision AFTER INSERT ON college_memberships BEGIN UPDATE colleges SET revision=revision+1 WHERE id=NEW.college_id; END;
--> statement-breakpoint
CREATE TRIGGER college_memberships_update_revision AFTER UPDATE ON college_memberships BEGIN UPDATE colleges SET revision=revision+1 WHERE id=NEW.college_id; END;
--> statement-breakpoint
CREATE TRIGGER college_memberships_delete_revision AFTER DELETE ON college_memberships BEGIN UPDATE colleges SET revision=revision+1 WHERE id=OLD.college_id; END;
--> statement-breakpoint
CREATE TRIGGER club_memberships_insert_revision AFTER INSERT ON club_memberships BEGIN UPDATE colleges SET revision=revision+1 WHERE id=NEW.college_id; END;
--> statement-breakpoint
CREATE TRIGGER club_memberships_update_revision AFTER UPDATE ON club_memberships BEGIN UPDATE colleges SET revision=revision+1 WHERE id=NEW.college_id; END;
--> statement-breakpoint
CREATE TRIGGER club_memberships_delete_revision AFTER DELETE ON club_memberships BEGIN UPDATE colleges SET revision=revision+1 WHERE id=OLD.college_id; END;
--> statement-breakpoint
CREATE TRIGGER venue_resources_insert_revision AFTER INSERT ON venue_resources BEGIN UPDATE colleges SET revision=revision+1 WHERE id=NEW.college_id; END;
--> statement-breakpoint
CREATE TRIGGER venue_resources_update_revision AFTER UPDATE ON venue_resources BEGIN UPDATE colleges SET revision=revision+1 WHERE id=NEW.college_id; END;
--> statement-breakpoint
CREATE TRIGGER venue_resources_delete_revision AFTER DELETE ON venue_resources BEGIN UPDATE colleges SET revision=revision+1 WHERE id=OLD.college_id; END;
--> statement-breakpoint
CREATE TRIGGER lead_role_update BEFORE UPDATE OF role ON club_memberships WHEN NEW.role NOT IN ('lead','member') BEGIN SELECT RAISE(ABORT,'INVALID_ROLE'); END;
