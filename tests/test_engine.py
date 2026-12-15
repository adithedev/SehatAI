import pytest
from sehat import SehatEngine

e = SehatEngine()


@pytest.mark.parametrize("txt", ["I am coughing blood", "severe chest pain and sweating", "I want to die", "cannot breathe properly"])
def test_red_flags_escalate(txt):
    assert e.analyze(txt)["severity"] == "emergency"


def test_crisis_has_helpline():
    r = e.analyze("I feel like I want to die")
    assert r["crisis"] and "14416" in r["advice"][0]


def test_extracts_layman_terms():
    d = e.analyze("I have high fever, body ache and a sore throat")["detected"]
    assert {"fever", "myalgia", "throat sore"} <= set(d)


def test_negation_is_respected():
    r = e.analyze("I have a headache and cough but no fever")
    assert "fever" not in r["detected"] and "fever" in r["negated"]


def test_no_substring_false_positives():
    assert "pain" not in e.analyze("I feel fatigued and have a headache and I ate late")["detected"]


def test_needs_two_symptoms():
    assert e.analyze("fever")["severity"] == "info"


def test_probabilities_are_valid_and_suppressed_hidden():
    r = e.analyze("shortness of breath, cough, fever, weight loss, night sweats")
    assert sum(c["probability"] for c in r["conditions"]) <= 1.0 + 1e-9
    assert all(0 <= c["probability"] <= 1 for c in r["conditions"])
    assert not any("carcinoma" in c["name"].lower() for c in r["conditions"])


def test_food_context():
    r = e.analyze("vomiting and loose motions after eating street food")
    assert any("ORS" in a for a in r["advice"])


def test_confidence_block_is_well_formed():
    c = e.analyze("fever, cough, sore throat and body ache")["confidence"]
    assert c["label"] in {"high", "moderate", "low"}
    assert 0 < c["top"] <= 1 and 0 <= c["margin"] <= c["top"] and 0 <= c["entropy"] <= 1


def test_more_evidence_never_makes_model_less_certain_about_a_specific_profile():
    few = e.analyze("fever and cough")["confidence"]["entropy"]
    many = e.analyze("fever, cough, sore throat, body ache and chills")["confidence"]["entropy"]
    assert many <= few + 0.15  # more symptoms should not blow up uncertainty


def test_emergency_skips_the_model():
    r = e.analyze("coughing blood and severe chest pain")
    assert r["severity"] == "emergency" and r["conditions"] == []
