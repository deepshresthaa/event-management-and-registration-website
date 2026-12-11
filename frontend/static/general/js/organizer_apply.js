const form = document.getElementById("organizer-form");
const MAX_BYTES = 10 * 1024 * 1024;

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
