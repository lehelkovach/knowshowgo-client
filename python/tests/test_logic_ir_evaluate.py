"""LOGIC-IR-CLIENT1: ``evaluate(formula, entailment=..., as_of=...)``.

"Does what is stored about this owner answer this question?" through
POST /api2.0/logic-ir/evaluate with ``entailment`` (knowshowgo GROUND-Q1).
Python parity for ``js/logic_ir_evaluate.test.mjs``. Mocked transport; fake
data only.
"""

import os
import sys
import unittest
from unittest.mock import MagicMock

import requests

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
from client import KnowShowGoClient, KsgEvaluateError  # noqa: E402

BASE = "https://ksg.example.test"


def U(n):
    return f"00000000-0000-4000-8000-{n:012d}"


ATOM = {
    "kind": "Predicate",
    "predicate": {"kind": "ConceptRef", "uuid": U(1)},
    "args": [{"kind": "EntityRef", "uuid": U(2)}, {"kind": "EntityRef", "uuid": U(3)}],
}
BECAUSE = {"claims": [U(9)], "steps": [{"within": [U(4), U(5)]}, {"within": [U(5), U(3)]}]}
YES = {
    "decision": "evaluated", "truth": "true", "diagnostics": [],
    "atoms": [{"path": "$", "truth": "true", "because": BECAUSE}], "claimsConsulted": [U(9)],
    "entailment": {"revision": "entail@x", "asOf": 2026},
}


class FakeResponse:
    def __init__(self, payload, status=200):
        self.status_code = status
        self._payload = payload
        self.headers = requests.structures.CaseInsensitiveDict({})

    def raise_for_status(self):
        if self.status_code >= 400:
            raise requests.HTTPError(f"{self.status_code} error", response=self)

    def json(self):
        return self._payload


def make_client(payload=None, status=200, **kwargs):
    client = KnowShowGoClient(BASE, **kwargs)
    client.session.request = MagicMock(return_value=FakeResponse(YES if payload is None else payload, status))
    return client


def last_body(client):
    _args, kwargs = client.session.request.call_args
    return kwargs["json"]


class EvaluateTest(unittest.TestCase):
    def test_posts_entailment_and_answers_yes_with_its_derivation(self):
        c = make_client()
        out = c.evaluate(ATOM, as_of=2026)
        args, kwargs = c.session.request.call_args
        self.assertEqual((args[0], args[1]), ("POST", f"{BASE}/api2.0/logic-ir/evaluate"))
        self.assertEqual(kwargs["json"]["ir"], {"logicIrVersion": "0.1.0", **ATOM})
        self.assertEqual(kwargs["json"]["entailment"], {"asOf": 2026})
        self.assertEqual((out["answer"], out["truth"], out["bindings"]), ("yes", "true", []))
        self.assertEqual(out["derivation"]["claims"], [U(9)])
        self.assertEqual(out["derivation"]["atoms"][0]["because"], BECAUSE)
        self.assertEqual(out["result"], YES)
        self.assertFalse(out["refused"])

    def test_entailment_default_scales_and_plain_reading(self):
        c = make_client()
        c.evaluate(ATOM)
        self.assertIs(last_body(c)["entailment"], True)
        c.evaluate(ATOM, entailment={"scales": {"skill": ["basic", "expert"]}}, as_of=2025)
        self.assertEqual(last_body(c)["entailment"], {"scales": {"skill": ["basic", "expert"]}, "asOf": 2025})
        c.evaluate(ATOM, entailment=False, bindings=[{"x": U(2)}], domain_limit=20)
        body = last_body(c)
        self.assertNotIn("entailment", body)
        self.assertEqual((body["bindings"], body["domainLimit"]), ([{"x": U(2)}], 20))
        c.evaluate({"logicIrVersion": "0.0.1", **ATOM})
        self.assertEqual(last_body(c)["ir"]["logicIrVersion"], "0.0.1")
        self.assertNotIn("record", last_body(c))

    def test_no_unknown_and_witnesses(self):
        self.assertEqual(make_client({**YES, "truth": "false"}).evaluate(ATOM)["answer"], "no")
        unknown = make_client({"decision": "evaluated", "truth": "unknown", "atoms": [], "claimsConsulted": []}).evaluate(ATOM)
        self.assertEqual((unknown["answer"], unknown["bindings"], unknown["derivation"]["claims"]), ("unknown", [], []))
        which = make_client({**YES, "variables": ["x"], "answers": [{"x": U(5)}]}).evaluate(ATOM)
        self.assertEqual((which["bindings"], which["variables"]), ([{"x": U(5)}], ["x"]))
        refused = make_client({"decision": "unsupported", "truth": "unknown", "diagnostics": [{"code": "G001"}]}).evaluate(ATOM)
        self.assertEqual((refused["answer"], refused["refused"], refused["diagnostics"][0]["code"]), ("unknown", True, "G001"))

    def test_a_400_is_a_typed_error_with_a_code(self):
        cases = [
            ("entailment is true or { asOf: integer year, scales: { name: [levels, low to high] } }", "KSG_EVALUATE_BAD_ENTAILMENT"),
            ("record is not available with entailment yet: an entailment answer rests on steps", "KSG_EVALUATE_RECORD_REFUSED"),
            ("ir or propositionRevisionUuid is required", "KSG_EVALUATE_IR_REQUIRED"),
            ("Unknown node kind: Banana", "KSG_EVALUATE_BAD_REQUEST"),
        ]
        for message, code in cases:
            c = make_client({"error": message}, status=400)
            with self.assertRaises(KsgEvaluateError) as ctx:
                c.evaluate(ATOM, as_of=2026)
            err = ctx.exception
            self.assertIsInstance(err, requests.HTTPError)
            self.assertEqual((err.status_code, err.code, str(err), err.body), (400, code, message, {"error": message}))

    def test_other_failures_keep_their_shape_and_no_formula_fails_before_a_call(self):
        c = make_client({"error": "token owner mismatch"}, status=403)
        with self.assertRaises(requests.HTTPError) as ctx:
            c.evaluate(ATOM)
        self.assertNotIsInstance(ctx.exception, KsgEvaluateError)
        with self.assertRaises(KsgEvaluateError) as ctx:
            c.evaluate(None)
        self.assertEqual((ctx.exception.code, ctx.exception.status_code), ("KSG_EVALUATE_IR_REQUIRED", None))
        self.assertEqual(c.session.request.call_count, 1)

    def test_evaluate_logic_ir_passes_entailment_through(self):
        c = make_client()
        self.assertEqual(c.evaluate_logic_ir(ir=ATOM, entailment={"asOf": 2026}), YES)
        self.assertEqual(last_body(c)["entailment"], {"asOf": 2026})
        c.evaluate_logic_ir(ir=ATOM)
        self.assertNotIn("entailment", last_body(c))


if __name__ == "__main__":
    unittest.main()


class EvaluateRulesTest(unittest.TestCase):
    def test_rules_as_an_option_inside_entailment_and_the_option_wins(self):
        rule = {"name": "r1", "ir": {"logicIrVersion": "0.1.0", "kind": "Implies", "if": ATOM, "then": ATOM}}
        other = {"name": "r0", "ir": rule["ir"]}
        c = make_client()
        c.evaluate(ATOM, rules=[rule], as_of=2026)
        self.assertEqual(last_body(c)["entailment"], {"rules": [rule], "asOf": 2026})
        c.evaluate(ATOM, entailment={"rules": [other]})
        self.assertEqual(last_body(c)["entailment"], {"rules": [other]})
        c.evaluate(ATOM, entailment={"rules": [other]}, rules=[rule])
        self.assertEqual(last_body(c)["entailment"], {"rules": [rule]})
        c.evaluate(ATOM, entailment=False, rules=[rule])
        self.assertNotIn("entailment", last_body(c))


ASK_YES = {
    "answer": "yes",
    "basis": [f"Stored claim {U(9)}: Avery Example lives in Oakland.", "Oakland is part of California.", "So the answer is yes."],
    "ir": ATOM,
    "frame": {"cls": "residence", "predicate": "lives_in"},
    "claims": [U(9)],
}


class AskTest(unittest.TestCase):
    def test_ask_posts_the_question_and_returns_the_body(self):
        c = make_client(ASK_YES)
        out = c.ask("Do you reside in CA?")
        args, kwargs = c.session.request.call_args
        self.assertEqual((args[0], args[1]), ("POST", f"{BASE}/api2.0/logic-ir/ask"))
        self.assertEqual({k: v for k, v in kwargs["json"].items() if k != "ownerUserId"}, {"question": "Do you reside in CA?"})
        self.assertEqual(out, ASK_YES)

    def test_ask_sends_subject_as_of_and_legal_weight_only_when_given(self):
        c = make_client({"answer": "unknown", "reason": "legal_weight", "basis": [], "ir": None, "frame": None})
        c.ask("Are you authorized to work in the U.S.?", subject=U(2), as_of=2025, allow_legal_weight=True)
        self.assertEqual(last_body(c), {"question": "Are you authorized to work in the U.S.?", "subject": U(2), "asOf": 2025, "options": {"allowLegalWeight": True}})
        out = c.ask_question("Do you speak Spanish?")
        self.assertEqual(last_body(c), {"question": "Do you speak Spanish?"})
        self.assertEqual(out["reason"], "legal_weight")

    def test_a_subject_the_caller_may_not_read_is_an_http_error(self):
        c = make_client({"error": "subject not found"}, status=404)
        with self.assertRaises(requests.HTTPError):
            c.ask("Do you live in Oakland?", subject=U(7))
