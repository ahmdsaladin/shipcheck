var form = document.querySelector("[data-appointment-form]");
if (form) {
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var status = form.querySelector("[data-form-status]");
    if (status) {
      status.textContent =
        "This is a template demo. Connect your form endpoint (or Framer forms) to send this request.";
      status.hidden = false;
    }
  });
}
