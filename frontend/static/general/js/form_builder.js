/* Organizer form builder. Produces a JSON schema and posts it in the hidden "schema" field. */
document.addEventListener("DOMContentLoaded", () => {
  const { esc, sanitize, TYPES, render } = window.CustomForm;
  const $ = (s) => document.querySelector(s);

  const formEl = $("#builderForm");
  const qList = $("#qList");
  const titleEl = $("#formTitle");
  const descRte = $("#descRte");
  const confEl = $("#formConfirm");
  const errEl = $("#saveError");
  const schemaInput = $("#schemaInput");
  const editPane = $("#editPane");
  const previewPane = $("#previewPane");

  const CHOICE = new Set(["radio", "checkbox", "dropdown"]);
  const uid = () => "q" + Math.random().toString(36).slice(2, 8);
  const newQ = (type = "radio") => ({
    id: uid(), type, title: "", description: "", required: false,
    options: CHOICE.has(type) ? ["Option 1"] : [], other: false,
    min: 1, max: 5, minLabel: "", maxLabel: "",
  });

  /* ---------- State ---------- */
  let initial = null;
  try { initial = JSON.parse($("#initialSchema").textContent); } catch { /* new form */ }
  const state = {
    title: initial?.title || "",
    description: initial?.description || "",
    confirmation: initial?.confirmation || "Thank you! Your response has been recorded.",
    questions: initial?.questions?.length ? initial.questions.map((q) => ({ ...newQ(q.type), ...q })) : [
      { ...newQ("short"), title: "Full name", required: true },
      { ...newQ("short"), title: "Email address", required: true },
    ],
  };
  let activeId = state.questions[0].id;
  let dirty = false;
  const markDirty = () => { dirty = true; };
  window.addEventListener("beforeunload", (e) => { if (dirty) { e.preventDefault(); e.returnValue = ""; } });

  /* ---------- Rich text mini editor ---------- */
  const RTE_BAR = `<div class="cf-rte__bar" role="toolbar" aria-label="Text formatting">
    <button type="button" data-cmd="bold" title="Bold"><b>B</b></button>
    <button type="button" data-cmd="italic" title="Italic"><i>I</i></button>
    <button type="button" data-cmd="underline" title="Underline"><u>U</u></button>
    <button type="button" data-cmd="insertUnorderedList" title="Bulleted list">• List</button>
    <button type="button" data-cmd="link" title="Add link">Link</button>
    <button type="button" data-cmd="removeFormat" title="Clear formatting">Clear</button></div>`;
  const rte = (html, placeholder) =>
    `<div class="cf-rte" data-rte>${RTE_BAR}<div class="cf-rte__area" contenteditable="true" data-field="description" data-placeholder="${placeholder}">${sanitize(html)}</div></div>`;

  descRte.innerHTML = RTE_BAR + `<div class="cf-rte__area" id="formDesc" contenteditable="true" data-field="formDesc" data-placeholder="Form description (optional)"></div>`;
  const descArea = $("#formDesc");
  descArea.innerHTML = sanitize(state.description);
  titleEl.value = state.title;
  confEl.value = state.confirmation;

  document.addEventListener("mousedown", (e) => { if (e.target.closest(".cf-rte__bar button")) e.preventDefault(); });   // keep the text selection
  document.addEventListener("click", (e) => {
    const b = e.target.closest(".cf-rte__bar button");
    if (!b) return;
    const area = b.closest("[data-rte], #descRte").querySelector(".cf-rte__area");
    area.focus();
    if (b.dataset.cmd === "link") {
      const sel = getSelection();
      const range = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
      const url = (prompt("Link address (https://…)") || "").trim();
      if (range) { sel.removeAllRanges(); sel.addRange(range); }
      if (/^(https?:\/\/|mailto:)/i.test(url)) document.execCommand("createLink", false, url);
    } else {
      document.execCommand(b.dataset.cmd);
    }
    area.dispatchEvent(new Event("input", { bubbles: true }));
  });
  document.addEventListener("paste", (e) => {
    if (!e.target.closest(".cf-rte__area")) return;
    e.preventDefault();
    document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));   // plain text only
  });

  /* ---------- Question cards ---------- */
  function bodyHTML(q) {
    if (q.type === "short") return `<div class="cf-ghost">Short answer text</div>`;
    if (q.type === "paragraph") return `<div class="cf-ghost cf-ghost--tall">Long answer text</div>`;
    if (q.type === "date") return `<div class="cf-ghost">Day, month, year</div>`;
    if (q.type === "time") return `<div class="cf-ghost">Time</div>`;
    if (q.type === "scale") {
      const opt = (from, to, sel) => Array.from({ length: to - from + 1 }, (_, k) => from + k).map((n) => `<option${n === sel ? " selected" : ""}>${n}</option>`).join("");
      return `<div class="cf-scale-edit">
        <div class="cf-scale-edit__range">
          <select class="cf-input" data-scale="min">${opt(0, 1, q.min)}</select><span>to</span>
          <select class="cf-input" data-scale="max">${opt(2, 10, q.max)}</select>
        </div>
        <input class="cf-input" data-scale="minLabel" value="${esc(q.minLabel)}" placeholder="Label for ${q.min} (optional)" maxlength="60">
        <input class="cf-input" data-scale="maxLabel" value="${esc(q.maxLabel)}" placeholder="Label for ${q.max} (optional)" maxlength="60">
      </div>`;
    }
    const canOther = q.type !== "dropdown";
    return `<div class="cf-opts">
      ${q.options.map((o, i) => `<div class="cf-opt">
        <span class="cf-opt__mark cf-opt__mark--${q.type}">${q.type === "dropdown" ? i + 1 + "." : ""}</span>
        <input class="cf-input" data-opt="${i}" value="${esc(o)}" maxlength="200" aria-label="Option ${i + 1}">
        <button type="button" class="cf-icon" data-act="rm-opt" data-i="${i}" aria-label="Remove option" ${q.options.length <= 1 ? "disabled" : ""}>×</button></div>`).join("")}
      ${q.other && canOther ? `<div class="cf-opt"><span class="cf-opt__mark cf-opt__mark--${q.type}"></span><div class="cf-ghost">Other…</div>
        <button type="button" class="cf-icon" data-act="rm-other" aria-label="Remove Other">×</button></div>` : ""}
      <div class="cf-opts__add"><button type="button" class="cf-btn cf-btn--light" data-act="add-opt">Add option</button>
        ${canOther && !q.other ? `<span class="muted">or</span><button type="button" class="btn-link" data-act="add-other">add “Other”</button>` : ""}</div>
    </div>`;
  }

  function cardHTML(q, i) {
    const last = state.questions.length - 1;
    return `<article class="cf-card cf-qcard${q.id === activeId ? " is-active" : ""}" data-qid="${q.id}">
      <div class="cf-qcard__top">
        <span class="cf-num">${i + 1}</span>
        <input class="cf-input cf-q__title" data-field="title" value="${esc(q.title)}" placeholder="Question" maxlength="300" aria-label="Question ${i + 1}">
        <select class="cf-input cf-type" data-field="type" aria-label="Question type">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}"${k === q.type ? " selected" : ""}>${v}</option>`).join("")}</select>
      </div>
      ${rte(q.description, "Description (optional)")}
      ${bodyHTML(q)}
      <div class="cf-qcard__foot">
        <div class="cf-tools">
          <button type="button" class="cf-icon" data-act="up" ${i === 0 ? "disabled" : ""} aria-label="Move up">↑</button>
          <button type="button" class="cf-icon" data-act="down" ${i === last ? "disabled" : ""} aria-label="Move down">↓</button>
          <button type="button" class="cf-icon" data-act="dup">Duplicate</button>
          <button type="button" class="cf-icon cf-icon--danger" data-act="del" ${state.questions.length <= 1 ? "disabled" : ""}>Delete</button>
        </div>
        <label class="cf-switch"><input type="checkbox" data-field="required" ${q.required ? "checked" : ""}><span class="cf-switch__track"></span><span>Required</span></label>
      </div>
    </article>`;
  }

  function renderList(focusSelector) {
    qList.innerHTML = state.questions.map(cardHTML).join("");
    const card = qList.querySelector(`[data-qid="${activeId}"]`);
    if (card) {
      if (focusSelector) card.querySelector(focusSelector)?.focus();
      card.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }

  const qOf = (el) => { const c = el.closest("[data-qid]"); return c && state.questions.find((q) => q.id === c.dataset.qid); };
  function activate(el) {
    const card = el.closest(".cf-qcard");
    if (!card || card.dataset.qid === activeId) return;
    activeId = card.dataset.qid;
    qList.querySelectorAll(".cf-qcard").forEach((c) => c.classList.toggle("is-active", c === card));
  }
  function addOption(q) {
    q.options.push(`Option ${q.options.length + 1}`);
    renderList(`[data-opt="${q.options.length - 1}"]`);
    markDirty();
  }

  qList.addEventListener("input", (e) => {
    const q = qOf(e.target), t = e.target;
    if (!q) return;
    if (t.matches(".cf-rte__area")) { if (t.innerHTML === "<br>") t.innerHTML = ""; q.description = t.innerHTML; }
    else if (t.dataset.field === "title") q.title = t.value;
    else if (t.dataset.opt !== undefined) q.options[+t.dataset.opt] = t.value;
    else if (t.dataset.scale === "minLabel" || t.dataset.scale === "maxLabel") q[t.dataset.scale] = t.value;
    markDirty();
  });

  qList.addEventListener("change", (e) => {
    const q = qOf(e.target), t = e.target;
    if (!q) return;
    if (t.dataset.field === "type") {
      q.type = t.value;
      if (CHOICE.has(q.type) && !q.options.length) q.options = ["Option 1"];
      if (q.type === "dropdown") q.other = false;
      renderList();
    } else if (t.dataset.field === "required") {
      q.required = t.checked;
    } else if (t.dataset.scale === "min" || t.dataset.scale === "max") {
      q[t.dataset.scale] = +t.value;
      if (q.max <= q.min) q.max = q.min + 1;
      renderList();
    }
    markDirty();
  });

  qList.addEventListener("click", (e) => {
    activate(e.target);
    const btn = e.target.closest("[data-act]");
    if (!btn) return;
    const q = qOf(btn), i = state.questions.indexOf(q), act = btn.dataset.act;
    if (act === "up" || act === "down") {
      const j = act === "up" ? i - 1 : i + 1;
      if (j < 0 || j >= state.questions.length) return;
      [state.questions[i], state.questions[j]] = [state.questions[j], state.questions[i]];
      renderList();
    } else if (act === "dup") {
      const copy = JSON.parse(JSON.stringify(q));
      copy.id = uid();
      state.questions.splice(i + 1, 0, copy);
      activeId = copy.id;
      renderList(".cf-q__title");
    } else if (act === "del") {
      if (state.questions.length <= 1) return;
      state.questions.splice(i, 1);
      activeId = state.questions[Math.min(i, state.questions.length - 1)].id;
      renderList();
    } else if (act === "add-opt") addOption(q);
    else if (act === "rm-opt") { q.options.splice(+btn.dataset.i, 1); renderList(); }
    else if (act === "add-other") { q.other = true; renderList(); }
    else if (act === "rm-other") { q.other = false; renderList(); }
    markDirty();
  });

  qList.addEventListener("focusin", (e) => {
    activate(e.target);
    if (e.target.matches("[data-opt]") && /^Option \d+$/.test(e.target.value)) e.target.select();
  });
  qList.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    if (e.target.matches("[data-opt]")) { e.preventDefault(); addOption(qOf(e.target)); }
    else if (e.target.dataset.field === "title") e.preventDefault();
  });

  $("#addQ").addEventListener("click", () => {
    const q = newQ("radio");
    const at = state.questions.findIndex((x) => x.id === activeId);
    state.questions.splice(at + 1, 0, q);
    activeId = q.id;
    renderList(".cf-q__title");
    markDirty();
  });

  /* ---------- Form-level fields ---------- */
  titleEl.addEventListener("input", () => { state.title = titleEl.value; markDirty(); });
  descArea.addEventListener("input", () => { if (descArea.innerHTML === "<br>") descArea.innerHTML = ""; state.description = descArea.innerHTML; markDirty(); });
  confEl.addEventListener("input", () => { state.confirmation = confEl.value; markDirty(); });

  /* ---------- Schema, validation, preview, save ---------- */
  function buildSchema(forPreview) {
    return {
      version: 1,
      title: state.title.trim() || (forPreview ? "Untitled form" : ""),
      description: sanitize(state.description),
      confirmation: state.confirmation.trim(),
      questions: state.questions.map((q) => {
        const out = {
          id: q.id, type: q.type,
          title: q.title.trim() || (forPreview ? "Untitled question" : ""),
          description: sanitize(q.description), required: !!q.required,
        };
        if (CHOICE.has(q.type)) {
          out.options = q.options.map((o) => o.trim()).filter(Boolean);
          out.other = q.type !== "dropdown" && !!q.other;
        }
        if (q.type === "scale") Object.assign(out, { min: q.min, max: q.max, minLabel: q.minLabel.trim(), maxLabel: q.maxLabel.trim() });
        return out;
      }),
    };
  }

  function validate(s) {
    if (!s.title) return { msg: "Give your form a title." };
    for (const [i, q] of s.questions.entries()) {
      if (!q.title) return { msg: `Question ${i + 1} needs a title.`, qid: q.id };
      if (CHOICE.has(q.type)) {
        if (!q.options.length) return { msg: `Question ${i + 1} needs at least one option.`, qid: q.id };
        if (new Set(q.options.map((o) => o.toLowerCase())).size !== q.options.length) return { msg: `Question ${i + 1} has duplicate options.`, qid: q.id };
      }
    }
    return null;
  }

  const showError = (msg) => { errEl.textContent = msg; errEl.hidden = !msg; };

  document.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll("[data-tab]").forEach((x) => x.classList.toggle("is-active", x === b));
    const preview = b.dataset.tab === "preview";
    editPane.hidden = preview;
    previewPane.hidden = !preview;
    if (preview) render(previewPane, buildSchema(true), { preview: true });
  }));

  formEl.addEventListener("submit", (e) => {
    e.preventDefault();
    const schema = buildSchema(false);
    const problem = validate(schema);
    if (problem) {
      showError(problem.msg);
      $('[data-tab="edit"]').click();
      if (problem.qid) { activeId = problem.qid; renderList(); } else titleEl.focus();
      errEl.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    showError("");
    dirty = false;
    schemaInput.value = JSON.stringify(schema);
    formEl.submit();
  });

  renderList();
});
