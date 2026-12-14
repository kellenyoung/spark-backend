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
      position: fixed; right: 20px; bottom: 20px; width: 340px; height: 440px;
      display: flex; flex-direction: column; z-index: 1000; overflow: hidden;
      background: #fffcf7; border: 1px solid #e7dccb; color: #1f2b25;
      border-radius: 24px; box-shadow: 0 2px 6px rgba(48,36,20,0.05), 0 18px 50px rgba(48,36,20,0.12);
      font-family: "Inter", -apple-system, BlinkMacSystemFont, sans-serif; text-align: left;
    }
    #spark-chat header {
      display: flex; align-items: center; gap: 10px;
      padding: 16px 20px; border-bottom: 1px solid #e7dccb;
      font-family: "Fraunces", Georgia, serif; font-size: 20px; font-weight: 500;
    }
    #spark-chat header::before { content: "💬"; font-size: 16px; }
    #spark-chat-log { flex: 1; overflow-y: auto; padding: 16px; display: flex; flex-direction: column; gap: 10px; }
    #spark-chat .msg {
      max-width: 85%; align-self: flex-start; padding: 9px 13px; border-radius: 16px 16px 16px 6px;
      background: #f3ece1; font-size: 14px; line-height: 1.4; word-wrap: break-word;
    }
    #spark-chat .who { display: block; margin-bottom: 2px; font-size: 12px; font-weight: 600; color: #56625b; }
    #spark-chat .msg.teacher .who { color: #2c4a3b; }
    #spark-chat .msg.teacher { background: #e2ebe3; }
    #spark-chat .msg.mine { align-self: flex-end; background: #c4613a; color: #fffaf4; border-radius: 16px 16px 6px 16px; }
    #spark-chat .msg.mine .who { color: rgba(255,250,244,0.8); }
    #spark-chat .note { margin: auto; max-width: 220px; text-align: center; font-size: 14px; color: #8b928c; }
    #spark-chat form { display: flex; gap: 8px; padding: 12px; border-top: 1px solid #e7dccb; background: #fffcf7; }
    #spark-chat input {
      flex: 1; min-width: 0; padding: 11px 16px; border-radius: 999px; font: 14px/1.3 inherit;
      border: 1.5px solid #e7dccb; background: #fff; color: #1f2b25;
    }
    #spark-chat input:focus { outline: none; border-color: #c4613a; box-shadow: 0 0 0 4px #f5e1d4; }
    #spark-chat button {
      padding: 10px 18px; margin: 0; border: none; border-radius: 999px;
      background: #2c4a3b; color: #fff; font: 600 14px/1 inherit; cursor: pointer;
    }
    #spark-chat button:hover:not(:disabled) { background: #3d6150; }
    #spark-chat input:disabled, #spark-chat button:disabled { opacity: 0.5; cursor: default; }
    @media (max-width: 600px) {
      #spark-chat { left: 10px; right: 10px; bottom: 10px; width: auto; height: 300px; }
    }
    /* Docked: inside the page layout (pages with #chat-slot) instead of floating. */
    #spark-chat.docked {
      position: sticky; top: 92px; right: auto; bottom: auto; left: auto;
      width: auto; height: min(600px, calc(100vh - 120px));
    }
    @media (max-width: 960px) {
      #spark-chat.docked { position: static; height: 400px; }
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
    row.className = "msg" + (mine ? " mine" : "") + (who === "Teacher" ? " teacher" : "");
    const name = document.createElement("span");
    name.className = "who";
    name.textContent = who;
    const body = document.createElement("span");
    body.textContent = text; // textContent, never innerHTML: messages are untrusted
    row.append(name, body);
    log.querySelector(".note")?.remove();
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
      log.innerHTML = '<p class="note">You\'re connected. Say hello 👋</p>';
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
