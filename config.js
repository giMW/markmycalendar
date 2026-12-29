// MarkmyCalendar settings. See README.md for how to get your Client ID.
window.APP_CONFIG = {
  // From Google Cloud Console → APIs & Services → Credentials → OAuth client (Web application)
  GOOGLE_CLIENT_ID: "99647728309-n8vn6vpn3jebi70jq8tmbnsdku7olmla.apps.googleusercontent.com",

  // Name of the Google calendar you both share. Shows up under this name on your iPhone too.
  SHARED_CALENDAR_NAME: "Our Calendar",

  // Name of the second calendar, for the whole family. (Google has its own calendar called just "Family".)
  FAMILY_CALENDAR_NAME: "Our Family",

  // First reminder, always added: 5 days before (in minutes).
  FIRST_REMINDER_MINUTES: 5 * 24 * 60,

  // Default second reminder for appointments with a time (in minutes). Can be changed per appointment.
  DEFAULT_SECOND_REMINDER_MINUTES: 60,

  // Reads photos of appointment cards (README step 6). Leave empty to hide the photo button.
  CARD_READER_URL: "https://markmycalendar-card-reader.markmycalendar-card-reader.workers.dev",
};
