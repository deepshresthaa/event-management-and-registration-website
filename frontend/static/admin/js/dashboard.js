document.querySelectorAll("[data-review-form]").forEach((form) => {
  form.addEventListener("submit", (event) => {
    const submitter = event.submitter;
    if (submitter?.matches("[data-reject]") &&
        !window.confirm("Reject this submission? The submitter will see the decision and any review note on their profile.")) {
      event.preventDefault();
    }
  });
});
