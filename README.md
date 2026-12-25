# MarkmyCalendar

A shared appointment calendar for two people. It works on iPhone and Android, installs to the home screen, and stores everything in Google Calendar. Your iPhone Calendar app stays in sync both ways.

- **Shared** appointments go in a Google calendar called "Our Calendar" that you both can edit.
- **Only me** appointments go in your own main Google calendar. Your partner can't see them.
- **Reminders:** every appointment gets one 5 days before. Appointments with a time also get a second reminder (1 hour before by default, changeable per appointment). All-day ones get a second reminder the day before at 9 AM. Google keeps reminders private to each person, so the app turns them on in each person's account the first time they open it. For appointments your partner added, you get 5 days and 1 hour before. For all-day ones your partner added, open the app once afterwards so it can set your reminders. Reminders come from Google and the phone's calendar, so they work even when the app is closed.

Try it without any setup: open `index.html?demo` (see "Run it on your computer").

---

## One-time setup (about 30 minutes)

### 1. Put the app on GitHub Pages (free hosting)
1. On github.com, create a new **public** repository, for example `markmycalendar`.
2. Upload every file in this folder: `index.html`, `app.js`, `config.js`, `styles.css`, `sw.js`, `manifest.webmanifest` and the `icons` folder.
3. In the repository, go to **Settings → Pages**. Set **Source: Deploy from a branch**, **Branch: main / (root)**, then Save.
4. After a minute your app is live at `https://YOUR-USERNAME.github.io/markmycalendar/`. Write this address down; it's your **app URL**.

(Only the app's code is public. Your appointments live in your private Google accounts.)

### 2. Let the app talk to Google Calendar
1. Go to https://console.cloud.google.com and sign in. Create a project, e.g. "MarkmyCalendar".
2. **APIs & Services → Library**: search for **Google Calendar API** and click **Enable**.
3. **APIs & Services → OAuth consent screen** (also called "Google Auth Platform"):
   - User type: **External**. App name: "MarkmyCalendar". Fill in your email where asked.
   - Scopes: add `.../auth/calendar`.
   - **Test users / Audience:** add **your Gmail** and **your wife's Gmail**. Leave the app in **Testing** mode. That's fine for personal use.
4. **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Application type: **Web application**
   - **Authorized JavaScript origins:** `https://YOUR-USERNAME.github.io` (and `http://localhost:8080` for testing)
   - **Authorized redirect URIs:** your app URL exactly, e.g. `https://YOUR-USERNAME.github.io/markmycalendar/` (and `http://localhost:8080/`)
5. Copy the **Client ID**. Paste it into `config.js` in place of `PASTE_YOUR_CLIENT_ID...` and upload `config.js` to GitHub again.

When signing in, Google shows a "Google hasn't verified this app" screen. That's expected for a personal app: tap **Continue**.

### 3. You (iPhone)
1. Open the app URL in **Safari**, tap **Share → Add to Home Screen**.
2. Open the app from the home screen, sign in with Google, enter both names and tap **Create "Our Calendar"**.
3. Tap ⚙️ **Settings → Invite your partner**, enter her Gmail address and tap **Share calendar & get invite link**. Send her the link by text.
4. **Sync with your iPhone Calendar:** iPhone **Settings → Apps → Calendar → Calendar Accounts → Add Account → Google**, sign in, and turn on **Calendars**.
   - In the Calendar app, tap **Calendars** and make sure "Our Calendar" is ticked.
   - Optional: **Settings → Apps → Calendar → Default Calendar** → "Our Calendar", so appointments you add on your iPhone are shared automatically.

### 4. Your wife (Samsung)
1. Open the invite link you texted her **in Chrome**.
2. Sign in with her Google account. She joins "Our Calendar" automatically.
3. Chrome menu (⋮) → **Add to Home screen** → **Install**.
4. For reminders: install the **Google Calendar** app if it isn't already there, signed in with the same Google account. Allow notifications for it: phone **Settings → Apps → Calendar (Google) → Notifications → Allow**. In Google Calendar, tap ☰ and make sure "Our Calendar" is ticked. Reminders pop up from there. (Samsung Calendar also works if her Google account is synced to it.)

---

## Using it
- **＋** adds an appointment. Pick **Shared** or **Only me**, who it's for, the date and time.
- **Upcoming** lists the next 90 days. **Month** shows a calendar; tap a day to see it.
- Tap an appointment to change or delete it.
- Colors: blue is you, pink is your partner, green is both (names are set in Settings).
- Your own private Google appointments also show (with 🔒). Your partner's private ones never do.

## Run it on your computer
```
python -m http.server 8080
```
Then open http://localhost:8080/?demo (sample data) or http://localhost:8080/ (real sign-in, once `config.js` is filled in).

## Good to know
- Sign-in lasts an hour, then renews itself in the background with a quick redirect.
- To change the shared calendar's name, edit `SHARED_CALENDAR_NAME` in `config.js` **before** first setup.
- Planned next: snap a photo of an appointment card to fill in the details automatically.
