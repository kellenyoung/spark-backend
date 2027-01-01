// The video stage for a live class, shared by the teacher studio (golive.html)
// and the student class page (join.html). Load after livekit-client.js.
//
// Layout
//   Teacher: students fill the main area as a grid that resizes to fit
//            everyone, with your own camera as the last tile. With no
//            students yet, your camera fills the main area.
//   Student: the teacher fills the main area, your own camera is a small
//            corner preview, and other students are small tiles in a strip
//            below (it scrolls sideways when there are many).
// Every tile shows the person's name and a muted-mic icon when their mic is
// off; a camera that's off shows their initial instead.
//
// The stage is redrawn from the room's current state on every change, so it
// never drifts out of step with who is actually in the class.
window.SparkStage = function (container, opts) {
  const mode = opts.mode; // "teacher" | "student"
  const countBtn = opts.countBtn || null;
  const roster = opts.roster || null;

  let room = null;
  let localTracks = [];
  let localName = "You";
  const tiles = new Map(); // key -> tile element

  const main = el("div", "stage-main");
  const strip = el("div", "stage-strip");
  const audio = el("div", "stage-audio");
  strip.setAttribute("aria-label", "Other students");
  audio.hidden = true;

  // Phones block sound that doesn't start from a tap (for example when a
  // student joins automatically from the waiting room). One tap fixes it.
  const soundBtn = el("button", "sound-btn");
  soundBtn.type = "button";
  soundBtn.hidden = true;
  soundBtn.innerHTML = `<svg class="i" aria-hidden="true"><use href="icons.svg?v=202701011600#volume"/></svg>Tap to turn on sound`;
  soundBtn.onclick = () => {
    audio.querySelectorAll("audio").forEach((a) => a.play().catch(() => {}));
    container.querySelectorAll("video").forEach((v) => v.play().catch(() => {}));
    soundBtn.hidden = true;
  };
  container.append(main, strip, audio, soundBtn);

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  const ICON = (name) => `<svg class="i" aria-hidden="true"><use href="icons.svg?v=202701011600#${name}"/></svg>`;

  function micOffIcon() {
    const i = el("span", "mic-off");
    i.setAttribute("role", "img");
    i.setAttribute("aria-label", "mic off");
    i.innerHTML = ICON("mic-off");
    return i;
  }

  // ---- Who is in the class, in display order ------------------------------

  function remoteInfo(p) {
    const pubs = [...p.tracks.values()];
    const video = pubs.find((x) => x.kind === "video");
    const mic = pubs.find((x) => x.kind === "audio");
    const teacher = p.identity === "teacher";
    return {
      key: p.sid,
      name: p.name || (teacher ? "Teacher" : "Student"),
      teacher,
      videoTrack: video && video.track ? video.track : null,
      camOff: !video || !video.track || video.isMuted,
      micOff: !mic || mic.isMuted,
      audioTrack: mic && mic.track ? mic.track : null,
    };
  }

  function localInfo() {
    const video = localTracks.find((t) => t.kind === "video");
    const mic = localTracks.find((t) => t.kind === "audio");
    return {
      key: "me",
      name: localName,
      self: true,
      teacher: mode === "teacher",
      videoTrack: video || null,
      camOff: !video || video.isMuted,
      micOff: !mic || mic.isMuted,
    };
  }

  // ---- Tiles ----------------------------------------------------------------

  function tileFor(key) {
    let t = tiles.get(key);
    if (!t) {
      t = el("div", "ptile");
      t.append(el("span", "ptile-initial"), el("span", "ptile-name"));
      tiles.set(key, t);
    }
    return t;
  }

  function fill(tile, p) {
    const name = p.name || "";
    tile.querySelector(".ptile-initial").textContent = (name.trim().charAt(0) || "?").toUpperCase();

    const label = tile.querySelector(".ptile-name");
    label.replaceChildren();
    if (p.micOff && !p.waiting) label.append(micOffIcon());
    label.append(el("span", "", p.self ? "You" : p.waiting ? name + " · joining soon" : name));

    // Reuse the element already attached for this track: attaching again
    // would create a second <video> and restart playback.
    let want = null;
    if (p.videoTrack) {
      want = (p.videoTrack.attachedElements || []).find((e) => e.tagName === "VIDEO") || p.videoTrack.attach();
    }
    const current = tile.querySelector("video");
    if (current && current !== want) current.remove();
    if (want && want.parentNode !== tile) tile.insertBefore(want, label);

    tile.classList.toggle("cam-off", !want || p.camOff);
    tile.classList.toggle("self", !!p.self);
    tile.classList.toggle("is-teacher", !!p.teacher);
  }

  // Put `tile` at position `i` in `parent` without moving it if it's already
  // there (moving a playing video can make some browsers pause it).
  function place(parent, tile, i) {
    if (parent.children[i] !== tile) parent.insertBefore(tile, parent.children[i] || null);
  }

  // Choose the column count that gives the biggest tiles for `n` people.
  function layout() {
    const n = main.querySelectorAll(".ptile:not(.pip)").length;
    if (!n) return;
    const W = main.clientWidth, H = main.clientHeight, gap = 8;
    let best = 1, bestSize = 0;
    for (let c = 1; c <= n; c++) {
      const r = Math.ceil(n / c);
      const w = (W - (c - 1) * gap) / c;
      const h = (H - (r - 1) * gap) / r;
      const size = Math.min(w, (h * 4) / 3); // width of a 4:3 tile that fits
      if (size > bestSize) { bestSize = size; best = c; }
    }
    main.style.gridTemplateColumns = `repeat(${best}, minmax(0, 1fr))`;
    main.style.gridTemplateRows = `repeat(${Math.ceil(n / best)}, minmax(0, 1fr))`;
  }

  // ---- Drawing ----------------------------------------------------------------

  function render() {
    const active = !!(room || localTracks.length);
    container.classList.toggle("is-active", active);

    const others = room ? [...room.participants.values()].map(remoteInfo) : [];
    const me = localTracks.length ? localInfo() : null;

    // Other people's sound. Never play your own microphone (echo).
    for (const o of others) {
      if (o.audioTrack && !(o.audioTrack.attachedElements || []).length) audio.append(o.audioTrack.attach());
    }

    let mainList = [], pip = null, stripList = [];
    if (mode === "teacher") {
      const students = others.filter((o) => !o.teacher);
      // Your own camera joins the grid as the last tile, so it never covers a student.
      mainList = me ? [...students, me] : students;
    } else {
      const teacher = others.find((o) => o.teacher) ||
        { key: "waiting", name: opts.teacherName ? opts.teacherName() : "Your teacher", teacher: true, waiting: true, camOff: true };
      mainList = active ? [teacher] : [];
      pip = me;
      stripList = others.filter((o) => !o.teacher);
    }

    const used = new Set();
    mainList.forEach((p, i) => {
      const t = tileFor(p.key); used.add(p.key);
      t.classList.remove("pip");
      fill(t, p); place(main, t, i);
    });
    if (pip) {
      const t = tileFor(pip.key); used.add(pip.key);
      t.classList.add("pip");
      fill(t, pip); place(main, t, mainList.length);
    }
    stripList.forEach((p, i) => {
      const t = tileFor(p.key); used.add(p.key);
      t.classList.remove("pip");
      fill(t, p); place(strip, t, i);
    });
    for (const [key, t] of tiles) {
      if (!used.has(key)) { t.remove(); tiles.delete(key); }
    }
    strip.hidden = !stripList.length;
    main.classList.toggle("solo", mainList.length === 1);
    layout();
    renderRoster(others, me);
  }

  // ---- "Who's here" -----------------------------------------------------------

  function renderRoster(others, me) {
    if (!countBtn) return;
    if (!room) {
      countBtn.hidden = true;
      if (roster) { roster.hidden = true; countBtn.setAttribute("aria-expanded", "false"); }
      return;
    }
    const people = [...others];
    if (me) people.push(me);
    else if (mode === "student") people.push({ key: "me", name: localName, self: true, micOff: true });
    const teacher = people.find((p) => p.teacher);
    const students = people.filter((p) => !p.teacher);

    const n = students.length;
    countBtn.innerHTML = ICON("users") + (n === 1 ? "1 student" : `${n} students`);
    countBtn.hidden = false;
    if (!roster) return;

    roster.replaceChildren(el("h2", "", "In this class"));
    const list = el("ul");
    const row = (p, tag) => {
      const li = el("li");
      const av = el("span", "roster-av", (p.name.trim().charAt(0) || "?").toUpperCase());
      av.setAttribute("aria-hidden", "true");
      li.append(av, el("span", "roster-name", p.self ? p.name + " (you)" : p.name));
      if (tag) li.append(el("span", "roster-tag", tag));
      if (p.micOff) li.append(micOffIcon());
      list.append(li);
    };
    if (teacher) row(teacher, "Teacher");
    students.forEach((p) => row(p));
    roster.append(list);
    if (!n) roster.append(el("p", "roster-empty", "No students yet. Share your class link to invite them."));
  }

  if (countBtn && roster) {
    countBtn.setAttribute("aria-expanded", "false");
    countBtn.addEventListener("click", () => {
      roster.hidden = !roster.hidden;
      countBtn.setAttribute("aria-expanded", String(!roster.hidden));
    });
  }

  addEventListener("resize", layout);

  // ---- Public --------------------------------------------------------------------

  return {
    // Your own camera and mic, and the name shown on your tile.
    setLocal(tracks, name) {
      localTracks = tracks || [];
      if (name) localName = name;
      render();
    },
    // Start following a connected (or connecting) LiveKit room.
    connect(r) {
      room = r;
      const redraw = () => { if (room === r) render(); };
      ["participantConnected", "participantDisconnected", "trackSubscribed", "trackMuted",
        "trackUnmuted", "trackPublished", "trackUnpublished", "participantNameChanged"]
        .forEach((ev) => r.on(ev, redraw));
      r.on("audioPlaybackChanged", (playing) => { if (room === r) soundBtn.hidden = !!playing; });
      r.on("trackUnsubscribed", (track) => {
        track.detach().forEach((e) => e.remove());
        redraw();
      });
      render();
    },
    render,
    // Back to the empty stage (class ended or left).
    reset() {
      room = null;
      localTracks = [];
      for (const t of tiles.values()) t.remove();
      tiles.clear();
      audio.replaceChildren();
      soundBtn.hidden = true;
      main.removeAttribute("style");
      render();
    },
  };
};
