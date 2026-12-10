import os
import unittest
from unittest.mock import patch

from backend import email_service


class EmailServiceTests(unittest.TestCase):
    @patch("backend.email_service.smtplib.SMTP")
    def test_sends_html_to_each_recipient_over_starttls(self, smtp_class):
        smtp = smtp_class.return_value.__enter__.return_value
        with patch.dict(
            os.environ,
            {"SMTP_EMAIL": "sender@example.com", "SMTP_APP_PASSWORD": "app-password"},
        ):
            email_service.send_html_email(
                ["first@example.com", "second@example.com"],
                "Verification",
                "<p>Message</p>",
            )

        smtp.starttls.assert_called_once_with()
        smtp.login.assert_called_once_with("sender@example.com", "app-password")
        self.assertEqual(smtp.send_message.call_count, 2)
        self.assertEqual(smtp.send_message.call_args_list[0].args[0]["To"], "first@example.com")
        self.assertEqual(smtp.send_message.call_args_list[1].args[0]["To"], "second@example.com")

    def test_missing_smtp_configuration_raises_explicit_error(self):
        with patch.dict(os.environ, {"SMTP_EMAIL": "", "SMTP_APP_PASSWORD": ""}):
            with self.assertRaises(email_service.EmailConfigurationError):
                email_service.send_html_email("user@example.com", "Verification", "<p>Code</p>")


if __name__ == "__main__":
    unittest.main()
