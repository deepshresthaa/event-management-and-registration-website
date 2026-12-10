document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("signinForm");
  const password1 = document.getElementById("password1");
  const password2 = document.getElementById("password2");
  const errorBox = document.getElementById("formError");

  function showError(message) {
    errorBox.textContent = message;
    errorBox.classList.add("is-visible");
    password2.classList.add("is-invalid");
    errorBox.classList.remove("is-shaking");
    void errorBox.offsetWidth;          // restart the animation
    errorBox.classList.add("is-shaking");
  }

  function clearError() {
    errorBox.textContent = "";
    errorBox.classList.remove("is-visible", "is-shaking");
    password2.classList.remove("is-invalid");
  }

  // Block the submit if the two passwords differ
  form.addEventListener("submit", (event) => {
    if (password1.value !== password2.value) {
      event.preventDefault();
      showError("Passwords do not match. Please re-enter them.");
      password2.focus();
    }
  });

  // Tell the user as soon as they leave the confirm field
  password2.addEventListener("blur", () => {
    if (password2.value && password1.value !== password2.value) {
      showError("Passwords do not match. Please re-enter them.");
    }
  });

  [password1, password2].forEach((input) => input.addEventListener("input", clearError));

  // Show / Hide password buttons
  document.querySelectorAll("[data-toggle-password]").forEach((button) => {
    button.addEventListener("click", () => {
      const input = document.getElementById(button.dataset.togglePassword);
      const reveal = input.type === "password";
      input.type = reveal ? "text" : "password";
      button.textContent = reveal ? "Hide" : "Show";
    });
  });
});