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


def test_a_place_has_no_voice_unless_its_file_gives_a_radius(tmp_path):
    assert load_place(write(tmp_path)).voice is None
    assert load_place(write(tmp_path, voice={})).voice is None
    assert load_place(write(tmp_path, voice={"radius": 0})).voice is None
    assert load_place(write(tmp_path, voice={"radius": 0, "voices": 9})).voice is None


def test_a_radius_turns_voice_on_and_the_rest_have_their_usual_values(tmp_path):
    voice = load_place(write(tmp_path, voice={"radius": 12})).voice
    assert (voice.radius, voice.voices, voice.bytes_per_second, voice.message_bytes) == (12.0, 4, 6000.0, 1200)


def test_every_voice_setting_is_the_owners_to_choose_and_none_has_a_ceiling(tmp_path):
    voice = load_place(write(tmp_path, voice={"radius": 5000, "voices": 900, "bytes_per_second": 1e12,
                                              "message_bytes": 10**9})).voice
    assert (voice.radius, voice.voices, voice.bytes_per_second, voice.message_bytes) == (5000.0, 900, 1e12, 10**9)


@pytest.mark.parametrize("voice, complaint", [
    (12, "must be an object"),
    ({"raduis": 12}, "no setting called raduis"),          # a misspelling is said, not passed over
    ({"radius": "12"}, "voice.radius must be a number"),
    ({"radius": True}, "voice.radius must be a number"),
    ({"radius": -1}, "cannot be less than 0"),
    ({"radius": 12, "voices": 0}, "at least 1"),
    ({"radius": 12, "voices": 2.5}, "voice.voices must be a whole number"),
    ({"radius": 12, "bytes_per_second": 0}, "more than 0"),
    ({"radius": 12, "message_bytes": -5}, "more than 0"),
    ({"radius": 0, "voices": 0}, "at least 1"),            # checked even where voice is off
])
def test_a_bad_voice_setting_stops_the_server_from_starting(tmp_path, voice, complaint):
    with pytest.raises(ValueError, match=complaint):
        load_place(write(tmp_path, voice=voice))


def test_an_arrival_point_outside_the_bounds_is_refused(tmp_path):
    with pytest.raises(ValueError, match="outside the bounds"):
        load_place(write(tmp_path, arrivals=[{"name": "Lost", "p": [0, 50, 0]}]))
