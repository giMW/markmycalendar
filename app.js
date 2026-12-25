/* MarkmyCalendar: a shared appointment calendar stored in Google Calendar.
 *
 * - Shared appointments live in one Google calendar ("Our Calendar") that both of you can edit.
 * - Private appointments live in each person's own main Google calendar, which only they see.
 * - Reminders are Google Calendar reminders, so they pop up without this app open. Google keeps them
 *   private to each person, so the app turns them on separately in each person's account.
 * - Open with ?demo in the address to try the app with sample data and no sign-in.
 */
(() => {
  "use strict";

  const CFG = window.APP_CONFIG;
  const API = "https://www.googleapis.com/calendar/v3";
  const SCOPE = "https://www.googleapis.com/auth/calendar";
  const DEMO = new URLSearchParams(location.search).has("demo");
  const PREFIX = DEMO ? "mmc.demo." : "mmc.";

  const $ = (s, root = document) => root.querySelector(s);
  const store = {
    get(k, d = null) {
      try { const v = localStorage.getItem(PREFIX + k); return v === null ? d : JSON.parse(v); }
      catch { return d; }
    },
    set(k, v) { localStorage.setItem(PREFIX + k, JSON.stringify(v)); },
    del(k) { localStorage.removeItem(PREFIX + k); },
  };
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // ---------- Dates ----------
  const pad = (n) => String(n).padStart(2, "0");
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const parseYmd = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const startOfMonth = (d) => new Date(d.getFullYear(), d.getMonth(), 1);
  const sameDay = (a, b) => ymd(a) === ymd(b);
  const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
  const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
  const monthFmt = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

  function dayLabel(d) {
    const today = startOfDay(new Date());
    if (sameDay(d, today)) return "Today";
    if (sameDay(d, addDays(today, 1))) return "Tomorrow";
    return dayFmt.format(d);
  }

  // ---------- Toast ----------
  let toastTimer;
  function toast(msg, ms = 2500) {
    const t = $("#toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), ms);
  }

  // ---------- Google sign-in (OAuth redirect, works inside a home-screen app) ----------
  const redirectUri = () => location.origin + location.pathname;

  function signIn(silent = false) {
    const st = Math.random().toString(36).slice(2) + Date.now().toString(36);
    sessionStorage.setItem("mmc.oauthState", st);
    const p = new URLSearchParams({
      client_id: CFG.GOOGLE_CLIENT_ID,
      redirect_uri: redirectUri(),
      response_type: "token",
      scope: SCOPE,
      include_granted_scopes: "true",
      state: st,
    });
    const hint = store.get("email");
    if (hint) p.set("login_hint", hint);
    if (silent) p.set("prompt", "none");
    location.assign("https://accounts.google.com/o/oauth2/v2/auth?" + p);
  }

  // Reads the sign-in result or an invite link from the address (#...).
  function readHash() {
    if (!location.hash) return;
    const h = new URLSearchParams(location.hash.slice(1));
    const clean = () => history.replaceState(null, "", location.pathname + location.search);
    if (h.has("join")) {
      store.set("pendingJoin", { id: h.get("join"), me: h.get("me") || "", partner: h.get("partner") || "" });
      clean();
    } else if (h.has("access_token") || h.has("error")) {
      const ok = h.get("state") && h.get("state") === sessionStorage.getItem("mmc.oauthState");
      clean();
      if (!ok) return;
      if (h.get("access_token")) {
        store.set("token", { value: h.get("access_token"), exp: Date.now() + (Number(h.get("expires_in") || 3600) - 60) * 1000 });
        store.del("authError");
      } else {
        store.set("authError", h.get("error"));
      }
    }
  }

  const tokenValid = (minMs = 0) => { const t = store.get("token"); return t && t.exp - minMs > Date.now(); };

  function reauth() {
    // Silent renewal if we've signed in before; otherwise show the sign-in screen.
    if (store.get("email") && !store.get("authError")) signIn(true);
    else renderSignIn();
  }

  // ---------- Google Calendar backend ----------
  const enc = encodeURIComponent;
  const google = {
    async call(path, { method = "GET", query, body } = {}) {
      if (!tokenValid()) { reauth(); throw new Error("Signing in again…"); }
      const url = new URL(API + path);
      if (query) for (const [k, v] of Object.entries(query)) if (v != null) url.searchParams.set(k, v);
      const r = await fetch(url, {
        method,
        headers: { Authorization: "Bearer " + store.get("token").value, ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (r.status === 401) { store.del("token"); reauth(); throw new Error("Signing in again…"); }
      if (!r.ok) {
        let msg = r.statusText;
        try { msg = (await r.json()).error.message; } catch {}
        const e = new Error(msg); e.status = r.status; throw e;
      }
      return r.status === 204 ? null : r.json();
    },
    async calendars() {
      const out = []; let pageToken;
      do {
        const r = await this.call("/users/me/calendarList", { query: { pageToken, minAccessRole: "writer" } });
        out.push(...r.items); pageToken = r.nextPageToken;
      } while (pageToken);
      return out;
    },
    createShared: (name) => google.call("/calendars", { method: "POST", body: { summary: name, timeZone: tz } }).then((c) => c.id),
    share: (calId, email) => google.call(`/calendars/${enc(calId)}/acl`, {
      method: "POST", query: { sendNotifications: "true" }, body: { role: "writer", scope: { type: "user", value: email } },
    }),
    acl: (calId) => google.call(`/calendars/${enc(calId)}/acl`).then((r) => r.items || []),
    setDefaultReminders: (calId, defaultReminders) => google.call(`/users/me/calendarList/${enc(calId)}`, { method: "PATCH", body: { defaultReminders } }),
    async join(calId) {
      try { await this.call("/users/me/calendarList", { method: "POST", body: { id: calId } }); }
      catch (e) { if (e.status !== 409) throw e; } // 409 = already in your list
    },
    async list(calId, from, to) {
      const out = []; let pageToken;
      do {
        const r = await this.call(`/calendars/${enc(calId)}/events`, {
          query: { timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents: "true", orderBy: "startTime", maxResults: 250, pageToken },
        });
        out.push(...r.items); pageToken = r.nextPageToken;
      } while (pageToken);
      return out.filter((e) => e.status !== "cancelled");
    },
    insert: (calId, body) => google.call(`/calendars/${enc(calId)}/events`, { method: "POST", body }),
    patch: (calId, id, body) => google.call(`/calendars/${enc(calId)}/events/${enc(id)}`, { method: "PATCH", body }),
    move: (calId, id, dest) => google.call(`/calendars/${enc(calId)}/events/${enc(id)}/move`, { method: "POST", query: { destination: dest } }),
    remove: (calId, id) => google.call(`/calendars/${enc(calId)}/events/${enc(id)}`, { method: "DELETE" }),
  };

  // ---------- Demo backend (in-memory sample data, no Google account) ----------
  const demo = (() => {
    const cals = { primary: [], shared: [] };
    let n = 1;
    const at = (days, h, m = 0) => { const d = addDays(startOfDay(new Date()), days); d.setHours(h, m); return d; };
    const timed = (title, s, mins, extra = {}) => ({
      id: "d" + n++, summary: title, start: { dateTime: s.toISOString() }, end: { dateTime: new Date(+s + mins * 60000).toISOString() },
      reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 7200 }, { method: "popup", minutes: 60 }] }, ...extra,
    });
    const forWho = (w) => ({ extendedProperties: { shared: { mmcFor: w } } });
    cals.shared.push(
      timed("Dentist cleaning", at(1, 9, 30), 60, { location: "Bright Smile Dental", ...forWho("Me") }),
      timed("Eye exam", at(3, 14), 45, forWho("Partner")),
      timed("Dinner with the Parks", at(5, 18, 30), 120, { location: "Luigi's", ...forWho("Both") }),
      timed("Car service", at(9, 8), 90, forWho("Me")),
      timed("Hair appointment", at(12, 11), 60, forWho("Partner")),
      { id: "d" + n++, summary: "Mom's birthday", start: { date: ymd(at(15, 0)) }, end: { date: ymd(at(16, 0)) }, ...forWho("Both") },
    );
    cals.primary.push(timed("Doctor follow-up", at(7, 10), 30, { description: "Bring insurance card" }));
    const key = (c) => (c === "primary" ? "primary" : "shared");
    const find = (c, id) => cals[key(c)].findIndex((e) => e.id === id);
    const merge = (a, b) => { for (const [k, v] of Object.entries(b)) a[k] = v && typeof v === "object" && !Array.isArray(v) ? { ...(a[k] || {}), ...v } : v; return a; };
    return {
      async calendars() { return [{ id: "primary", primary: true }, { id: "shared", summary: CFG.SHARED_CALENDAR_NAME, accessRole: "owner" }]; },
      async createShared() { return "shared"; },
      async share(c, email) { this._shared = [...(this._shared || []), email]; },
      async acl() { return (this._shared || []).map((v) => ({ role: "writer", scope: { type: "user", value: v } })); },
      async join() {},
      async setDefaultReminders() {},
      async list(c, from, to) {
        return cals[key(c)].filter((e) => {
          const s = e.start.dateTime ? new Date(e.start.dateTime) : parseYmd(e.start.date);
          return s >= from && s < to;
        });
      },
      async insert(c, body) { const e = { ...body, id: "d" + n++ }; cals[key(c)].push(e); return e; },
      async patch(c, id, body) { return merge(cals[key(c)][find(c, id)], body); },
      async move(c, id, dest) { const [e] = cals[key(c)].splice(find(c, id), 1); cals[key(dest)].push(e); return e; },
      async remove(c, id) { cals[key(c)].splice(find(c, id), 1); },
    };
  })();

  const backend = DEMO ? demo : google;

  // ---------- App state ----------
  const state = {
    view: "upcoming",
    month: startOfMonth(new Date()),
    selectedDay: startOfDay(new Date()),
    events: [],
    sharedId: null,
  };
  const myName = () => store.get("myName", "Me");
  const partnerName = () => store.get("partnerName", "Partner");

  function normalize(e, calId, isPrivate) {
    const allDay = !!e.start.date;
    const start = allDay ? parseYmd(e.start.date) : new Date(e.start.dateTime);
    const end = allDay ? parseYmd(e.end.date) : new Date(e.end.dateTime);
    const forWho = isPrivate ? myName() : e.extendedProperties?.shared?.mmcFor || "";
    return { id: e.id, calId, isPrivate, allDay, start, end, forWho, title: e.summary || "(No title)", location: e.location || "", notes: e.description || "", raw: e };
  }

  function colorClass(ev) {
    if (ev.isPrivate) return "c-me";
    if (ev.forWho === myName()) return "c-me";
    if (ev.forWho === partnerName()) return "c-partner";
    return "c-both";
  }

  async function load(from, to) {
    const [priv, shared] = await Promise.all([
      backend.list("primary", from, to),
      state.sharedId ? backend.list(state.sharedId, from, to) : [],
    ]);
    state.events = [
      ...priv.map((e) => normalize(e, "primary", true)),
      ...shared.map((e) => normalize(e, state.sharedId, false)),
    ].sort((a, b) => a.start - b.start || a.allDay - b.allDay);
  }

  // ---------- Reminders for appointments the other person added ----------
  const popup = (minutes) => ({ method: "popup", minutes });
  const ALL_DAY_SECOND = 15 * 60; // day before, 9 AM

  // Once per person: give the shared calendar default reminders in this person's own account.
  // Reminders they already chose in Google Calendar are left alone.
  async function ensureDefaultReminders(shared) {
    if (store.get("remindersFor") === shared.id) return;
    try {
      if (!shared.defaultReminders?.length) {
        await backend.setDefaultReminders(shared.id, [popup(CFG.FIRST_REMINDER_MINUTES), popup(CFG.DEFAULT_SECOND_REMINDER_MINUTES)]);
      }
      store.set("remindersFor", shared.id);
    } catch (e) { toast("Couldn't turn on reminders: " + e.message, 4000); }
  }

  // Calendar defaults may not cover all-day appointments, so set those one by one for this person.
  // Repeating ones are skipped: changing a single date would split it from its series.
  const remindersTried = new Set();
  async function ensureAllDayReminders() {
    const todo = state.events.filter((e) => !e.isPrivate && e.allDay && e.start > new Date()
      && e.raw.reminders?.useDefault && !e.raw.recurringEventId && !remindersTried.has(e.id));
    for (const e of todo) {
      remindersTried.add(e.id);
      try {
        await backend.patch(e.calId, e.id, { reminders: { useDefault: false, overrides: [popup(CFG.FIRST_REMINDER_MINUTES), popup(ALL_DAY_SECOND)] } });
      } catch (err) { console.warn("Couldn't set all-day reminder", err); }
    }
  }

  // ---------- Screens ----------
  const main = () => $("#main");

  function showChrome(on) {
    $("#tabbar").hidden = !on;
    $("#settingsBtn").hidden = !on;
  }

  function renderMessage(html) {
    showChrome(false);
    main().innerHTML = `<section class="card center">${html}</section>`;
  }

  function renderSignIn() {
    const err = store.get("authError");
    renderMessage(`
      <div class="big-emoji">📅</div>
      <h2>Welcome</h2>
      <p>Sign in with your Google account to see and add your appointments.</p>
      ${err ? `<p class="muted">Last sign-in didn't finish (${esc(err)}). Please try again.</p>` : ""}
      <button class="btn primary" id="signInBtn">Sign in with Google</button>
      <p class="muted small"><a href="?demo">Try it with sample data first</a></p>`);
    $("#signInBtn").onclick = () => { store.del("authError"); signIn(false); };
  }

  function renderSetup() {
    renderMessage(`
      <div class="big-emoji">👋</div>
      <h2>Let's set up your shared calendar</h2>
      <p>Only one of you does this. The other joins with the invite link from Settings.</p>
      <label>Your name<input id="sMy" value="${esc(store.get("myName", ""))}" placeholder="e.g. Jim"></label>
      <label>Your partner's name<input id="sPartner" value="${esc(store.get("partnerName", ""))}" placeholder="e.g. Ann"></label>
      <button class="btn primary" id="createBtn">Create "${esc(CFG.SHARED_CALENDAR_NAME)}"</button>
      <p class="muted small">Already got an invite link? Open that link on this phone instead.</p>`);
    $("#createBtn").onclick = async (ev) => {
      const me = $("#sMy").value.trim(), partner = $("#sPartner").value.trim();
      if (!me || !partner) return toast("Please enter both names");
      ev.target.disabled = true;
      try {
        store.set("myName", me); store.set("partnerName", partner);
        state.sharedId = await backend.createShared(CFG.SHARED_CALENDAR_NAME);
        store.set("sharedId", state.sharedId);
        toast("Shared calendar created! Next: invite your partner in Settings.", 4000);
        startApp();
      } catch (e) { toast(e.message); ev.target.disabled = false; }
    };
  }

  function eventRow(ev, showDate = false) {
    const when = ev.allDay ? "All day" : timeFmt.format(ev.start);
    return `
      <button class="event ${colorClass(ev)}" data-id="${esc(ev.id)}" data-cal="${esc(ev.calId)}">
        <span class="bar"></span>
        <span class="time">${showDate ? esc(dayFmt.format(ev.start)) + "<br>" : ""}${esc(when)}</span>
        <span class="body">
          <span class="title">${ev.isPrivate ? "🔒 " : ""}${esc(ev.title)}</span>
          <span class="meta">${[ev.isPrivate ? "Private" : ev.forWho ? "For " + ev.forWho : "", ev.location].filter(Boolean).map(esc).join(" · ")}</span>
        </span>
      </button>`;
  }

  function bindEventRows(root) {
    root.querySelectorAll(".event").forEach((b) => {
      b.onclick = () => openEditor(state.events.find((e) => e.id === b.dataset.id && e.calId === b.dataset.cal));
    });
  }

  function legend() {
    return `<div class="legend">
      <span class="c-me"><i></i>${esc(myName())}</span>
      <span class="c-partner"><i></i>${esc(partnerName())}</span>
      <span class="c-both"><i></i>Both</span>
    </div>`;
  }

  async function renderUpcoming() {
    main().innerHTML = `<div class="loading">Loading…</div>`;
    const from = startOfDay(new Date());
    await load(from, addDays(from, 90));
    const upcoming = state.events.filter((e) => e.end > new Date() || e.allDay);
    if (!upcoming.length) {
      main().innerHTML = legend() + `<section class="card center"><p>No appointments in the next 90 days.</p><p class="muted">Tap ＋ to add one.</p></section>`;
      return;
    }
    let html = legend(), lastDay = "";
    for (const ev of upcoming) {
      const k = ymd(ev.start);
      if (k !== lastDay) { html += `<h3 class="day-head">${esc(dayLabel(ev.start))}</h3>`; lastDay = k; }
      html += eventRow(ev);
    }
    main().innerHTML = html;
    bindEventRows(main());
  }

  async function renderMonth() {
    const m = state.month;
    const gridStart = addDays(m, -m.getDay());
    const gridEnd = addDays(gridStart, 42);
    main().innerHTML = `<div class="loading">Loading…</div>`;
    await load(gridStart, gridEnd);
    const byDay = {};
    for (const ev of state.events) {
      // An appointment spanning several days shows on each of them.
      for (let d = startOfDay(ev.start); d < ev.end || sameDay(d, ev.start); d = addDays(d, 1)) {
        (byDay[ymd(d)] ||= []).push(ev);
        if (!ev.allDay) break;
      }
    }
    const today = ymd(new Date());
    let cells = "";
    for (let i = 0; i < 42; i++) {
      const d = addDays(gridStart, i), k = ymd(d), evs = byDay[k] || [];
      cells += `<button class="day ${d.getMonth() !== m.getMonth() ? "other" : ""} ${k === today ? "today" : ""} ${k === ymd(state.selectedDay) ? "sel" : ""}" data-day="${k}">
        <span class="num">${d.getDate()}</span>
        <span class="dots">${evs.slice(0, 4).map((e) => `<i class="${colorClass(e)}"></i>`).join("")}</span>
      </button>`;
    }
    const sel = byDay[ymd(state.selectedDay)] || [];
    main().innerHTML = `
      <div class="month-head">
        <button class="icon-btn" id="prevM" aria-label="Previous month">‹</button>
        <h2>${esc(monthFmt.format(m))}</h2>
        <button class="icon-btn" id="nextM" aria-label="Next month">›</button>
      </div>
      <div class="weekdays">${["S", "M", "T", "W", "T", "F", "S"].map((w) => `<span>${w}</span>`).join("")}</div>
      <div class="grid">${cells}</div>
      <h3 class="day-head">${esc(dayLabel(state.selectedDay))}</h3>
      <div id="dayList">${sel.length ? sel.map((e) => eventRow(e)).join("") : `<p class="muted pad">Nothing scheduled.</p>`}</div>`;
    $("#prevM").onclick = () => { state.month = new Date(m.getFullYear(), m.getMonth() - 1, 1); state.selectedDay = state.month; render(); };
    $("#nextM").onclick = () => { state.month = new Date(m.getFullYear(), m.getMonth() + 1, 1); state.selectedDay = state.month; render(); };
    main().querySelectorAll(".day").forEach((b) => (b.onclick = () => {
      state.selectedDay = parseYmd(b.dataset.day);
      if (state.selectedDay.getMonth() !== m.getMonth()) state.month = startOfMonth(state.selectedDay);
      render();
    }));
    bindEventRows(main());
  }

  async function render() {
    showChrome(true);
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.view === state.view));
    try {
      if (state.view === "month") await renderMonth();
      else await renderUpcoming();
      ensureAllDayReminders();
    } catch (e) {
      main().innerHTML = `<section class="card center"><p>Couldn't load appointments.</p><p class="muted">${esc(e.message)}</p><button class="btn" id="retry">Try again</button></section>`;
      $("#retry").onclick = render;
    }
  }

  // ---------- Bottom sheet ----------
  function openSheet(html) {
    $("#sheetPanel").innerHTML = html;
    $("#sheet").hidden = false;
    document.body.classList.add("no-scroll");
  }
  function closeSheet() {
    $("#sheet").hidden = true;
    document.body.classList.remove("no-scroll");
  }

  // ---------- Add / edit appointment ----------
  const SECOND_REMINDERS = [[30, "30 minutes before"], [60, "1 hour before"], [120, "2 hours before"], [1440, "1 day before"], [0, "No second reminder"]];

  function openEditor(ev) {
    // Renew sign-in before typing, so an expired session can't lose the form.
    if (!DEMO && !tokenValid(10 * 60 * 1000)) return signIn(true);

    const isNew = !ev;
    const base = state.view === "month" ? state.selectedDay : new Date();
    const startD = ev ? ev.start : (() => { const d = new Date(base); d.setHours(new Date().getHours() + 1, 0, 0, 0); return d; })();
    const endD = ev ? (ev.allDay ? startD : ev.end) : new Date(+startD + 3600000);
    const overrides = ev?.raw.reminders?.overrides || [];
    const second = ev && !ev.raw.reminders?.useDefault ? (overrides.find((o) => o.minutes !== CFG.FIRST_REMINDER_MINUTES)?.minutes ?? 0) : CFG.DEFAULT_SECOND_REMINDER_MINUTES;
    const forWho = ev ? ev.forWho : myName();
    const people = [myName(), partnerName(), "Both"];

    openSheet(`
      <form id="evForm" class="form">
        <div class="sheet-head">
          <button type="button" class="link" data-close>Cancel</button>
          <h2>${isNew ? "New appointment" : "Edit appointment"}</h2>
          <button type="submit" class="link strong">Save</button>
        </div>
        <label>What<input name="title" required value="${esc(ev?.title)}" placeholder="e.g. Dentist"></label>

        <div class="seg" role="radiogroup" aria-label="Who can see it">
          <label><input type="radio" name="vis" value="shared" ${!ev?.isPrivate ? "checked" : ""}><span>👥 Shared</span></label>
          <label><input type="radio" name="vis" value="private" ${ev?.isPrivate ? "checked" : ""}><span>🔒 Only me</span></label>
        </div>

        <label id="forRow">Who's it for
          <select name="forWho">${people.map((p) => `<option ${p === forWho ? "selected" : ""}>${esc(p)}</option>`).join("")}</select>
        </label>

        <label>Date<input type="date" name="date" required value="${ymd(startD)}"></label>
        <label class="check"><input type="checkbox" name="allDay" ${ev?.allDay ? "checked" : ""}> All day</label>
        <div class="row" id="timeRow">
          <label>Starts<input type="time" name="start" value="${hm(startD)}"></label>
          <label>Ends<input type="time" name="end" value="${hm(endD)}"></label>
        </div>

        <label>Where<input name="location" value="${esc(ev?.location)}" placeholder="Optional"></label>
        <label>Notes<textarea name="notes" rows="3" placeholder="Optional, e.g. bring insurance card">${esc(ev?.notes)}</textarea></label>

        <div class="reminders">
          <div>🔔 Reminder 5 days before <span class="muted">(always on)</span></div>
          <label id="secondRow">Second reminder
            <select name="second">${SECOND_REMINDERS.map(([m, t]) => `<option value="${m}" ${m === second ? "selected" : ""}>${t}</option>`).join("")}</select>
          </label>
          <div class="muted small">These reminders are only for you. ${esc(partnerName())} gets their own for shared appointments.</div>
          <div id="allDayNote" class="muted small">All-day appointments also get a reminder the day before at 9 AM.</div>
        </div>

        ${isNew ? "" : `<button type="button" class="btn danger" id="delBtn">Delete appointment</button>`}
      </form>`);

    const f = $("#evForm");
    const sync = () => {
      const allDay = f.allDay.checked;
      $("#timeRow").hidden = allDay;
      $("#secondRow").hidden = allDay;
      $("#allDayNote").hidden = !allDay;
      $("#forRow").hidden = f.vis.value === "private";
    };
    f.allDay.onchange = sync;
    f.querySelectorAll("[name=vis]").forEach((r) => (r.onchange = sync));
    f.start.onchange = () => {
      // Keep the same length when the start time moves.
      const [h, m] = f.start.value.split(":").map(Number);
      const d = new Date(2000, 0, 1, h, m + 60);
      if (f.end.value <= f.start.value) f.end.value = hm(d);
    };
    sync();

    f.onsubmit = async (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(f));
      data.allDay = f.allDay.checked;
      if (!data.allDay && data.end <= data.start) {
        const [h, m] = data.start.split(":").map(Number);
        data.end = hm(new Date(2000, 0, 1, h, m + 60));
      }
      f.querySelector("[type=submit]").disabled = true;
      try {
        await saveEvent(ev, data);
        closeSheet();
        toast(isNew ? "Appointment added" : "Saved");
        render();
      } catch (err) {
        toast("Couldn't save: " + err.message, 4000);
        f.querySelector("[type=submit]").disabled = false;
      }
    };

    if (!isNew) {
      $("#delBtn").onclick = async () => {
        if (!confirm(`Delete "${ev.title}"?`)) return;
        try {
          await backend.remove(ev.calId, ev.id);
          closeSheet(); toast("Deleted"); render();
        } catch (err) { toast("Couldn't delete: " + err.message, 4000); }
      };
    }
  }

  function toGoogle(d) {
    const overrides = [{ method: "popup", minutes: CFG.FIRST_REMINDER_MINUTES }];
    const body = {
      summary: d.title.trim(),
      location: d.location.trim(),
      description: d.notes.trim(),
      reminders: { useDefault: false, overrides },
    };
    if (d.vis === "shared") body.extendedProperties = { shared: { mmcFor: d.forWho } };
    if (d.allDay) {
      body.start = { date: d.date, dateTime: null, timeZone: null };
      body.end = { date: ymd(addDays(parseYmd(d.date), 1)), dateTime: null, timeZone: null };
      overrides.push({ method: "popup", minutes: ALL_DAY_SECOND });
    } else {
      body.start = { dateTime: `${d.date}T${d.start}:00`, timeZone: tz, date: null };
      body.end = { dateTime: `${d.date}T${d.end}:00`, timeZone: tz, date: null };
      const s = Number(d.second);
      if (s > 0 && s !== CFG.FIRST_REMINDER_MINUTES) overrides.push({ method: "popup", minutes: s });
    }
    return body;
  }

  async function saveEvent(ev, data) {
    const dest = data.vis === "private" ? "primary" : state.sharedId;
    if (!dest) throw new Error("Shared calendar isn't set up yet");
    const body = toGoogle(data);
    if (!ev) {
      // New events: leave out the null fields that only matter when editing.
      for (const k of ["start", "end"]) for (const f of Object.keys(body[k])) if (body[k][f] === null) delete body[k][f];
      return backend.insert(dest, body);
    }
    let calId = ev.calId;
    if (calId !== dest) { await backend.move(calId, ev.id, dest); calId = dest; }
    return backend.patch(calId, ev.id, body);
  }

  // ---------- Settings ----------
  function openSettings() {
    const owner = store.get("sharedOwner", false);
    openSheet(`
      <form id="setForm" class="form">
        <div class="sheet-head">
          <button type="button" class="link" data-close>Close</button>
          <h2>Settings</h2>
          <button type="submit" class="link strong">Save</button>
        </div>
        <label>Your name<input name="myName" value="${esc(myName())}"></label>
        <label>Your partner's name<input name="partnerName" value="${esc(partnerName())}"></label>

        <h3>Invite your partner</h3>
        ${owner || DEMO ? `
          <p class="muted small">Enter their Google (Gmail) address. They'll get edit access to "${esc(CFG.SHARED_CALENDAR_NAME)}", then open the invite link on their phone.</p>
          <div id="sharedWith" class="small"></div>
          <label>Partner's Gmail address<input type="email" name="partnerEmail" value="${esc(store.get("partnerEmail", ""))}" placeholder="name@gmail.com"></label>
          <button type="button" class="btn" id="inviteBtn">Share calendar &amp; get invite link</button>
          <div id="inviteOut"></div>` :
          `<p class="muted small">You joined a calendar your partner shared, so you're all set.</p>`}

        <h3>Account</h3>
        <p class="muted small">${DEMO ? "Demo mode: sample data, nothing is saved to Google." : "Signed in as " + esc(store.get("email", ""))}</p>
        <button type="button" class="btn" id="signOutBtn">${DEMO ? "Leave demo" : "Sign out"}</button>
      </form>`);

    const f = $("#setForm");
    f.onsubmit = (e) => {
      e.preventDefault();
      store.set("myName", f.myName.value.trim() || "Me");
      store.set("partnerName", f.partnerName.value.trim() || "Partner");
      if (f.partnerEmail?.value.trim()) store.set("partnerEmail", f.partnerEmail.value.trim());
      closeSheet(); toast("Saved"); render();
    };

    // Show who already has access to the shared calendar (from Google, so it's always accurate).
    const showSharedWith = async () => {
      const box = $("#sharedWith");
      if (!box) return;
      try {
        const people = (await backend.acl(state.sharedId))
          .filter((a) => a.scope?.type === "user" && a.role !== "owner" && a.scope.value !== store.get("email"))
          .map((a) => a.scope.value);
        box.innerHTML = people.length
          ? `<p>✅ Shared with: <strong>${people.map(esc).join(", ")}</strong></p>`
          : `<p class="muted">Not shared with anyone yet.</p>`;
      } catch { box.innerHTML = ""; }
    };
    showSharedWith();
    $("#inviteBtn") && ($("#inviteBtn").onclick = async () => {
      const email = f.partnerEmail.value.trim();
      if (!/^\S+@\S+\.\S+$/.test(email)) return toast("Please enter a valid email");
      try {
        await backend.share(state.sharedId, email);
        store.set("partnerEmail", email);
        showSharedWith();
        const link = `${redirectUri()}#join=${enc(state.sharedId)}&me=${enc(f.partnerName.value.trim())}&partner=${enc(f.myName.value.trim())}`;
        $("#inviteOut").innerHTML = `
          <p class="small">Shared! Send this link to your partner and have them open it on their phone:</p>
          <textarea readonly rows="3" class="small">${esc(link)}</textarea>
          <button type="button" class="btn primary" id="sendLink">Send link…</button>`;
        $("#sendLink").onclick = async () => {
          if (navigator.share) { try { await navigator.share({ title: "Join our calendar", url: link }); } catch {} }
          else { await navigator.clipboard.writeText(link); toast("Link copied"); }
        };
      } catch (e) { toast("Couldn't share: " + e.message, 4000); }
    });
    $("#signOutBtn").onclick = () => {
      if (DEMO) { location.href = redirectUri(); return; }
      const t = store.get("token");
      if (t) fetch("https://oauth2.googleapis.com/revoke?token=" + enc(t.value), { method: "POST" }).catch(() => {});
      ["token", "email", "sharedId", "sharedOwner", "remindersFor"].forEach((k) => store.del(k));
      location.href = redirectUri();
    };
  }

  // ---------- Startup ----------
  async function startApp() {
    try {
      const cals = await backend.calendars();
      const primary = cals.find((c) => c.primary);
      if (primary && !DEMO) store.set("email", primary.id);

      const pending = store.get("pendingJoin");
      if (pending) {
        await backend.join(pending.id);
        if (pending.me) store.set("myName", pending.me);
        if (pending.partner) store.set("partnerName", pending.partner);
        store.set("sharedId", pending.id);
        store.set("sharedOwner", false);
        store.del("pendingJoin");
        toast("You've joined the shared calendar!", 3500);
      }

      // Find the shared calendar: saved id first, then by name.
      let shared = cals.find((c) => c.id === store.get("sharedId"));
      if (!shared && pending) shared = { id: pending.id, accessRole: "writer" };
      if (!shared) shared = cals.find((c) => c.summary === CFG.SHARED_CALENDAR_NAME);
      if (!shared) { state.sharedId = store.get("sharedId"); if (!state.sharedId) return renderSetup(); }
      else {
        state.sharedId = shared.id;
        store.set("sharedId", shared.id);
        if (!pending) store.set("sharedOwner", shared.accessRole === "owner");
        ensureDefaultReminders(shared);
      }
      render();
    } catch (e) {
      if (e.message !== "Signing in again…") renderMessage(`<p>Something went wrong.</p><p class="muted">${esc(e.message)}</p><button class="btn" onclick="location.reload()">Try again</button>`);
    }
  }

  function init() {
    $("#settingsBtn").onclick = openSettings;
    $("#addBtn").onclick = () => openEditor(null);
    document.querySelectorAll(".tab").forEach((t) => (t.onclick = () => { state.view = t.dataset.view; render(); }));
    $("#sheet").addEventListener("click", (e) => { if (e.target.closest("[data-close]")) closeSheet(); });
    // Refresh when coming back to the app, so the other person's changes show up.
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && !$("#tabbar").hidden && $("#sheet").hidden) render();
    });
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

    if (DEMO) {
      if (!store.get("myName")) { store.set("myName", "Me"); store.set("partnerName", "Partner"); }
      $("#title").textContent = "Our Calendar (demo)";
      return startApp();
    }
    readHash();
    if (!CFG.GOOGLE_CLIENT_ID || CFG.GOOGLE_CLIENT_ID.startsWith("PASTE_")) {
      return renderMessage(`<h2>Almost there</h2><p>Add your Google Client ID to <code>config.js</code> (see README.md).</p><p class="muted small"><a href="?demo">Try the demo meanwhile</a></p>`);
    }
    if (!tokenValid()) return reauth();
    startApp();
  }

  init();
})();
