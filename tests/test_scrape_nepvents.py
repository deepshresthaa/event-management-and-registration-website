import unittest
from unittest.mock import patch

import requests

import scrape_nepvents


class FakeResponse:
    def __init__(self, status_code, headers=None):
        self.status_code = status_code
        self.headers = headers or {}

    def raise_for_status(self):
        if self.status_code >= 400:
            raise requests.HTTPError(response=self)


class FakeSession:
    def __init__(self, responses):
        self.responses = iter(responses)
        self.request_count = 0

    def get(self, url, timeout):
        self.request_count += 1
        return next(self.responses)


class FetchRateLimitTests(unittest.TestCase):
    @patch("scrape_nepvents.time.sleep")
    def test_retries_after_server_retry_after_seconds(self, sleep):
        session = FakeSession(
            [
                FakeResponse(429, {"Retry-After": "12"}),
                FakeResponse(200),
            ]
        )

        result = scrape_nepvents.fetch(session, "https://example.test")

        self.assertEqual(result.status_code, 200)
        self.assertEqual(session.request_count, 2)
        sleep.assert_called_once_with(12.0)

    @patch("scrape_nepvents.random.uniform", return_value=0)
    @patch("scrape_nepvents.time.sleep")
    def test_uses_backoff_if_retry_after_is_missing(self, sleep, _jitter):
        session = FakeSession([FakeResponse(429), FakeResponse(200)])

        scrape_nepvents.fetch(session, "https://example.test")

        sleep.assert_called_once_with(scrape_nepvents.INITIAL_BACKOFF_SECONDS)

    @patch("scrape_nepvents.time.sleep")
    def test_stops_after_bounded_retries(self, sleep):
        session = FakeSession(
            [FakeResponse(429) for _ in range(scrape_nepvents.MAX_RATE_LIMIT_RETRIES + 1)]
        )

        with self.assertRaisesRegex(requests.HTTPError, "continued rate-limiting"):
            scrape_nepvents.fetch(session, "https://example.test")

        self.assertEqual(
            session.request_count,
            scrape_nepvents.MAX_RATE_LIMIT_RETRIES + 1,
        )
        self.assertEqual(sleep.call_count, scrape_nepvents.MAX_RATE_LIMIT_RETRIES)


if __name__ == "__main__":
    unittest.main()
