document.addEventListener("DOMContentLoaded", () => {
  const root = document.querySelector(".event-assistant");
  if (!root) return;
  const panel = document.getElementById("eventAssistantPanel");
  const open = document.getElementById("eventAssistantOpen");
  const close = document.getElementById("eventAssistantClose");
  const messages = document.getElementById("eventAssistantMessages");
  const form = document.getElementById("eventAssistantForm");
  const input = document.getElementById("eventAssistantInput");
  const endpoint = `/events/${encodeURIComponent(root.dataset.eventId)}/chat`;

  function appendInline(container, text) {
    const pattern = /(\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))/g;
    let last = 0;
    for (const match of text.matchAll(pattern)) {
      container.append(document.createTextNode(text.slice(last, match.index)));
      let node;
      if (match[2] !== undefined) {
        node = document.createElement("strong");
        node.textContent = match[2];
      } else if (match[3] !== undefined) {
        node = document.createElement("em");
        node.textContent = match[3];
      } else if (match[4] !== undefined) {
        node = document.createElement("code");
        node.textContent = match[4];
      } else {
        node = document.createElement("a");
        node.textContent = match[5];
        node.href = match[6];
        node.target = "_blank";
        node.rel = "noopener noreferrer";
      }
      container.append(node);
      last = match.index + match[0].length;
    }
    container.append(document.createTextNode(text.slice(last)));
  }

  function renderFormattedMessage(element, text) {
    const lines = String(text || "").replace(/\r/g, "").split("\n");
    let paragraph = [];
    let list = null;
    const flushParagraph = () => {
      if (!paragraph.length) return;
      const block = document.createElement("p");
      paragraph.forEach((line, index) => {
        if (index) block.append(document.createElement("br"));
        appendInline(block, line);
      });
      element.append(block);
      paragraph = [];
    };
    for (const line of lines) {
      const item = line.match(/^\s*[-*]\s+(.+)$/);
      if (item) {
        flushParagraph();
        if (!list) {
          list = document.createElement("ul");
          element.append(list);
        }
        const li = document.createElement("li");
        appendInline(li, item[1]);
        list.append(li);
      } else if (!line.trim()) {
        flushParagraph();
        list = null;
      } else {
        list = null;
        paragraph.push(line);
      }
    }
    flushParagraph();
  }

  function addMessage(text, role, error = false) {
    const bubble = document.createElement("div");
    bubble.className = `event-assistant__message${role === "user" ? " event-assistant__message--user" : ""}${error ? " event-assistant__message--error" : ""}`;
    if (role === "assistant" && !error) renderFormattedMessage(bubble, text);
    else bubble.textContent = text;
    messages.append(bubble);
    messages.scrollTop = messages.scrollHeight;
  }

  function addTypingIndicator() {
    const indicator = document.createElement("div");
    indicator.className = "event-assistant__message event-assistant__typing";
    indicator.setAttribute("role", "status");
    indicator.setAttribute("aria-label", "Assistant is typing");
    for (let index = 0; index < 3; index += 1) indicator.append(document.createElement("span"));
    messages.append(indicator);
    messages.scrollTop = messages.scrollHeight;
    return indicator;
  }

  function setOpen(value) {
    panel.hidden = !value;
    open.setAttribute("aria-expanded", String(value));
    if (value) input.focus();
  }
  open.addEventListener("click", () => setOpen(panel.hidden));
  close.addEventListener("click", () => setOpen(false));

  open.addEventListener("click", async () => {
    if (open.dataset.loaded) return;
    open.dataset.loaded = "true";
    try {
      const response = await fetch(endpoint);
      const data = await response.json();
      for (const message of data.messages || []) addMessage(message.content, message.role);
    } catch (_) { /* The welcome message remains available if history cannot load. */ }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const message = input.value.trim();
    if (!message) return;
    input.value = "";
    addMessage(message, "user");
    const typing = addTypingIndicator();
    const button = form.querySelector("button");
    button.disabled = true;
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Please try again.");
      typing.remove();
      addMessage(data.answer, "assistant");
    } catch (error) {
      typing.remove();
      addMessage(error.message || "The assistant could not answer right now.", "assistant", true);
    } finally {
      button.disabled = false;
      input.focus();
    }
  });
});
