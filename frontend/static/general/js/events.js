const filterSelect = document.querySelector("#event-filter");
const presenceFilter = document.querySelector("#presence-filter");
const costFilter = document.querySelector("#cost-filter");
const resultsSummary = document.querySelector("#results-summary");
const noResults = document.querySelector("#no-results");
const eventCardTemplate = document.querySelector("#event-card-template");

const agentTrigger = document.querySelector("#event-agent-trigger");
const agentPanel = document.querySelector("#event-agent");
const agentClose = document.querySelector("#event-agent-close");
const agentForm = document.querySelector("#event-agent-form");
const agentQuery = document.querySelector("#event-agent-query");
const agentStatus = document.querySelector("#event-agent-status");
const agentStatusText = document.querySelector("#event-agent-status-text");
const agentSubmit = agentForm?.querySelector("button[type='submit']");

let semanticQuery = "";

function getEventGrid() {
  let grid = document.querySelector("#events-grid");
  if (!grid) {
    grid = document.createElement("div");
    grid.id = "events-grid";
    grid.className = "events-grid";
    noResults.before(grid);
  }
  return grid;
}

function getEventCards() {
  return [...getEventGrid().querySelectorAll(".event-card")];
}

function filterEvents() {
  const filter = filterSelect.value;
  const presence = presenceFilter.value;
  const cost = costFilter.value;
  let visibleCount = 0;
  const cards = getEventCards();

  for (const card of cards) {
    const matchesFilter =
      filter === "all" || card.dataset.status === filter;
    const matchesPresence =
      presence === "all" || card.dataset.presence === presence;
    const matchesCost =
      cost === "all" || card.dataset.cost === cost;

    card.hidden = !(matchesFilter && matchesPresence && matchesCost);
    if (card.hidden) continue;
    visibleCount += 1;
  }

  if (semanticQuery) {
    resultsSummary.textContent =
      `Showing ${visibleCount} of ${cards.length} events for "${semanticQuery}"`;
  } else {
    resultsSummary.textContent =
      filter === "all" && presence === "all" && cost === "all"
        ? `Showing ${cards.length} events`
        : `Showing ${visibleCount} of ${cards.length} events`;
  }

  noResults.hidden = visibleCount > 0;
}

function setAgentOpen(isOpen) {
  agentPanel.hidden = !isOpen;
  agentTrigger.setAttribute("aria-expanded", String(isOpen));
  if (isOpen) agentQuery.focus();
}

function getEventMode(event) {
  const modes = event.type || [];
  if (modes.includes("online") && modes.includes("offline")) return "Hybrid";
  if (modes.includes("online")) return "Online";
  if (modes.includes("offline")) return "In person";
  return "Event";
}

function createEventCard(event, score, index) {
  const card = eventCardTemplate.content.firstElementChild.cloneNode(true);
  const modes = event.type || [];

  card.dataset.mode = modes.join(" ").toLowerCase();
  card.dataset.date = event.event_date || "";
  card.dataset.status = event.status || "upcoming";
  card.dataset.presence = event.presence || "onsite";
  card.dataset.cost = event.cost_category || "paid";

  const image = card.querySelector(".event-card__visual img");
  const placeholder = card.querySelector(".event-card__placeholder");
  if (event.image_url) {
    image.src = event.image_url;
    image.alt = event.title || "Event";
    image.hidden = false;
    placeholder.hidden = true;
  } else {
    image.hidden = true;
    placeholder.hidden = false;
  }

  card.querySelector(".event-card__number").textContent = String(index + 1).padStart(2, "0");
  card.querySelector(".event-card__mode").textContent = getEventMode(event);
  card.querySelector(".event-card__date span").textContent =
    event.date_label || "Date not specified";
  card.querySelector("h3").textContent = event.title || "Untitled event";
  card.querySelector(".event-card__location span").textContent =
    event.location || "Location not specified";

  const description = card.querySelector(".event-card__description");
  description.textContent = event.description || "";
  description.hidden = !event.description;

  card.querySelector(".event-card__cost").textContent =
    event.cost || "Not specified";

  const organizer = card.querySelector(".event-card__organizer");
  organizer.textContent = event.organizer ? `By ${event.organizer}` : "";
  organizer.hidden = !event.organizer;

  const similarity = card.querySelector(".event-card__similarity");
  similarity.textContent = `Similarity: ${Math.round(score * 100)}%`;
  similarity.hidden = false;

  const tags = card.querySelector(".event-card__tags");
  for (const tag of (event.tags || []).slice(0, 3)) {
    const tagElement = document.createElement("span");
    tagElement.textContent = tag;
    tags.append(tagElement);
  }
  tags.hidden = tags.childElementCount === 0;

  const link = card.querySelector(".event-card__link");
  if (event.registration_url) {
    link.href = event.registration_url;
  } else {
    link.hidden = true;
  }

  return card;
}

function renderSemanticResults(matches) {
  const grid = getEventGrid();
  grid.replaceChildren();

  matches.forEach((match, index) => {
    grid.append(createEventCard(match.event, match.score, index));
  });

  grid.hidden = false;
  noResults.hidden = matches.length > 0;
  document.dispatchEvent(new CustomEvent("event-search-semantic"));
}

function renderLoadingSkeletons() {
  const grid = getEventGrid();
  grid.replaceChildren();

  for (let index = 0; index < 3; index += 1) {
    const skeleton = document.createElement("article");
    skeleton.className = "event-card event-card--skeleton";
    skeleton.setAttribute("aria-hidden", "true");
    skeleton.innerHTML = `
      <div class="event-card__skeleton-visual"></div>
      <div class="event-card__skeleton-body">
        <span class="event-card__skeleton-line event-card__skeleton-line--short"></span>
        <span class="event-card__skeleton-line event-card__skeleton-line--title"></span>
        <span class="event-card__skeleton-line"></span>
        <span class="event-card__skeleton-line event-card__skeleton-line--medium"></span>
      </div>
    `;
    grid.append(skeleton);
  }

  grid.hidden = false;
  noResults.hidden = true;
  resultsSummary.textContent = "Finding the closest events...";
}

function renderNoSemanticMatches(query) {
  semanticQuery = query;
  renderSemanticResults([]);
  filterSelect.value = "all";
  presenceFilter.value = "all";
  costFilter.value = "all";
  filterEvents();

  const heading = noResults.querySelector("h3");
  const copy = noResults.querySelector("p");
  heading.textContent = "No such event as described";
  copy.textContent = "Try describing a different event or use a broader query.";
  resultsSummary.textContent = "No such event as described";
  noResults.hidden = false;
}

function setAgentStatus(message, isLoading = false) {
  agentStatusText.textContent = message;
  agentStatus.classList.toggle("is-loading", isLoading);
}

async function submitSemanticSearch(event) {
  event.preventDefault();
  if (agentSubmit.disabled) return;

  const query = agentQuery.value.trim();
  if (!query) {
    setAgentStatus("Input query");
    agentQuery.focus();
    return;
  }

  setAgentStatus("Embedding query and searching events...", true);
  agentSubmit.disabled = true;
  renderLoadingSkeletons();

  try {
    const response = await fetch("/events/search", {
      method: "POST",
      headers: {
        "Accept": "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query }),
    });
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Event search failed.");
    }
    semanticQuery = data.query;
    if (!Array.isArray(data.events) || data.events.length === 0) {
      renderNoSemanticMatches(data.query);
      setAgentStatus("No such event as described.");
      return;
    }

    renderSemanticResults(data.events);
    filterSelect.value = "all";
    presenceFilter.value = "all";
    costFilter.value = "all";
    filterEvents();
    setAgentStatus(`Found ${data.events.length} relevant events.`);
  } catch (error) {
    setAgentStatus(error.message || "Event search failed.");
  } finally {
    agentSubmit.disabled = false;
    agentStatus.classList.remove("is-loading");
  }
}

agentTrigger?.addEventListener("click", () => {
  setAgentOpen(agentPanel.hidden);
});
agentClose?.addEventListener("click", () => setAgentOpen(false));
agentForm?.addEventListener("submit", submitSemanticSearch);
agentQuery?.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    agentForm.requestSubmit();
  }
});
filterSelect?.addEventListener("change", filterEvents);
presenceFilter?.addEventListener("change", filterEvents);
costFilter?.addEventListener("change", filterEvents);

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !agentPanel.hidden) setAgentOpen(false);
});

filterEvents();
