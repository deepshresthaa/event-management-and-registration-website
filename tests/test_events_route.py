import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from backend import server


class EventsRouteTests(unittest.TestCase):
    def test_events_route_renders_event_cards(self):
        events = [
            {
                "title": "Sample Kathmandu Meetup",
                "location": "Kathmandu",
                "event_date": "2026-12-20",
                "date_label": "Dec 20, 2026",
                "registration_ends": "",
                "organizer": "Community Group",
                "cost": "Free",
                "type": ["offline"],
                "tags": ["technology"],
                "description": "A local technology meetup.",
                "registration_url": "https://example.com/register",
                "image_url": "",
            }
        ]
        with patch.object(server, "load_events", return_value=events):
            response = server.app.test_client().get("/events")

        self.assertEqual(response.status_code, 200)
        self.assertIn(b"Sample Kathmandu Meetup", response.data)
        self.assertIn(b' class="event-card"', response.data)
        self.assertIn(b"View event", response.data)
        self.assertIn(b"event-filter", response.data)

    def test_load_events_reads_all_events_fields(self):
        rows = [
            {
                "title": "JSON Event",
                "location": "Pokhara",
                "event_date": {"start": "2026-12-22", "end": "2026-12-22"},
                "presence": "online",
                "tags": ["ai", "community"],
                "url_to_the_registration": "https://example.com/register",
                "event_url": "https://example.com/event",
            },
            {
                "title": "Hybrid Event",
                "event_date": {"start": "2026-12-24", "end": "2026-12-26"},
                "presence": "hybrid",
                "cost": "NPR 500",
            },
        ]
        with tempfile.TemporaryDirectory() as temporary_directory:
            json_path = Path(temporary_directory) / "events.json"
            json_path.write_text(json.dumps(rows), encoding="utf-8")
            with patch.object(server, "EVENTS_JSON", json_path):
                events = server.load_events()

        self.assertEqual(len(events), 2)
        self.assertEqual(events[0]["title"], "JSON Event")
        self.assertEqual(events[0]["date_label"], "Dec 22, 2026")
        self.assertEqual(events[0]["type"], ["online"])
        self.assertEqual(events[0]["tags"], ["ai", "community"])
        self.assertEqual(events[0]["registration_url"], "https://example.com/register")
        self.assertEqual(events[1]["type"], ["online", "offline"])
        self.assertEqual(events[1]["cost"], "NPR 500")
        self.assertEqual(events[1]["date_label"], "Dec 24 - Dec 26, 2026")


if __name__ == "__main__":
    unittest.main()
