document.addEventListener("DOMContentLoaded", () => {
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
