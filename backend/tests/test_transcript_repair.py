from services.semantic.repair import accept_repair


def test_accepts_a_place_name_fix():
    assert accept_repair("Brought me to Galleau, Flandre.", "Route me to Lille-Flandres.") == "Route me to Lille-Flandres."


def test_keeps_original_when_model_returns_nothing():
    assert accept_repair("Fire at Gare du Nord.", "") == "Fire at Gare du Nord."
    assert accept_repair("Fire at Gare du Nord.", None) == "Fire at Gare du Nord."


def test_rejects_a_rewrite_that_adds_content():
    original = "Go to the bridge."
    padded = "Go to the bridge near the town hall, then continue to the station and wait for ALPHA-2 there."
    assert accept_repair(original, padded) == original


def test_rejects_a_truncation():
    original = "Flooding on Quai de la Tournelle, two cars stuck, people on the roofs."
    assert accept_repair(original, "Flooding.") == original


def test_strips_quotes_the_model_may_add():
    assert accept_repair("bravo for go to gare de leon", '"BRAVO-4, go to Gare de Lyon"') == "BRAVO-4, go to Gare de Lyon"
