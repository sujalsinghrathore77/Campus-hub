export type FeedFilter = 'All' | 'Club events' | 'Volunteer calls';
export type VenueCategory = 'Halls' | 'Sports' | 'Labs';
export interface CampusEvent { id: string; type: 'event' | 'volunteer'; title: string; club: string; initials: string; venue: string; date: string; time: string; going?: number; }
export interface Venue { id: string; name: string; capacity: number; location: string; category: VenueCategory; availability: string; tone: 'green' | 'amber' | 'red'; approvals: string[]; }
export interface Booking { id: string; venueId: string; eventName: string; date: string; start: number; end: number; recruit: boolean; status: 'pending'; createdAt: string; }
export interface VolunteerApplication { eventId: string; role: string; status: 'applied'; }
export interface Certificate { id: string; title: string; month: string; status: 'Approved' | 'In review'; description: string; }
export interface DemoState { registrations: string[]; applications: VolunteerApplication[]; bookings: Booking[]; }
export interface ScheduleBlock { start: number; end: number; label: string; kind: 'held' | 'blocked' | 'booked'; }
