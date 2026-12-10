from flask import Flask, render_template, request, session, redirect, flash

app = Flask(
    __name__,
    template_folder="../frontend/templates",
    static_folder="../frontend/static",
)
app.secret_key = "dev-only-key"   # needed for session and flash


# ---------- Real route ----------
@app.route("/")
def home():
    return render_template("general/home.html")


# ---------- TEMPORARY STUBS (frontend testing only) ----------
# ===== TEMPORARY FRONTEND STUBS: backend, replace each with the real logic =====

# TODO(backend): real signup, see the notes at the top of signin.html
@app.route("/signin", methods=["GET", "POST"])
def signin():
    if request.method == "POST":
        session["pending_email"] = request.form["email"]
        session["pending_username"] = request.form["username"]
        return redirect("/verify")
    return render_template("general/signin.html")

# TODO(backend): generate, email and verify the real 6-digit code (stub accepts 123456)
@app.route("/verify", methods=["GET", "POST"])
def verify():
    if "pending_email" not in session:
        return redirect("/signin")
    if request.method == "POST":
        if request.form["code"] == "123456":
            session["user"] = session.pop("pending_username")
            session.pop("pending_email")
            return redirect("/")
        flash("Invalid or expired code. Please try again.", "error")
        return redirect("/verify")
    return render_template("general/verify.html")

# TODO(backend): send a new code by email
@app.route("/resend-code", methods=["POST"])
def resend_code():
    flash("A new code has been sent.", "success")
    return redirect("/verify")

# TODO(backend): implement the Google OAuth flow and callback
@app.route("/auth/google")
def google_login():
    flash("Google sign-in is not connected yet.", "error")
    return redirect("/signin")

# TODO(backend): add real /profile, /recommended, /upcoming routes
# ===== END TEMPORARY STUBS =====

@app.route("/fake-logout")
def fake_logout():
    session.clear()
    return redirect("/")
# --------------------------------------------------------------


if __name__ == "__main__":
    app.run(debug=True)