document.addEventListener("DOMContentLoaded", () => {
  const cards = Array.from(document.querySelectorAll(".event-card"));
  const search = document.getElementById("event-search");
  const buttons = Array.from(document.querySelectorAll(".category-btn"));
  const summary = document.getElementById("results-summary");
  const noResults = document.getElementById("no-results");

  let activeCategory = null;   // null = all categories

  function applyFilters() {
    const term = search.value.trim().toLowerCase();
    let visible = 0;

    cards.forEach((card) => {
      const matchesSearch = !term || card.dataset.search.includes(term);
      const categories = card.dataset.category.split(" ");
      const matchesCategory = !activeCategory || categories.includes(activeCategory);
      const show = matchesSearch && matchesCategory;
      card.hidden = !show;
      if (show) visible++;
    });

    const label = activeCategory ? ` in ${activeCategory}` : "";
    summary.textContent = `Showing ${visible} of ${cards.length} upcoming events${label}`;
    if (noResults) noResults.hidden = visible !== 0 || cards.length === 0;
  }

  buttons.forEach((button) => {
    button.addEventListener("click", () => {
      const selected = button.dataset.category;
      activeCategory = activeCategory === selected ? null : selected;   // click again = clear

      buttons.forEach((b) => {
        const on = b.dataset.category === activeCategory;
        b.classList.toggle("is-active", on);
        b.setAttribute("aria-pressed", on);
      });
      applyFilters();
    });
  });

  search.addEventListener("input", applyFilters);
});