document.addEventListener("DOMContentLoaded", () => {
  const page = document.querySelector(".events-page");
  const grid = document.getElementById("events-grid");
  const search = document.getElementById("event-search");
  const modeFilter = document.getElementById("event-filter");
  const categoryButtons = [...document.querySelectorAll(".category-btn")];
  const summary = document.getElementById("results-summary");
  const noResults = document.getElementById("no-results");
  const sentinel = document.getElementById("event-load-sentinel");
  const loadingStatus = document.getElementById("event-load-status");

  if (!page || !grid || !sentinel) return;

  const feedStatus = page.dataset.feedStatus;
  const state = {
    offset: grid.querySelectorAll(".event-card").length,
    total: Number(page.dataset.totalEvents || 0),
    category: null,
    controller: null,
    loading: false,
    requestId: 0,
  };

  function updateSummary() {
    const loaded = grid.querySelectorAll(".event-card").length;
    const noun = feedStatus === "upcoming" ? "upcoming events" : "events";
    summary.textContent = `Showing ${loaded} of ${state.total} ${noun}`;
    noResults.hidden = loaded > 0 || state.total > 0;
  }

  function requestUrl(offset) {
    const params = new URLSearchParams({ offset: String(offset) });
    const query = search?.value.trim();
    if (query) params.set("q", query);
    if (feedStatus === "upcoming") params.set("status", "upcoming");
    if (modeFilter && ["online", "offline"].includes(modeFilter.value)) {
      params.set("mode", modeFilter.value);
    }
    if (state.category) params.set("category", state.category);
    return `/api/events?${params}`;
  }

  async function loadPage(offset, replace = false) {
    if (state.loading && !replace) return;
    state.loading = true;
    loadingStatus.hidden = false;
    loadingStatus.textContent = "Loading more events…";
    if (replace) {
      state.controller?.abort();
      state.controller = new AbortController();
    } else if (!state.controller) {
      state.controller = new AbortController();
    }
    const controller = state.controller;
    const requestId = ++state.requestId;

    try {
      const response = await fetch(requestUrl(offset), { signal: controller.signal });
      if (!response.ok) throw new Error(`Request failed: ${response.status}`);
      const result = await response.json();
      if (requestId !== state.requestId) return;
      if (replace) grid.innerHTML = result.html;
      else grid.insertAdjacentHTML("beforeend", result.html);
      state.offset = result.next_offset;
      state.total = result.total;
      updateSummary();
      observer.unobserve(sentinel);
      if (result.has_more) requestAnimationFrame(() => observer.observe(sentinel));
    } catch (error) {
      if (requestId === state.requestId && error.name !== "AbortError") {
        loadingStatus.textContent = "Could not load events. Scroll to try again.";
        return;
      }
    } finally {
      if (requestId === state.requestId) {
        state.loading = false;
        if (loadingStatus.textContent === "Loading more events…") loadingStatus.hidden = true;
      }
    }
  }

  function resetAndLoad() {
    observer.unobserve(sentinel);
    state.controller?.abort();
    state.loading = false;
    state.offset = 0;
    state.total = 0;
    grid.innerHTML = "";
    loadingStatus.hidden = false;
    loadingStatus.textContent = "Loading events…";
    loadPage(0, true);
  }

  const observer = new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.isIntersecting) && state.offset < state.total) {
      loadPage(state.offset);
    }
  }, { rootMargin: "500px 0px" });

  if (state.offset < state.total) observer.observe(sentinel);
  updateSummary();

  let searchTimer;
  search?.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(resetAndLoad, 250);
  });
  modeFilter?.addEventListener("change", resetAndLoad);
  categoryButtons.forEach((button) => {
    button.addEventListener("click", () => {
      state.category = state.category === button.dataset.category ? null : button.dataset.category;
      categoryButtons.forEach((item) => {
        const active = item.dataset.category === state.category;
        item.classList.toggle("is-active", active);
        item.setAttribute("aria-pressed", String(active));
      });
      resetAndLoad();
    });
  });
});
