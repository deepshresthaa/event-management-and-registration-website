import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from werkzeug.security import check_password_hash

from backend import server


class SignupFlowTests(unittest.TestCase):
    def setUp(self):
        self.temporary_directory = tempfile.TemporaryDirectory()
        self.database_path = Path(self.temporary_directory.name) / "users.db"
        self.database_patch = patch.object(server, "DATABASE_PATH", self.database_path)
        self.database_patch.start()
        server.initialize_database(self.database_path)
        server.app.config.update(TESTING=True, SECRET_KEY="test-secret")
        self.client = server.app.test_client()

    def tearDown(self):
        self.database_patch.stop()
        self.temporary_directory.cleanup()

    def signup(self):
        return self.client.post(
            "/signin",
            data={
                "username": "sample_user",
                "email": "sample@example.com",
                "password1": "a-strong-password",
                "password2": "a-strong-password",
            },
        )

    @patch("backend.server.send_verification_email")
    @patch("backend.server.generate_otp", return_value="041729")
    def test_verified_signup_creates_user_and_hashes_password(self, _otp, send_email):
        response = self.signup()
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.location, "/verify")
        send_email.assert_called_once_with("sample@example.com", "041729")

        with sqlite3.connect(self.database_path) as connection:
            pending = connection.execute(
                "SELECT otp_hash, password_hash FROM pending_signups"
            ).fetchone()
        self.assertNotEqual(pending[0], "041729")
        self.assertTrue(check_password_hash(pending[1], "a-strong-password"))

        response = self.client.post("/verify", data={"code": "041729"})
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.location, "/")

        with sqlite3.connect(self.database_path) as connection:
            user = connection.execute(
                "SELECT username, email, password_hash FROM users"
            ).fetchone()
            pending_count = connection.execute(
                "SELECT COUNT(*) FROM pending_signups"
            ).fetchone()[0]
        self.assertEqual(user[:2], ("sample_user", "sample@example.com"))
        self.assertTrue(check_password_hash(user[2], "a-strong-password"))
        self.assertEqual(pending_count, 0)

    @patch("backend.server.send_verification_email")
    @patch("backend.server.generate_otp", side_effect=["041729", "987654"])
    def test_expired_code_can_be_resent_before_account_creation(self, _otp, _send_email):
        self.signup()
        with sqlite3.connect(self.database_path) as connection:
            connection.execute("UPDATE pending_signups SET expires_at = 1")

        response = self.client.post("/verify", data={"code": "041729"})

        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.location, "/verify")
        with sqlite3.connect(self.database_path) as connection:
            user_count = connection.execute("SELECT COUNT(*) FROM users").fetchone()[0]
            pending_count = connection.execute(
                "SELECT COUNT(*) FROM pending_signups"
            ).fetchone()[0]
        self.assertEqual(user_count, 0)
        self.assertEqual(pending_count, 1)

        self.client.post("/resend-code")
        response = self.client.post("/verify", data={"code": "987654"})

        self.assertEqual(response.location, "/")
        with sqlite3.connect(self.database_path) as connection:
            user_count = connection.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        self.assertEqual(user_count, 1)

    @patch("backend.server.send_verification_email")
    @patch("backend.server.generate_otp", return_value="041729")
    def test_too_many_incorrect_codes_remove_pending_signup(self, _otp, _send_email):
        self.signup()

        for _ in range(server.OTP_MAX_ATTEMPTS):
            response = self.client.post("/verify", data={"code": "000000"})

        self.assertEqual(response.location, "/signin")
        with sqlite3.connect(self.database_path) as connection:
            pending_count = connection.execute(
                "SELECT COUNT(*) FROM pending_signups"
            ).fetchone()[0]
            user_count = connection.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        self.assertEqual(pending_count, 0)
        self.assertEqual(user_count, 0)

    @patch("backend.server.send_verification_email")
    @patch("backend.server.generate_otp", side_effect=["041729", "987654"])
    def test_resend_rotates_code_and_new_code_verifies_signup(self, _otp, send_email):
        self.signup()

        response = self.client.post("/resend-code")

        self.assertEqual(response.location, "/verify")
        self.assertEqual(
            send_email.call_args_list[1].args,
            ("sample@example.com", "987654"),
        )
        old_code_response = self.client.post("/verify", data={"code": "041729"})
        self.assertEqual(old_code_response.location, "/verify")
        new_code_response = self.client.post("/verify", data={"code": "987654"})
        self.assertEqual(new_code_response.location, "/")

        with sqlite3.connect(self.database_path) as connection:
            user_count = connection.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        self.assertEqual(user_count, 1)


if __name__ == "__main__":
    unittest.main()
