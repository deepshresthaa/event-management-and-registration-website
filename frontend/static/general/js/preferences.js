document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("prefsForm");
  const sections = Array.from(document.querySelectorAll("[data-section]"));
  const bar = document.getElementById("progressBar");
  const progressText = document.getElementById("progressText");

  const boxesOf = (section) => Array.from(section.querySelectorAll("input[type=checkbox]"));
  const checkedOf = (section) => boxesOf(section).filter((box) => box.checked);

  // Update one card: highlight selected options, counter, done state
  function refreshSection(section) {
    boxesOf(section).forEach((box) => {
      box.closest(".option").classList.toggle("is-selected", box.checked);
    });
    const count = checkedOf(section).length;
    section.querySelector("[data-count]").textContent = `${count} selected`;
    section.classList.toggle("is-done", count > 0);
    if (count > 0) section.querySelector("[data-error]").hidden = true;
  }

  // Update the sticky progress bar
  function refreshProgress() {
    const done = sections.filter((s) => checkedOf(s).length > 0).length;
    progressText.textContent = `${done} of ${sections.length} sections completed`;
    bar.style.width = `${(done / sections.length) * 100}%`;
  }

  sections.forEach((section) => {
    // "No Preference" style option: picking it clears the others, and vice versa
    const exclusive = section.dataset.exclusive;

    boxesOf(section).forEach((box) => {
      box.addEventListener("change", () => {
        if (exclusive && box.checked) {
          boxesOf(section).forEach((other) => {
            const clearOthers = box.value === exclusive && other !== box;
            const clearExclusive = box.value !== exclusive && other.value === exclusive;
            if (clearOthers || clearExclusive) other.checked = false;
          });
        }
        refreshSection(section);
        refreshProgress();
      });
    });

    refreshSection(section);   // handles pre-ticked options from the backend
  });
  refreshProgress();

  // Every section needs at least one choice
  form.addEventListener("submit", (event) => {
    const missing = sections.filter((s) => checkedOf(s).length === 0);
    if (missing.length === 0) return;

    event.preventDefault();
    missing.forEach((s) => { s.querySelector("[data-error]").hidden = false; });
    missing[0].scrollIntoView({ behavior: "smooth", block: "center" });
  });
});