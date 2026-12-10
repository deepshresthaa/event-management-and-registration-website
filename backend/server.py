from flask import Flask, render_template, url_for, request, session, redirect, flash
from authlib.integrations.flask_client import OAuth
import os
from dotenv import load_dotenv


app = Flask(
    __name__,
    template_folder="../frontend/templates",
    static_folder="../frontend/static",
)
load_dotenv()

app.secret_key = os.getenv("FLASK_SECRET_KEY")

oauth = OAuth(app)
oauth.register(
    name="google",
    client_id=os.getenv("GOOGLE_CLIENT_ID"),
    client_secret=os.getenv("GOOGLE_CLIENT_SECRET"),
    server_metadata_url="https://accounts.google.com/.well-known/openid-configuration",
    client_kwargs={
        "scope": "openid email profile"
    }
)

# ---------- Real route ----------
@app.route("/")
def home():
    return render_template("general/home.html")

@app.route("/login/google/callback")
def google_callback():
    token = oauth.google.authorize_access_token()

    user = token["userinfo"]

    return "Login successful"


@app.route("/login/google")
def google_login():

    redirect_uri = url_for(
        "google_callback",
        _external=True
    )

    return oauth.google.authorize_redirect(
        redirect_uri
    )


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


# TODO(backend): add real /profile, /recommended, /upcoming routes


if __name__ == "__main__":
    app.run(debug=True)