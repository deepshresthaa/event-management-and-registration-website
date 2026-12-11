document.addEventListener("DOMContentLoaded", () => {
  const uberButton = document.getElementById("openUberRoute");
  if (uberButton) {
    uberButton.addEventListener("click", () => {
      const latitude = Number(uberButton.dataset.latitude);
      const longitude = Number(uberButton.dataset.longitude);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;

      const destination = {
        latitude,
        longitude,
        addressLine1: uberButton.dataset.name || "Event venue",
        addressLine2: uberButton.dataset.address || "",
      };
      const url = new URL("https://m.uber.com/looking");
      url.searchParams.set("client_id", "St9LhmoU1B2EGf4T3bPgcXLe4KI4zwm_");
      url.searchParams.set("drop[0]", JSON.stringify(destination));

      // Leave pickup unset so Uber can use the rider's current location or let
      // them choose a pickup point in Uber.
      window.open(url.toString(), "_blank", "noopener,noreferrer");
    });
  }

  const element = document.getElementById("event-detail-map");
  if (!element || !window.L) return;

  const latitude = Number(element.dataset.latitude);
  const longitude = Number(element.dataset.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;

  const map = L.map(element).setView([latitude, longitude], 15);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
  L.marker([latitude, longitude]).addTo(map);
});
