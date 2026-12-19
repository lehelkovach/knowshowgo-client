"""FLOCK-EVENTS1 (knowshowgo, unreleased): the meeting registry methods and the
validity parameters (``valid_from``, ``valid_to``, ``as_of``, ``during``).

Parity with ``js/meetings.test.mjs``. Mocked transport: each test pins the request
the method sends, as the server reads it (knowshowgo ``src/server/meeting-registry.js``).
Fake data only.
"""

import os
import sys
import unittest
from datetime import datetime, timezone
from unittest.mock import MagicMock

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
from client import KnowShowGoClient  # noqa: E402

BASE = "https://ksg.example.test"
UUID = "00000000-0000-4000-8000-000000000001"
ROW = {"name": "Monday Serenity", "day": 1, "time": "19:00", "city": "Springfield"}


class FakeResponse:
    def __init__(self, payload, status=200, text=None):
        self._payload = payload
        self.status_code = status
        self.text = text if text is not None else ""

    def raise_for_status(self):
        return None

    def json(self):
        return self._payload


def make_client(payload=None, text=None):
    client = KnowShowGoClient(BASE)
    client.session.request = MagicMock(return_value=FakeResponse(payload if payload is not None else {"ok": True}, text=text))
    return client


def last_call(client):
    args, kwargs = client.session.request.call_args
    return args[0], args[1], kwargs


class TestMeetings(unittest.TestCase):
    def test_import_meetings(self):
        reply = {"ok": True, "created": 1, "existing": 0, "updated": 0, "rejected": []}
        client = make_client(reply)
        self.assertEqual(client.import_meetings([ROW]), reply)
        method, url, kwargs = last_call(client)
        self.assertEqual((method, url), ("POST", f"{BASE}/api2.0/meetings/import"))
        self.assertEqual(kwargs["json"], [ROW])
        client.import_meetings([ROW], source="feed:example")
        self.assertEqual(last_call(client)[2]["json"], {"meetings": [ROW], "source": "feed:example"})
        with self.assertRaises(ValueError):
            client.import_meetings({"not": "a list"})

    def test_search_meetings_sends_only_what_was_given(self):
        client = make_client({"ok": True, "meetings": []})
        client.search_meetings()
        method, url, kwargs = last_call(client)
        self.assertEqual((method, url), ("GET", f"{BASE}/api2.0/meetings"))
        self.assertEqual({k: v for k, v in kwargs.get("params", {}).items() if k != "ownerUserId"}, {})
        client.search_meetings(
            day=1, time_from="18:00", time_to="21:00", city="Springfield", region="IL", postal_code="62701",
            type="O", q="serenity", lat=39.8, lng=-89.65, radius_km=10,
            as_of=datetime(2026, 12, 15, 10, 0, tzinfo=timezone.utc), during={"from": "2026-12-15", "to": None},
            limit=20, offset=40,
        )
        params = {k: v for k, v in last_call(client)[2]["params"].items() if k != "ownerUserId"}
        self.assertEqual(params, {
            "day": 1, "timeFrom": "18:00", "timeTo": "21:00", "city": "Springfield", "region": "IL",
            "postalCode": "62701", "type": "O", "q": "serenity", "lat": 39.8, "lng": -89.65, "radiusKm": 10,
            "asOf": "2026-12-15T10:00:00+00:00", "during": "2026-12-15/", "limit": 20, "offset": 40,
        })

    def test_get_meeting_formats(self):
        client = make_client({"ok": True, "meeting": {"name": "Monday Serenity"}})
        self.assertEqual(client.get_meeting(UUID)["meeting"]["name"], "Monday Serenity")
        method, url, kwargs = last_call(client)
        self.assertEqual((method, url), ("GET", f"{BASE}/api2.0/meetings/{UUID}"))
        self.assertNotIn("format", kwargs.get("params", {}))

        ics = make_client(text="BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n")
        self.assertEqual(ics.get_meeting(UUID, format="ics"), "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n")
        self.assertEqual(last_call(ics)[2]["params"]["format"], "ics")

        ld = make_client({"@type": "Event", "name": "Monday Serenity"})
        self.assertEqual(ld.get_meeting(UUID, format="jsonld")["@type"], "Event")
        self.assertEqual(last_call(ld)[2]["params"]["format"], "jsonld")

        with self.assertRaises(ValueError):
            client.get_meeting("")
        with self.assertRaises(ValueError):
            client.get_meeting(UUID, format="pdf")


class TestValidity(unittest.TestCase):
    def test_valid_from_and_to_on_a_claim(self):
        client = make_client({"ok": True})
        client.create_assertion("a", "b", "c")
        body = last_call(client)[2]["json"]
        self.assertNotIn("validFrom", body)
        self.assertNotIn("validTo", body)
        client.create_assertion("a", "b", "c", valid_from=datetime(2026, 12, 1, tzinfo=timezone.utc), valid_to="2027-01-01")
        body = last_call(client)[2]["json"]
        self.assertEqual(body["validFrom"], "2026-12-01T00:00:00+00:00")
        self.assertEqual(body["validTo"], "2027-01-01")

    def test_as_of_and_during_on_reads(self):
        client = make_client({"ok": True, "assertions": [], "snapshot": {}})
        client.get_assertions(subject="a")
        params = last_call(client)[2]["params"]
        self.assertNotIn("asOf", params)
        self.assertNotIn("during", params)
        client.get_assertions(subject="a", as_of="2026-12-15T09:00:00Z", during=("2026-12-01", None))
        params = last_call(client)[2]["params"]
        self.assertEqual((params["asOf"], params["during"]), ("2026-12-15T09:00:00Z", "2026-12-01/"))
        client.get_snapshot("e1")
        self.assertNotIn("asOf", last_call(client)[2].get("params", {}))
        client.get_snapshot("e1", as_of="2026-12-15T09:00:00Z")
        self.assertEqual(last_call(client)[2]["params"]["asOf"], "2026-12-15T09:00:00Z")


if __name__ == "__main__":
    unittest.main()
