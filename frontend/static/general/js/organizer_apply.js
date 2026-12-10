const form = document.getElementById("organizer-form");
const el = form.elements;
const MAX_BYTES = 10 * 1024 * 1024;

// "Other" organization type reveals a text field
el.organization_type.addEventListener("change", () => {
  const isOther = el.organization_type.value === "other";
  document.getElementById("type-other").hidden = !isOther;
  el.organization_type_other.disabled = !isOther;
});

// Issuing authority is required only for registration certificates
el.document_type.addEventListener("change", () => {
  el.issuing_authority.required = el.document_type.value.endsWith("-registration");
});

// File size and type checks (the backend must repeat these)
form.querySelectorAll('input[type="file"]').forEach((input) => {
  input.addEventListener("change", () => {
    const allowed = input.accept.split(",");
    const bad = [...input.files].find(
      (f) => f.size > MAX_BYTES || !allowed.some((ext) => f.name.toLowerCase().endsWith(ext))
    );
    input.setCustomValidity(bad ? `${bad.name}: use ${input.accept} files up to 10 MB.` : "");
    input.reportValidity();
  });
});

// Expiry date cannot be before issue date
el.document_issue_date.addEventListener("change", () => {
  el.document_expiry_date.min = el.document_issue_date.value;
});

// At least one event type
const types = [...form.querySelectorAll('[name="planned_event_types"]')];
function checkTypes() {
  types[0].setCustomValidity(types.some((t) => t.checked) ? "" : "Select at least one event type.");
}
types.forEach((t) => t.addEventListener("change", checkTypes));
checkTypes();

// Extra social links
document.getElementById("add-link").addEventListener("click", () => {
  const row = document.createElement("div");
  row.className = "link-row";
  row.innerHTML = `<input type="url" name="other_social_links" placeholder="https://" aria-label="Other link">
    <button type="button" class="link-btn">Remove</button>`;
  row.querySelector("button").addEventListener("click", () => row.remove());
  document.getElementById("other-links").append(row);
});

// Side navigation: highlight the current section, tick completed ones
const links = [...document.querySelectorAll(".steps a")];
const sections = links.map((a) => document.querySelector(a.hash));

function updateSteps() {
  let current = 0;
  sections.forEach((section, i) => {
    if (section.getBoundingClientRect().top < 200) current = i;
    const required = [...section.querySelectorAll("input, select, textarea")].filter((f) => f.required && !f.disabled);
    // "Online presence" has no required fields, so it is never ticked
    const done = required.length > 0 && section.querySelector(":invalid:not(fieldset)") === null;
    links[i].classList.toggle("is-done", done);
  });
  links.forEach((a, i) => a.classList.toggle("is-active", i === current));
}
window.addEventListener("scroll", updateSteps, { passive: true });
form.addEventListener("change", updateSteps);
updateSteps();
