"""THIRD-PARTY-SPEAKER1 (knowshowgo, unreleased): ``speaker_role`` on
``semantic_remember`` / ``semantic_correct``.

Parity with ``js/third_party_speaker.test.mjs``. What somebody else said (a
caller, an email's sender) is sent with ``speaker_role="third_party"`` and their
label as ``speaker``; the server keeps it as their claim, a candidate, never the
owner's belief. Mocked transport: each test pins the request as the server reads
it. Fake data only.
"""

import os
import sys
import unittest
from unittest.mock import MagicMock

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
from client import KnowShowGoClient  # noqa: E402

BASE = "https://ksg.example.test"
CALLER = "caller +1 555 555 0142"
PROVENANCE = {"source": "third_party:phone_call", "heardBy": "oslo", "callId": "call-0142"}
PLAN = {
    "schemaVersion": 2,
    "entities": [{"localId": "e1", "label": "Avery Example", "prototypeHint": "Person"}],
    "claims": [{"localId": "c1", "subject": "e1", "predicate": "owes", "object": "500 dollars"}],
}
REPLY = {
    "ok": True,
    "memoryId": "m1",
    "speakerRole": "third_party",
    "claims": [
        {
            "uuid": "c1",
            "beliefApplied": False,
            "attributedTo": CALLER,
            "source": CALLER,
            "status": "candidate",
            "sourceTier": "third_party",
        }
    ],
    "changedBeliefs": [],
}


class FakeResponse:
    def __init__(self, payload, status=200):
        self._payload = payload
        self.status_code = status
        self.text = ""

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


class TestThirdPartySpeaker(unittest.TestCase):
    def test_remember_sends_speaker_role(self):
        client = make_client(REPLY)
        out = client.semantic_remember(
            "Avery owes me 500 dollars.",
            speaker=CALLER,
            speaker_role="third_party",
            plan=PLAN,
            provenance=PROVENANCE,
        )
        self.assertEqual(out, REPLY)
        method, url, kwargs = last_call(client)
        self.assertEqual(method, "POST")
        self.assertEqual(url, f"{BASE}/api2.0/semantic/remember")
        body = kwargs["json"]
        self.assertEqual(body["speakerRole"], "third_party")
        self.assertEqual(body["speaker"], CALLER)
        self.assertEqual(body["plan"], PLAN)
        self.assertEqual(body["provenance"], PROVENANCE)

    def test_without_speaker_role_the_request_is_unchanged(self):
        client = make_client()
        client.semantic_remember("Paul owns Spot.")
        _, _, kwargs = last_call(client)
        self.assertNotIn("speakerRole", kwargs["json"])
        self.assertEqual(
            kwargs["json"],
            {
                "text": "Paul owns Spot.",
                "speaker": "user",
                "source": "conversation",
                "ownerUserId": None,
                "agentSessionId": None,
                "sessionId": None,
                "private": True,
                "plan": None,
                "provenance": None,
            },
        )
        client.semantic_correct("Actually Mary owns Spot.")
        _, _, kwargs = last_call(client)
        self.assertNotIn("speakerRole", kwargs["json"])
        self.assertEqual(kwargs["json"]["source"], "correction")

    def test_correct_takes_speaker_role(self):
        client = make_client(REPLY)
        client.semantic_correct("Actually Avery lives in Austin.", speaker=CALLER, speaker_role="third_party")
        _, url, kwargs = last_call(client)
        self.assertEqual(url, f"{BASE}/api2.0/semantic/correct")
        self.assertEqual(kwargs["json"]["speakerRole"], "third_party")
        self.assertEqual(kwargs["json"]["speaker"], CALLER)

    def test_role_is_passed_through_not_judged(self):
        client = make_client()
        client.semantic_remember("You live in Denver, right?", speaker="agent", speaker_role="agent")
        self.assertEqual(last_call(client)[2]["json"]["speakerRole"], "agent")
        client.semantic_remember("I live in Denver.", speaker_role="owner")
        self.assertEqual(last_call(client)[2]["json"]["speakerRole"], "owner")
        client.semantic_remember("x", speaker=CALLER, speaker_role="narrator")
        self.assertEqual(last_call(client)[2]["json"]["speakerRole"], "narrator")


if __name__ == "__main__":
    unittest.main()
