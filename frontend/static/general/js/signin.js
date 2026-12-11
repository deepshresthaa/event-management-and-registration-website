document.addEventListener("DOMContentLoaded", () => {
  const tabs = Array.from(document.querySelectorAll("[data-auth-tab]"));
  const panels = Array.from(document.querySelectorAll("[data-auth-panel]"));

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const selected = tab.dataset.authTab;
      tabs.forEach((item) => {
        const active = item === tab;
        item.classList.toggle("is-active", active);
        item.setAttribute("aria-selected", String(active));
      });
      panels.forEach((panel) => {
        panel.hidden = panel.dataset.authPanel !== selected;
      });
    });
  });

  const signupForm = document.getElementById("signup-form");
  const password = document.getElementById("signup-password");
  const confirmation = document.getElementById("signup-password-confirm");
  const errorBox = document.getElementById("signup-error");

  function showPasswordError(message) {
    errorBox.textContent = message;
    errorBox.classList.add("is-visible", "is-shaking");
    confirmation.classList.add("is-invalid");
  }

  function clearPasswordError() {
    errorBox.textContent = "";
    errorBox.classList.remove("is-visible", "is-shaking");
    confirmation.classList.remove("is-invalid");
  }

  signupForm?.addEventListener("submit", (event) => {
    if (password.value !== confirmation.value) {
      event.preventDefault();
      showPasswordError("Passwords do not match. Please re-enter them.");
      confirmation.focus();
    }
  });
  [password, confirmation].forEach((input) => {
    input?.addEventListener("input", clearPasswordError);
  });

  document.querySelectorAll("[data-toggle-password]").forEach((button) => {
    button.addEventListener("click", () => {
      const input = document.getElementById(button.dataset.togglePassword);
      const reveal = input.type === "password";
      input.type = reveal ? "text" : "password";
      button.textContent = reveal ? "Hide" : "Show";
    });
  });
});
