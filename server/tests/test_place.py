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


def test_height_is_no_part_of_a_move_unless_the_place_says_so(tmp_path):
    place = load_place(write(tmp_path))
    assert place.max_speed_counts_height is False
    assert place.move_distance([0, 0, 0], [3, 100, 4]) == 5


def test_a_place_can_say_that_height_is_part_of_a_move(tmp_path):
    place = load_place(write(tmp_path, max_speed_counts_height=True))
    assert place.max_speed_counts_height is True
    assert place.move_distance([0, 0, 0], [3, 12, 4]) == 13


def test_max_speed_counts_height_must_be_true_or_false(tmp_path):
    with pytest.raises(ValueError, match="max_speed_counts_height"):
        load_place(write(tmp_path, max_speed_counts_height="yes"))


def test_the_settings_old_name_is_refused_with_the_new_one_in_the_message(tmp_path):
    # "height_counts" until 21 December 2026. Ignoring it would leave a place without its check, and nobody told.
    with pytest.raises(ValueError, match='"height_counts" is now called "max_speed_counts_height"'):
        load_place(write(tmp_path, height_counts=True))


def test_a_place_takes_avatars_only_if_its_file_says_true(tmp_path):
    assert load_place(write(tmp_path)).avatars is False
    assert load_place(write(tmp_path, avatars=False)).avatars is False
    assert load_place(write(tmp_path, avatars=True)).avatars is True
    for wrong in ({}, {"max_bytes": 1}, 1, "yes", None):
        with pytest.raises(ValueError, match="avatars must be true or false"):
            load_place(write(tmp_path, avatars=wrong))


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
