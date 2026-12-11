/* Renders a form schema (used for the preview, the participant page and nothing else needs to change).
   window.CustomForm = { TYPES, esc, sanitize, hasValue, render } */
(function () {
  const TYPES = {
    short: "Short answer", paragraph: "Paragraph", radio: "Multiple choice", checkbox: "Checkboxes",
    dropdown: "Dropdown", scale: "Linear scale", date: "Date", time: "Time",
  };

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const hasValue = (v) => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && v.length === 0);

  /* Keeps only simple formatting (bold, italic, underline, lists, safe links). The server must do this too. */
  const ALLOWED = new Set(["B", "STRONG", "I", "EM", "U", "A", "BR", "P", "DIV", "SPAN", "UL", "OL", "LI"]);
  function sanitize(html) {
    const tpl = document.createElement("template");
    tpl.innerHTML = html || "";
    (function clean(node) {
      Array.from(node.childNodes).forEach((child) => {
        if (child.nodeType === 3) return;
        if (child.nodeType !== 1 || /^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|TEMPLATE)$/.test(child.tagName)) { child.remove(); return; }
        clean(child);
        if (!ALLOWED.has(child.tagName)) { child.replaceWith(...child.childNodes); return; }
        const href = child.tagName === "A" ? (child.getAttribute("href") || "").trim() : "";
        Array.from(child.attributes).forEach((a) => child.removeAttribute(a.name));
        if (child.tagName === "A") {
          if (/^(https?:|mailto:)/i.test(href)) {
            child.setAttribute("href", href);
            child.setAttribute("target", "_blank");
            child.setAttribute("rel", "noopener noreferrer");
          } else child.replaceWith(...child.childNodes);
        }
      });
    })(tpl.content);
    return tpl.innerHTML;
  }

  function questionHTML(q) {
    const n = `q_${esc(q.id)}`;
    let body = "";
    const choice = (kind, value, label, extra = "") =>
      `<label class="cf-choice cf-choice--${kind}"><input type="${kind}" name="${n}" value="${esc(value)}" ${extra}><span class="cf-mark"></span>${label}</label>`;

    switch (q.type) {
      case "short": body = `<input class="cf-input" type="text" name="${n}" maxlength="500" placeholder="Your answer">`; break;
      case "paragraph": body = `<textarea class="cf-input" name="${n}" rows="4" maxlength="5000" placeholder="Your answer"></textarea>`; break;
      case "date": body = `<input class="cf-input" type="date" name="${n}">`; break;
      case "time": body = `<input class="cf-input" type="time" name="${n}">`; break;
      case "dropdown":
        body = `<select class="cf-input" name="${n}"><option value="">Choose</option>${(q.options || []).map((o) => `<option value="${esc(o)}">${esc(o)}</option>`).join("")}</select>`;
        break;
      case "radio":
      case "checkbox": {
        const items = (q.options || []).map((o) => choice(q.type, o, `<span class="cf-choice__text">${esc(o)}</span>`)).join("");
        const other = q.other ? choice(q.type, "__other__", `<span class="cf-choice__text">Other:</span><input class="cf-other" type="text" data-other-text maxlength="200" aria-label="Other">`, "data-other") : "";
        body = `<div class="cf-choices">${items}${other}</div>`;
        break;
      }
      case "scale": {
        let items = "";
        for (let i = q.min; i <= q.max; i++) items += `<label class="cf-scale__item"><input type="radio" name="${n}" value="${i}"><span>${i}</span></label>`;
        body = `<div class="cf-scale">${q.minLabel ? `<span class="cf-scale__label">${esc(q.minLabel)}</span>` : ""}${items}${q.maxLabel ? `<span class="cf-scale__label">${esc(q.maxLabel)}</span>` : ""}</div>`;
        break;
      }
    }
    return `<section class="cf-card cf-ask" data-qid="${esc(q.id)}">
      <h3 class="cf-ask__title">${esc(q.title)}${q.required ? ' <span class="req">*</span>' : ""}</h3>
      ${q.description ? `<div class="cf-ask__desc">${sanitize(q.description)}</div>` : ""}
      ${body}
      <p class="cf-error" hidden>This is a required question.</p>
    </section>`;
  }

  function readValue(card, q) {
    const n = `q_${q.id}`;
    const otherText = () => card.querySelector("[data-other-text]").value.trim();
    const pick = (c) => (c.hasAttribute("data-other") ? (otherText() ? `Other: ${otherText()}` : null) : c.value);

    if (q.type === "radio") { const c = card.querySelector(`input[name="${n}"]:checked`); return c ? pick(c) : null; }
    if (q.type === "checkbox") return Array.from(card.querySelectorAll(`input[name="${n}"]:checked`)).map(pick).filter(Boolean);
    if (q.type === "scale") { const c = card.querySelector(`input[name="${n}"]:checked`); return c ? Number(c.value) : null; }
    return card.querySelector(`[name="${n}"]`).value.trim() || null;
  }

  function render(root, schema, opts = {}) {
    const submitLabel = opts.submitLabel || "Submit";
    root.innerHTML = `<form class="cf-form" novalidate>
      <section class="cf-card cf-card--title">
        <h1 class="cf-form__title">${esc(schema.title || "Untitled form")}</h1>
        ${schema.description ? `<div class="cf-desc">${sanitize(schema.description)}</div>` : ""}
        ${schema.questions.some((q) => q.required) ? '<p class="cf-reqnote"><span class="req">*</span> Required</p>' : ""}
      </section>
      ${schema.questions.map(questionHTML).join("")}
      <p class="cf-banner" data-banner hidden></p>
      <div class="cf-actions">
        <button type="submit" class="cf-btn">${esc(submitLabel)}</button>
        <button type="reset" class="cf-btn cf-btn--light">Clear form</button>
      </div>
    </form>`;

    const form = root.firstElementChild;
    const banner = form.querySelector("[data-banner]");
    const say = (msg, kind = "error") => {
      banner.textContent = msg;
      banner.className = `cf-banner cf-banner--${kind}`;
      banner.hidden = !msg;
    };
    const clearError = (el) => {
      const card = el.closest(".cf-ask");
      if (card) { card.classList.remove("has-error"); card.querySelector(".cf-error").hidden = true; }
    };

    form.addEventListener("input", (e) => {
      if (e.target.matches("[data-other-text]")) e.target.closest("label").querySelector("input[data-other]").checked = true;
      clearError(e.target);
    });
    form.addEventListener("change", (e) => clearError(e.target));

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      say("");
      const answers = {};
      let firstBad = null;
      schema.questions.forEach((q) => {
        const card = form.querySelector(`[data-qid="${q.id}"]`);
        const v = readValue(card, q);
        answers[q.id] = v;
        const bad = q.required && !hasValue(v);
        card.classList.toggle("has-error", bad);
        card.querySelector(".cf-error").hidden = !bad;
        if (bad && !firstBad) firstBad = card;
      });
      if (firstBad) { firstBad.scrollIntoView({ behavior: "smooth", block: "center" }); return; }
      if (opts.preview) { say("Preview only. Nothing was submitted.", "info"); return; }

      const btn = form.querySelector("[type=submit]");
      btn.disabled = true;
      btn.textContent = "Submitting…";
      try {
        const res = await fetch(opts.action, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
          body: JSON.stringify({ answers }),
        });
        const data = await res.json().catch(() => ({}));
        if (data.redirect) { window.location.href = data.redirect; return; }
        if (!res.ok) throw new Error(data.error || "We could not submit your response. Please try again.");
        root.innerHTML = `<section class="cf-card cf-card--title cf-done"><div class="cf-done__tick">✓</div>
          <h2>${esc(schema.title)}</h2><p>${esc(data.message || schema.confirmation || "Your response has been recorded.")}</p></section>`;
        window.scrollTo({ top: 0, behavior: "smooth" });
      } catch (err) {
        say(err.message);
        btn.disabled = false;
        btn.textContent = submitLabel;
      }
    });
  }

  window.CustomForm = { TYPES, esc, sanitize, hasValue, render };
})();
