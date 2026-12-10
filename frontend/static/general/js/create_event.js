document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("eventForm");
  const byId = (id) => document.getElementById(id);

  /* ---------- 1. Show / hide fields depending on a radio choice ---------- */
  // <div data-show-when="participation_mode:offline,hybrid"> is shown only for those values.
  // Hidden fields are disabled, so they are not validated or submitted.
  const conditionals = Array.from(form.querySelectorAll("[data-show-when]"));
  const venueMapElement = byId("venue-map");
  const latitudeInput = byId("venue_latitude");
  const longitudeInput = byId("venue_longitude");
  const venueMapStatus = byId("venue-map-status");
  let venueMap = null;

  function updateConditionals() {
    conditionals.forEach((block) => {
      const [name, values] = block.dataset.showWhen.split(":");
      const selected = form.querySelector(`input[name="${name}"]:checked`);
      const show = !!selected && values.split(",").includes(selected.value);

      block.hidden = !show;
      block.querySelectorAll("input, select, textarea").forEach((el) => {
        el.disabled = !show;
        if (el.hasAttribute("data-req")) el.required = show;
      });
      if (show && venueMap && block.contains(venueMapElement)) {
        requestAnimationFrame(() => venueMap.invalidateSize());
      }
    });
  }
  form.querySelectorAll("input[type=radio]").forEach((r) => r.addEventListener("change", updateConditionals));
  updateConditionals();

  /* ---------- 1a. Venue map and coordinate selection ---------- */
  if (venueMapElement && window.L) {
    venueMap = L.map(venueMapElement).setView([27.7172, 85.3240], 12);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(venueMap);

    let venueMarker = null;
    function setVenueLocation(latlng, moveMap) {
      const latitude = Number(latlng.lat);
      const longitude = Number(latlng.lng);
      latitudeInput.value = latitude.toFixed(6);
      longitudeInput.value = longitude.toFixed(6);
      venueMapStatus.textContent = `Selected coordinates: ${latitude.toFixed(6)}, ${longitude.toFixed(6)}`;
      if (!venueMarker) venueMarker = L.marker([latitude, longitude]).addTo(venueMap);
      else venueMarker.setLatLng([latitude, longitude]);
      if (moveMap) venueMap.setView([latitude, longitude], Math.max(venueMap.getZoom(), 15));
    }

    venueMap.on("click", (event) => setVenueLocation(event.latlng, false));
    [latitudeInput, longitudeInput].forEach((input) => {
      input.addEventListener("change", () => {
        const latitude = Number(latitudeInput.value);
        const longitude = Number(longitudeInput.value);
        if (latitudeInput.value && longitudeInput.value &&
            latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180) {
          setVenueLocation({ lat: latitude, lng: longitude }, true);
        }
      });
    });
  } else if (venueMapStatus) {
    venueMapStatus.textContent = "The map could not load. You can enter the coordinates manually.";
  }

  /* ---------- 2. "Open to Everyone" clears the other audience options (and vice versa) ---------- */
  form.querySelectorAll("[data-exclusive]").forEach((group) => {
    const exclusive = group.dataset.exclusive;
    const boxes = Array.from(group.querySelectorAll("input[type=checkbox]"));
    boxes.forEach((box) => {
      box.addEventListener("change", () => {
        if (!box.checked) return;
        boxes.forEach((other) => {
          if (other === box) return;
          if (box.value === exclusive || other.value === exclusive) other.checked = false;
        });
      });
    });
  });

  /* ---------- 3. Tag inputs ---------- */
  const MAX_TAGS = 10;

  function clearGroupError(el) {
    const group = el.closest("[data-group]");
    const error = group && group.querySelector("[data-group-error]");
    if (error) error.hidden = true;
  }

  form.querySelectorAll("[data-tag-input]").forEach((root) => {
    const name = root.dataset.name;
    const list = root.querySelector("[data-tag-list]");
    const field = root.querySelector(".tag-input__field");

    const tagValues = () => Array.from(list.querySelectorAll("input")).map((i) => i.value.toLowerCase());
    const exists = (text) => tagValues().includes(text.toLowerCase());

    function syncSuggestions() {
      root.querySelectorAll("[data-add-tag]").forEach((btn) => {
        btn.classList.toggle("is-added", exists(btn.dataset.addTag));
      });
    }

    function removeTag(chip) {
      chip.remove();
      syncSuggestions();
    }

    function addTag(raw) {
      const text = raw.trim().replace(/\s+/g, " ");
      if (!text || exists(text) || list.children.length >= MAX_TAGS) return;

      const chip = document.createElement("span");
      chip.className = "tag";

      const label = document.createElement("span");
      label.textContent = text;

      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "×";
      remove.setAttribute("aria-label", `Remove ${text}`);
      remove.addEventListener("click", () => removeTag(chip));

      const hidden = document.createElement("input");   // this is what the backend receives
      hidden.type = "hidden";
      hidden.name = name;
      hidden.value = text;

      chip.append(label, remove, hidden);
      list.appendChild(chip);
      syncSuggestions();
      clearGroupError(root);
    }

    field.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === ",") {
        e.preventDefault();                              // do not submit the form
        addTag(field.value.replace(/,/g, ""));
        field.value = "";
      } else if (e.key === "Backspace" && !field.value && list.lastElementChild) {
        removeTag(list.lastElementChild);
      }
    });
    field.addEventListener("blur", () => { addTag(field.value); field.value = ""; });

    // Suggestion buttons toggle a tag on and off
    root.querySelectorAll("[data-add-tag]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const text = btn.dataset.addTag;
        if (exists(text)) {
          const chip = Array.from(list.children).find((c) => c.querySelector("input").value.toLowerCase() === text.toLowerCase());
          if (chip) removeTag(chip);
        } else {
          addTag(text);
        }
      });
    });
  });

  /* ---------- 4. "Pick at least one" groups ---------- */
  const groupCount = (group) => group.querySelectorAll("input:checked, .tag").length;

  form.addEventListener("change", (e) => {
    if (e.target.closest("[data-group]")) clearGroupError(e.target);
  });

  form.addEventListener("submit", (e) => {
    const missing = Array.from(form.querySelectorAll("[data-group][data-required]"))
      .filter((group) => groupCount(group) === 0);
    if (missing.length === 0) return;

    e.preventDefault();
    missing.forEach((g) => { g.querySelector("[data-group-error]").hidden = false; });
    missing[0].scrollIntoView({ behavior: "smooth", block: "center" });
  });

  /* ---------- 5. Image uploads with preview ---------- */
  form.querySelectorAll("[data-image-input]").forEach((box) => {
    const input = box.querySelector("input[type=file]");
    const preview = box.querySelector("[data-preview]");
    const maxMB = Number(box.dataset.maxMb || 5);

    input.addEventListener("change", () => {
      input.setCustomValidity("");
      const file = input.files[0];

      if (!file) {
        preview.hidden = true;
        box.classList.remove("has-file");
        return;
      }
      if (!file.type.startsWith("image/")) {
        input.setCustomValidity("Please choose an image file (PNG, JPG or WebP).");
        input.reportValidity();
        return;
      }
      if (file.size > maxMB * 1024 * 1024) {
        input.setCustomValidity(`This image is larger than ${maxMB} MB. Please choose a smaller one.`);
        input.reportValidity();
        return;
      }
      preview.src = URL.createObjectURL(file);
      preview.hidden = false;
      box.classList.add("has-file");
    });
  });

  /* ---------- 6. Tagline counter ---------- */
  const tagline = byId("tagline");
  const taglineCount = byId("taglineCount");
  tagline.addEventListener("input", () => { taglineCount.textContent = `${tagline.value.length}/140`; });

  /* ---------- 7. Date and time checks ---------- */
  const startDate = byId("start_date");
  const endDate = byId("end_date");
  const startTime = byId("start_time");
  const endTime = byId("end_time");
  const deadline = byId("registration_deadline");
  const today = new Date().toLocaleDateString("en-CA");   // YYYY-MM-DD in local time
  startDate.min = today;

  function checkDates() {
    [endDate, endTime, deadline].forEach((el) => el.setCustomValidity(""));
    endDate.min = startDate.value || today;

    if (startDate.value && endDate.value && endDate.value < startDate.value) {
      endDate.setCustomValidity("The end date cannot be before the start date.");
    } else if (startDate.value && endDate.value === startDate.value &&
               startTime.value && endTime.value && endTime.value <= startTime.value) {
      endTime.setCustomValidity("The end time must be after the start time on the same day.");
    }

    if (deadline.value && startDate.value) {
      const eventStart = new Date(`${startDate.value}T${startTime.value || "00:00"}`);
      if (new Date(deadline.value) > eventStart) {
        deadline.setCustomValidity("Registration must close before the event starts.");
      }
    }
  }
  [startDate, endDate, startTime, endTime, deadline].forEach((el) => el.addEventListener("change", checkDates));
  form.querySelector("button[type=submit]").addEventListener("click", checkDates);   // runs before the browser validates

  /* ---------- 8. FAQ rows (add / remove) ---------- */
  const faqList = byId("faqList");
  const faqTemplate = byId("faqTemplate");
  const addFaq = byId("addFaq");
  const MAX_FAQ = 15;

  function addFaqRow() {
    if (faqList.children.length >= MAX_FAQ) return;
    faqList.appendChild(faqTemplate.content.cloneNode(true));
    addFaq.hidden = faqList.children.length >= MAX_FAQ;
  }
  faqList.addEventListener("click", (e) => {
    const button = e.target.closest(".faq-remove");
    if (!button) return;
    button.closest(".faq-item").remove();
    addFaq.hidden = false;
  });
  addFaq.addEventListener("click", addFaqRow);
  addFaqRow();   // start with one empty row

  /* ---------- 9. Highlight the current section in the side menu ---------- */
  const links = Array.from(document.querySelectorAll(".ce-nav a"));
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      links.forEach((link) => {
        link.classList.toggle("is-active", link.getAttribute("href") === `#${entry.target.id}`);
      });
    });
  }, { rootMargin: "-30% 0px -60% 0px" });

  links.forEach((link) => {
    const section = document.querySelector(link.getAttribute("href"));
    if (section) observer.observe(section);
  });
});
