document.addEventListener("DOMContentLoaded", () => {
  const navbar = document.getElementById("navbar");
  const toggle = document.getElementById("navToggle");
  const panel = document.getElementById("navPanel");
  const dropdown = document.getElementById("categoriesDropdown");
  const dropdownBtn = dropdown.querySelector(".navbar__dropdown-toggle");

  // Mobile menu open/close
  toggle.addEventListener("click", () => {
    const open = panel.classList.toggle("is-open");
    toggle.classList.toggle("is-open", open);
    toggle.setAttribute("aria-expanded", open);
  });

  // Categories dropdown open/close
  dropdownBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const open = dropdown.classList.toggle("is-open");
    dropdownBtn.setAttribute("aria-expanded", open);
  });

  // Close dropdown when clicking elsewhere or pressing Escape
  const closeDropdown = () => {
    dropdown.classList.remove("is-open");
    dropdownBtn.setAttribute("aria-expanded", "false");
  };
  document.addEventListener("click", closeDropdown);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeDropdown(); });

  // Soft shadow once the page is scrolled
  const onScroll = () => navbar.classList.toggle("is-scrolled", window.scrollY > 8);
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();
});