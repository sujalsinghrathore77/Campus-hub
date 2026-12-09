-- During expand/contract, legacy CAS writers must detect native writes to their read model.
-- This deliberately retains a college-level compatibility lock until old aggregate writers retire.
CREATE TRIGGER native_events_revision AFTER INSERT OR UPDATE OR DELETE ON events FOR EACH ROW EXECUTE FUNCTION membership_revision();
CREATE TRIGGER native_registrations_revision AFTER INSERT OR UPDATE OR DELETE ON registrations FOR EACH ROW EXECUTE FUNCTION membership_revision();
CREATE TRIGGER native_bookings_revision AFTER INSERT OR UPDATE OR DELETE ON booking_requests FOR EACH ROW EXECUTE FUNCTION membership_revision();
CREATE TRIGGER native_blocks_revision AFTER INSERT OR UPDATE OR DELETE ON resource_blocks FOR EACH ROW EXECUTE FUNCTION membership_revision();
