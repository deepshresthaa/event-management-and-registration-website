document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("verifyForm");
  const boxes = Array.from(document.querySelectorAll(".code-box"));
  const hidden = document.getElementById("code");
  const errorBox = document.getElementById("formError");
  const timer = document.getElementById("otp-timer");
  const verifyButton = document.getElementById("verify-submit");

  // Join the 6 boxes into the hidden "code" field
  const sync = () => { hidden.value = boxes.map((b) => b.value).join(""); };

  boxes.forEach((box, i) => {
    box.addEventListener("input", () => {
      box.value = box.value.replace(/\D/g, "").slice(0, 1);   // digits only
      sync();
      errorBox.classList.remove("is-visible");
      if (box.value && i < boxes.length - 1) boxes[i + 1].focus();
    });

    box.addEventListener("keydown", (e) => {
      if (e.key === "Backspace" && !box.value && i > 0) boxes[i - 1].focus();
      if (e.key === "ArrowLeft" && i > 0) boxes[i - 1].focus();
      if (e.key === "ArrowRight" && i < boxes.length - 1) boxes[i + 1].focus();
    });

    // Pasting the whole code fills all boxes
    box.addEventListener("paste", (e) => {
      e.preventDefault();
      const digits = (e.clipboardData.getData("text") || "").replace(/\D/g, "").slice(0, 6);
      digits.split("").forEach((d, idx) => { boxes[idx].value = d; });
      sync();
      boxes[Math.min(digits.length, boxes.length - 1)].focus();
    });
  });

  form.addEventListener("submit", (e) => {
    sync();
    if (hidden.value.length !== 6) {
      e.preventDefault();
      errorBox.textContent = "Please enter all 6 digits of the code.";
      errorBox.classList.add("is-visible");
    }
  });

  let secondsLeft = Number(timer?.dataset.secondsLeft || 0);
  function renderTimer() {
    if (secondsLeft <= 0) {
      timer.textContent = "This code has expired. Resend a code to continue.";
      timer.classList.add("is-expired");
      verifyButton.disabled = true;
      verifyButton.setAttribute("aria-disabled", "true");
      return;
    }
    const minutes = String(Math.floor(secondsLeft / 60)).padStart(2, "0");
    const seconds = String(secondsLeft % 60).padStart(2, "0");
    timer.textContent = `Code expires in ${minutes}:${seconds}`;
    secondsLeft -= 1;
  }
  renderTimer();
  if (secondsLeft > 0) {
    window.setInterval(renderTimer, 1000);
    boxes[0].focus();
  }
});
