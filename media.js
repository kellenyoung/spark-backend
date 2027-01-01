// Mic and camera on/off buttons, shared by the teacher studio (golive.html)
// and the student class page (join.html). Load after livekit-client.js.
//
// Turning a track off mutes it in LiveKit, which tells everyone else in the
// room. A video that is off shows a "camera off" tile instead of a frozen
// frame, for your own preview and for other people's video.
window.SparkMedia = (function () {
  const ICONS = {
    audio: { on: "🎙️", off: "🔇" },
    video: { on: "📷", off: "🚫" },
  };
  const LABELS = { audio: "Mic", video: "Camera" };

  // Show or hide the "camera off" look on every element a track is attached to.
  function markOff(track, off) {
    (track.attachedElements || []).forEach((el) => el.classList.toggle("is-off", off));
  }

  // Fill `bar` with one toggle per local track (mic first, then camera).
  function controls(bar, tracks) {
    bar.replaceChildren();
    for (const kind of ["audio", "video"]) {
      const track = tracks.find((t) => t.kind === kind);
      if (!track) continue;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "media-btn";
      const show = () => {
        const off = track.isMuted;
        btn.classList.toggle("off", off);
        btn.setAttribute("aria-pressed", String(!off));
        btn.innerHTML = `<span aria-hidden="true">${ICONS[kind][off ? "off" : "on"]}</span>${LABELS[kind]} ${off ? "off" : "on"}`;
        if (kind === "video") markOff(track, off);
      };
      btn.onclick = async () => {
        btn.disabled = true;
        try {
          if (track.isMuted) await track.unmute();
          else await track.mute();
        } catch (err) {
          console.warn("Couldn't switch " + LABELS[kind].toLowerCase() + ":", err);
        }
        btn.disabled = false;
        show();
      };
      show();
      bar.append(btn);
    }
    bar.hidden = !bar.children.length;
  }

  function clear(bar) {
    bar.replaceChildren();
    bar.hidden = true;
  }

  // Keep other people's video in step when they switch their camera.
  function watch(room) {
    const update = (pub) => {
      if (pub && pub.kind === "video" && pub.track) markOff(pub.track, pub.isMuted);
    };
    room.on("trackMuted", update);
    room.on("trackUnmuted", update);
  }

  // For a track that arrives already switched off.
  function attach(track, publication) {
    const el = track.attach();
    if (track.kind === "video" && publication && publication.isMuted) el.classList.add("is-off");
    return el;
  }

  return { controls, clear, watch, attach };
})();
