"""FLOCK-LISTS1 + FLOCK-CARD1 (knowshowgo, unreleased): the typed topic list methods.

Parity with ``js/topic_lists.test.mjs``. Mocked transport: each test pins the
request the method sends, as the server reads it (knowshowgo
``src/server/user-topic-lists.js``, ``graph-search.js``). Fake data only.
"""

import os
import sys
import unittest
from unittest.mock import MagicMock

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
from client import KnowShowGoClient  # noqa: E402

BASE = "https://ksg.example.test"


def U(n):
    return f"00000000-0000-4000-8000-{n:012d}"


class FakeResponse:
    def __init__(self, payload, status=200):
        self._payload = payload
        self.status_code = status

    def raise_for_status(self):
        return None

    def json(self):
        return self._payload


def make_client(payload=None):
    client = KnowShowGoClient(BASE)
    client.session.request = MagicMock(return_value=FakeResponse(payload if payload is not None else {"ok": True}))
    return client


def last_call(client):
    args, kwargs = client.session.request.call_args
    return args[0], args[1], kwargs


class TestTopicLists(unittest.TestCase):
    def test_put_topic_list_entry(self):
        reply = {"ok": True, "created": True, "entry": {"entryUuid": U(2)}}
        client = make_client(reply)
        self.assertEqual(client.put_topic_list_entry("interest", topic_uuid=U(1)), reply)
        method, url, kwargs = last_call(client)
        self.assertEqual((method, url), ("PUT", f"{BASE}/api2.0/me/topic-lists/interest/entries"))
        self.assertEqual(kwargs["json"], {"topicUuid": U(1)})
        client.put_topic_list_entry("have", topic="hand planes", visibility="private", user_profile_uuid=U(3), app_id="barter")
        self.assertEqual(last_call(client)[2]["json"], {"topic": "hand planes", "visibility": "private", "userProfileUuid": U(3), "appId": "barter"})
        client.put_topic_list_entry("interest", topic="slam poetry", proposed=True, provenance={"source": "agent:example"})
        self.assertEqual(last_call(client)[2]["json"], {"topic": "slam poetry", "proposed": True, "provenance": {"source": "agent:example"}})
        with self.assertRaisesRegex(ValueError, "list_type_key is required"):
            client.put_topic_list_entry("", topic="x")
        with self.assertRaisesRegex(ValueError, "topic_uuid or topic is required"):
            client.put_topic_list_entry("interest")

    def test_lists_accept_remove(self):
        client = make_client()
        client.list_topic_lists()
        self.assertEqual(last_call(client)[:2], ("GET", f"{BASE}/api2.0/me/topic-lists"))
        client.list_topic_list_entries("can_do", status="proposed")
        method, url, kwargs = last_call(client)
        self.assertEqual((method, url), ("GET", f"{BASE}/api2.0/me/topic-lists/can_do/entries"))
        self.assertEqual(kwargs["params"], {"status": "proposed"})
        client.accept_topic_list_entry("interest", U(4), visibility="private")
        method, url, kwargs = last_call(client)
        self.assertEqual((method, url), ("POST", f"{BASE}/api2.0/me/topic-lists/interest/entries/{U(4)}/accept"))
        self.assertEqual(kwargs["json"], {"visibility": "private"})
        client.remove_topic_list_entry("have", U(5), reason="sold")
        method, url, kwargs = last_call(client)
        self.assertEqual((method, url), ("POST", f"{BASE}/api2.0/me/topic-lists/have/entries/{U(5)}/remove"))
        self.assertEqual(kwargs["json"], {"reason": "sold"})
        with self.assertRaisesRegex(ValueError, "entry_uuid are required"):
            client.accept_topic_list_entry("interest", "")

    def test_types_search_card(self):
        client = make_client()
        client.list_topic_list_types()
        self.assertEqual(last_call(client)[:2], ("GET", f"{BASE}/api2.0/topic-list-types"))
        client.create_topic_list_type("learning", label="Learning", app_hint="any")
        method, url, kwargs = last_call(client)
        self.assertEqual((method, url), ("POST", f"{BASE}/api2.0/topic-list-types"))
        self.assertEqual(kwargs["json"], {"listTypeKey": "learning", "label": "Learning", "appHint": "any"})
        client.search_graph(topic_uuids=[U(1)], mode="all", types=["user"], list_type_keys=["have"])
        method, url, kwargs = last_call(client)
        self.assertEqual((method, url), ("POST", f"{BASE}/api2.0/search/graph"))
        self.assertEqual(kwargs["json"], {"topicUuids": [U(1)], "mode": "all", "types": ["user"], "listTypeKeys": ["have"]})
        with self.assertRaisesRegex(ValueError, "query or topic_uuids is required"):
            client.search_graph()
        client.get_profile_topic_lists(U(6))
        self.assertEqual(last_call(client)[:2], ("GET", f"{BASE}/api2.0/profiles/{U(6)}/topic-lists"))

    def test_my_profile(self):
        reply = {"ok": True, "created": True, "profile": {"userProfileUuid": U(9), "displayName": "Avery"}}
        client = make_client(reply)
        self.assertEqual(client.get_my_profile(), reply)
        self.assertEqual(last_call(client)[:2], ("GET", f"{BASE}/api2.0/me/profile"))
        client.put_my_profile(display_name="Avery", biography="Tide pools")
        method, url, kwargs = last_call(client)
        self.assertEqual((method, url), ("PUT", f"{BASE}/api2.0/me/profile"))
        self.assertEqual(kwargs["json"], {"displayName": "Avery", "biography": "Tide pools"})
        client.put_my_profile(biography="Only the bio changes")
        self.assertEqual(last_call(client)[2]["json"], {"biography": "Only the bio changes"})


if __name__ == "__main__":
    unittest.main()
