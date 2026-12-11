document.addEventListener("DOMContentLoaded", () => {
  const page = document.querySelector(".events-page");
  const grid = document.getElementById("events-grid");
  const search = document.getElementById("event-search");
  const searchForm = document.getElementById("event-search-form");
  const timingFilter = document.getElementById("event-filter");
  const presenceFilter = document.getElementById("presence-filter");
  const costFilter = document.getElementById("cost-filter");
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
    query: "",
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
    if (state.query) params.set("q", state.query);
    if (feedStatus === "upcoming") params.set("status", "upcoming");
    else if (timingFilter && timingFilter.value !== "all") {
      params.set("status", timingFilter.value);
    }
    if (presenceFilter && presenceFilter.value !== "all") {
      params.set("presence", presenceFilter.value);
    }
    if (costFilter && costFilter.value !== "all") {
      params.set("cost", costFilter.value);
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
  }, { rootMargin: "0px" });

  if (state.offset < state.total) observer.observe(sentinel);
  updateSummary();

  if (feedStatus === "upcoming") {
    searchForm?.addEventListener("submit", (event) => {
      event.preventDefault();
      state.query = search?.value.trim() || "";
      resetAndLoad();
    });
  } else {
    let searchTimer;
    search?.addEventListener("input", () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        state.query = search.value.trim();
        resetAndLoad();
      }, 250);
    });
  }
  timingFilter?.addEventListener("change", resetAndLoad);
  presenceFilter?.addEventListener("change", resetAndLoad);
  costFilter?.addEventListener("change", resetAndLoad);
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

  document.addEventListener("event-search-semantic", () => {
    observer.disconnect();
    state.controller?.abort();
    state.loading = false;
  });
});
