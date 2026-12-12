"""Reading a place file."""

import json

import pytest

from wwwad_server.place import load_place


def write(tmp_path, **changes):
    place = {
        "name": "Somewhere",
        "bounds": {"min": [-10, -10, -10], "max": [10, 10, 10]},
        "max_speed": 5,
        "arrivals": [{"name": "Start", "p": [0, 0, 0], "yaw": 0}],
    }
    place.update(changes)
    path = tmp_path / "place.json"
    path.write_text(json.dumps(place), encoding="utf-8")
    return path


def test_height_does_not_count_unless_the_place_says_so(tmp_path):
    place = load_place(write(tmp_path))
    assert place.height_counts is False
    assert place.distance([0, 0, 0], [3, 100, 4]) == 5


def test_a_place_can_say_that_height_counts(tmp_path):
    place = load_place(write(tmp_path, height_counts=True))
    assert place.height_counts is True
    assert place.distance([0, 0, 0], [3, 12, 4]) == 13


def test_height_counts_must_be_true_or_false(tmp_path):
    with pytest.raises(ValueError, match="height_counts"):
        load_place(write(tmp_path, height_counts="yes"))


def test_an_arrival_point_outside_the_bounds_is_refused(tmp_path):
    with pytest.raises(ValueError, match="outside the bounds"):
        load_place(write(tmp_path, arrivals=[{"name": "Lost", "p": [0, 50, 0]}]))
