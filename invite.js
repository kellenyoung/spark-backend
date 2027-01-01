// Invite helpers for scheduled classes, shared by create.html and join.html.
// A scheduled class `c` is a row from Supabase spark_classes:
//   { id, title, description, teacher_name, starts_at, duration_minutes }
window.SparkInvite = (function () {
  // The permanent link students open; the class goes live in room "c-<id>".
  function link(id) {
    return new URL(`join.html?room=c-${id}`, location.href).href;
  }

  // "Saturday, January 2 · 10:30 AM PST", in the viewer's own time zone.
  function when(iso) {
    const d = new Date(iso);
    const day = d.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
    const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZoneName: "short" });
    return `${day} · ${time}`;
  }

  // "Sat, Jan 2 · 10:30 AM", for short lists.
  function short(iso) {
    const d = new Date(iso);
    return d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }) + " · " +
      d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }

  // "in 2 days", "in 3 h 20 min", "in 12 minutes", "starting now".
  function until(iso) {
    const mins = Math.ceil((new Date(iso) - Date.now()) / 60000);
    if (mins <= 0) return "starting now";
    if (mins < 60) return mins === 1 ? "in 1 minute" : `in ${mins} minutes`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `in ${hours} h ${mins % 60} min`;
    const days = Math.round(hours / 24);
    return days === 1 ? "tomorrow" : `in ${days} days`;
  }

  function endOf(c) {
    return new Date(new Date(c.starts_at).getTime() + (c.duration_minutes || 60) * 60000);
  }

  // 20270102T183000Z
  const stamp = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

  function details(c) {
    const who = c.teacher_name ? ` with ${c.teacher_name}` : "";
    return `Live class on Spark${who}. Open this link at class time to join: ${link(c.id)}`;
  }

  function googleUrl(c) {
    const p = new URLSearchParams({
      action: "TEMPLATE",
      text: c.title,
      dates: `${stamp(new Date(c.starts_at))}/${stamp(endOf(c))}`,
      details: details(c),
      location: link(c.id),
    });
    return "https://calendar.google.com/calendar/render?" + p.toString();
  }

  // Apple Calendar, Outlook and others open a downloaded .ics file.
  function downloadIcs(c) {
    const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/([,;])/g, "\\$1").replace(/\n/g, "\\n");
    const ics = [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Spark//Class//EN", "BEGIN:VEVENT",
      `UID:${c.id}@joinspark.live`,
      `DTSTAMP:${stamp(new Date())}`,
      `DTSTART:${stamp(new Date(c.starts_at))}`,
      `DTEND:${stamp(endOf(c))}`,
      `SUMMARY:${esc(c.title)}`,
      `DESCRIPTION:${esc(details(c))}`,
      `URL:${link(c.id)}`,
      `LOCATION:${esc(link(c.id))}`,
      "END:VEVENT", "END:VCALENDAR",
    ].join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
    a.download = (c.title || "spark-class").replace(/[^\w-]+/g, "-").toLowerCase() + ".ics";
    document.body.append(a);
    a.click();
    a.remove();
  }

  // A ready-to-send invite, with the time in the sender's time zone.
  function message(c) {
    return [
      `Join me live on Spark: ${c.title}`,
      when(c.starts_at),
      "",
      "It's free and there's nothing to download. Open this link at class time and type your first name to join:",
      link(c.id),
    ].join("\n");
  }

  return { link, when, short, until, googleUrl, downloadIcs, message };
})();
