const searchInput = document.querySelector("#event-search");
const filterSelect = document.querySelector("#event-filter");
const eventCards = [...document.querySelectorAll(".event-card")];
const resultsSummary = document.querySelector("#results-summary");
const noResults = document.querySelector("#no-results");

function filterEvents() {
  const query = searchInput.value.trim().toLowerCase();
  const filter = filterSelect.value;
  let visibleCount = 0;

  for (const card of eventCards) {
    const matchesSearch = card.dataset.search.includes(query);
    const modes = card.dataset.mode.split(/\s+/).filter(Boolean);
    const matchesFilter =
      filter === "all" ||
      (filter === "upcoming" && card.dataset.date >= window.EVENTS_TODAY) ||
      modes.includes(filter);

    card.hidden = !(matchesSearch && matchesFilter);
    if (!card.hidden) visibleCount += 1;
  }

  resultsSummary.textContent = `Showing ${visibleCount} of ${eventCards.length} events`;
  noResults.hidden = visibleCount > 0;
}

searchInput?.addEventListener("input", filterEvents);
filterSelect?.addEventListener("change", filterEvents);
