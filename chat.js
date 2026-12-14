// In-class chat, shared by golive.html (teacher) and join.html (students).
// Messages go over LiveKit's data channel, so no backend changes are needed.
// Usage: SparkChat.attach(room) once connected; SparkChat.detach() when leaving.
window.SparkChat = (function () {
  const TOPIC = "chat";
  const MAX_LEN = 500;
  let room = null;

  const style = document.createElement("style");
  style.textContent = `
    #spark-chat {
      position: fixed; right: 20px; bottom: 20px; width: 320px; height: 420px;
      display: flex; flex-direction: column; z-index: 1000;
      background: rgba(18,18,18,0.95); border: 1px solid rgba(255,255,255,0.08);
      border-radius: 16px; box-shadow: 0 20px 60px rgba(0,0,0,0.6);
      font-family: -apple-system, BlinkMacSystemFont, sans-serif; text-align: left;
    }
    #spark-chat header {
      padding: 12px 16px; font-weight: 600; color: #fff;
      border-bottom: 1px solid rgba(255,255,255,0.08);
    }
    #spark-chat-log { flex: 1; overflow-y: auto; padding: 12px 16px; }
    #spark-chat .msg { margin-bottom: 10px; font-size: 14px; line-height: 1.4; color: #eaeaea; word-wrap: break-word; }
    #spark-chat .who { display: block; font-size: 12px; color: rgba(255,255,255,0.5); }
    #spark-chat .msg.mine .who { color: #3fd0b6; }
    #spark-chat .note { font-size: 13px; color: rgba(255,255,255,0.4); }
    #spark-chat form { display: flex; gap: 8px; padding: 12px; border-top: 1px solid rgba(255,255,255,0.08); }
    #spark-chat input {
      flex: 1; min-width: 0; padding: 10px 12px; border-radius: 10px; font-size: 14px;
      border: 1px solid rgba(255,255,255,0.12); background: #0b0b0b; color: #fff;
    }
    #spark-chat button {
      padding: 10px 14px; margin: 0; border: none; border-radius: 10px;
      background: #3fd0b6; color: #000; font-weight: 600; cursor: pointer;
    }
    #spark-chat input:disabled, #spark-chat button:disabled { opacity: 0.4; cursor: default; }
    @media (max-width: 600px) {
      #spark-chat { left: 10px; right: 10px; bottom: 10px; width: auto; height: 300px; }
    }
    /* Docked: inside the page layout (pages with #chat-slot) instead of floating. */
    #spark-chat.docked {
      position: sticky; top: 20px; right: auto; bottom: auto; left: auto;
      width: auto; height: min(560px, calc(100vh - 40px)); box-shadow: none;
      background: rgba(255,255,255,0.04);
    }
    @media (max-width: 900px) {
      #spark-chat.docked { position: static; height: 380px; }
    }
  `;
  document.head.appendChild(style);

  const panel = document.createElement("div");
  panel.id = "spark-chat";
  panel.setAttribute("aria-label", "Class chat");
  panel.setAttribute("role", "region");
  panel.innerHTML = `
    <header>Class chat</header>
    <div id="spark-chat-log" role="log" aria-live="polite" aria-label="Chat messages"><p class="note">Chat opens when the class starts.</p></div>
    <form>
      <input type="text" maxlength="${MAX_LEN}" placeholder="Say something…" aria-label="Chat message" disabled />
      <button type="submit" disabled>Send</button>
    </form>
  `;
  // Dock into the page's chat slot if it has one; otherwise float bottom-right.
  const slot = document.getElementById("chat-slot");
  if (slot) {
    panel.classList.add("docked");
    slot.appendChild(panel);
  } else {
    document.body.appendChild(panel);
  }

  const log = panel.querySelector("#spark-chat-log");
  const form = panel.querySelector("form");
  const input = panel.querySelector("input");
  const sendBtn = panel.querySelector("button");

  // The server gives the teacher the identity "teacher" (students can't get
  // it); students' names come from their token's display name.
  function label(participant) {
    if (!participant) return "Someone";
    if (participant.identity === "teacher") return "Teacher";
    return participant.name || "Student";
  }

  function add(who, text, mine) {
    const row = document.createElement("div");
    row.className = "msg" + (mine ? " mine" : "");
    const name = document.createElement("span");
    name.className = "who";
    name.textContent = who;
    const body = document.createElement("span");
    body.textContent = text; // textContent, never innerHTML: messages are untrusted
    row.append(name, body);
    log.appendChild(row);
    log.scrollTop = log.scrollHeight;
  }

  function setEnabled(on) {
    input.disabled = !on;
    sendBtn.disabled = !on;
  }

  function onData(payload, participant, kind, topic) {
    if (topic !== TOPIC) return;
    let msg;
    try {
      msg = JSON.parse(new TextDecoder().decode(payload));
    } catch {
      return;
    }
    if (typeof msg.text !== "string" || !msg.text.trim()) return;
    add(label(participant), msg.text.slice(0, MAX_LEN), false);
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = input.value.trim().slice(0, MAX_LEN);
    if (!text || !room) return;
    try {
      const data = new TextEncoder().encode(JSON.stringify({ text }));
      // The bundled livekit-client.js uses the older publishData(data, kind, options)
      // form. If the library is upgraded to 2.x, change to (data, { reliable: true, topic }).
      await room.localParticipant.publishData(data, LivekitClient.DataPacket_Kind.RELIABLE, { topic: TOPIC });
      add("You", text, true);
      input.value = "";
    } catch (err) {
      console.error("Chat send failed:", err);
    }
  });

  return {
    attach(r) {
      room = r;
      log.innerHTML = "";
      room.on(LivekitClient.RoomEvent.DataReceived, onData);
      setEnabled(true);
      input.focus();
    },
    detach() {
      if (room) room.off(LivekitClient.RoomEvent.DataReceived, onData);
      room = null;
      setEnabled(false);
      log.innerHTML = '<p class="note">Class ended.</p>';
    },
  };
})();
