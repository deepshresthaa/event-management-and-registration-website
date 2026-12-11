/* Organizer dashboard: summary charts, table and CSV export.
   Expects { schema, responses: [{ id, created_at, name, email, answers: { <questionId>: value } }] } */
document.addEventListener("DOMContentLoaded", () => {
  const { esc, hasValue } = window.CustomForm;
  const { schema, responses } = JSON.parse(document.getElementById("respData").textContent);
  const summaryView = document.getElementById("summaryView");
  const tableView = document.getElementById("tableView");
  document.getElementById("respCount").textContent = responses.length;

  const fmt = (v) => (Array.isArray(v) ? v.join("; ") : v ?? "");
  const when = (s) => { const d = new Date(s); return isNaN(d) ? s : d.toLocaleString([], { dateStyle: "medium", timeStyle: "short" }); };
  const answersFor = (q) => responses.map((r) => r.answers[q.id]).filter(hasValue);

  function bars(rows, total) {
    return rows.map(([label, n]) => {
      const pct = total ? Math.round((n / total) * 100) : 0;
      return `<div class="cf-bar"><span>${esc(label)}</span>
        <div class="cf-bar__track"><div class="cf-bar__fill" style="width:${pct}%"></div></div>
        <span class="cf-bar__n">${n} (${pct}%)</span></div>`;
    }).join("");
  }

  function summaryCard(q) {
    const vals = answersFor(q);
    let body;
    if (["radio", "checkbox", "dropdown", "scale"].includes(q.type)) {
      const labels = q.type === "scale" ? Array.from({ length: q.max - q.min + 1 }, (_, i) => String(q.min + i)) : q.options.slice();
      const counts = new Map(labels.map((l) => [l, 0]));
      let other = 0;
      vals.flatMap((v) => (Array.isArray(v) ? v : [v])).forEach((v) => {
        const key = String(v);
        counts.has(key) ? counts.set(key, counts.get(key) + 1) : other++;
      });
      const rows = [...counts.entries()];
      if (other) rows.push(["Other", other]);
      body = bars(rows, vals.length);
    } else {
      body = vals.length
        ? `<ul class="cf-textlist">${vals.slice().reverse().map((v) => `<li>${esc(v)}</li>`).join("")}</ul>`
        : `<p class="muted">No answers yet.</p>`;
    }
    return `<section class="cf-card cf-sum"><h3>${esc(q.title)}</h3><p class="muted">${vals.length} answer${vals.length === 1 ? "" : "s"}</p>${body}</section>`;
  }

  function tableHTML() {
    if (!responses.length) return `<div class="cf-card cf-empty">No responses yet.</div>`;
    const head = `<tr><th>Submitted</th><th>Name</th><th>Email</th>${schema.questions.map((q) => `<th>${esc(q.title)}</th>`).join("")}</tr>`;
    const rows = responses.map((r) => `<tr><td>${esc(when(r.created_at))}</td><td>${esc(r.name)}</td><td>${esc(r.email)}</td>${schema.questions.map((q) => `<td>${esc(fmt(r.answers[q.id]))}</td>`).join("")}</tr>`).join("");
    return `<div class="cf-tablewrap"><table class="cf-table"><thead>${head}</thead><tbody>${rows}</tbody></table></div>`;
  }

  summaryView.innerHTML = responses.length ? schema.questions.map(summaryCard).join("") : `<div class="cf-card cf-empty">No responses yet. They will appear here as people register.</div>`;
  tableView.innerHTML = tableHTML();

  document.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll("[data-view]").forEach((x) => x.classList.toggle("is-active", x === b));
    summaryView.hidden = b.dataset.view !== "summary";
    tableView.hidden = b.dataset.view !== "table";
  }));

  document.getElementById("exportCsv").addEventListener("click", () => {
    const cell = (v) => {
      let s = String(fmt(v));
      if (/^[=+\-@]/.test(s)) s = "'" + s;               // stop spreadsheet formula injection
      return `"${s.replace(/"/g, '""')}"`;
    };
    const lines = [["Submitted", "Name", "Email", ...schema.questions.map((q) => q.title)].map(cell).join(",")];
    responses.forEach((r) => lines.push([r.created_at, r.name, r.email, ...schema.questions.map((q) => r.answers[q.id])].map(cell).join(",")));
    const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "responses.csv" });
    document.body.appendChild(a);
    a.click();
    a.remove();
  });
});
