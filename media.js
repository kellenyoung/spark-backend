// Mic and camera on/off buttons, shared by the teacher studio (golive.html)
// and the student class page (join.html). Load after livekit-client.js.
//
// Turning a track off mutes it in LiveKit, which tells everyone else in the
// room; the stage (stage.js) then shows a camera-off tile or a muted-mic icon.
window.SparkMedia = (function () {
  const ICONS = {
    audio: { on: "mic", off: "mic-off" },
    video: { on: "video", off: "video-off" },
  };
  const icon = (name) => `<svg class="i" aria-hidden="true"><use href="icons.svg?v=202701021000#${name}"/></svg>`;
  const LABELS = { audio: "Mic", video: "Camera" };

  // Fill `bar` with one toggle per local track (mic first, then camera).
  // `onChange` runs after each switch.
  function controls(bar, tracks, onChange) {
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
        btn.innerHTML = `${icon(ICONS[kind][off ? "off" : "on"])}${LABELS[kind]} ${off ? "off" : "on"}`;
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
        if (onChange) onChange();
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

  return { controls, clear };
})();
