import json

import pytest

from wwwad_server import protocol
from wwwad_server.protocol import ProtocolError


def test_clean_text_removes_control_characters_and_newlines():
    assert protocol.clean_text("hello\x00\x07 there\nfriend\t!", 100) == "hello there friend !"


def test_clean_text_removes_direction_overrides():
    # U+202E reverses the text that follows it; it has no place in a name.
    assert protocol.clean_text("abc‮def", 100) == "abcdef"


def test_clean_text_keeps_ordinary_unicode_and_joined_emoji():
    assert protocol.clean_text("雨傘 café", 100) == "雨傘 café"
    family = "\U0001f468‍\U0001f469‍\U0001f467"
    assert protocol.clean_text(family, 100) == family


def test_clean_text_truncates():
    assert protocol.clean_text("x" * 50, 10) == "x" * 10


def test_clean_text_leaves_markup_alone():
    # Escaping is the job of whoever displays the text, not of the server.
    assert protocol.clean_text("<b>hi</b>", 100) == "<b>hi</b>"


def test_parse_message_accepts_an_object_with_a_type():
    assert protocol.parse_message('{"type": "say", "text": "hi"}') == {"type": "say", "text": "hi"}


@pytest.mark.parametrize("raw", [b"binary", "not json", "[1, 2]", '"text"', "{}", '{"type": 3}',
                                 "[" * 5000, '{"type": "say", "text": "' + "x" * 5000 + '"}'])
def test_parse_message_refuses_rubbish(raw):
    with pytest.raises(ProtocolError) as error:
        protocol.parse_message(raw)
    assert error.value.code == "bad_message"


def test_check_position():
    assert protocol.check_position([1, 2.5, -3]) == [1.0, 2.5, -3.0]


@pytest.mark.parametrize("value", [None, [1, 2], [1, 2, 3, 4], [1, "2", 3], [1, True, 3],
                                   [1, float("nan"), 3], [1, float("inf"), 3], {"x": 1}])
def test_check_position_refuses_rubbish(value):
    with pytest.raises(ProtocolError):
        protocol.check_position(value)


def test_json_infinity_is_refused_end_to_end():
    # Python's json module accepts Infinity and NaN, which are not JSON.
    message = protocol.parse_message('{"type": "move", "p": [Infinity, 0, NaN], "yaw": 0}')
    with pytest.raises(ProtocolError):
        protocol.check_move(message)


def test_check_yaw_wraps():
    assert protocol.check_yaw(0) == 0
    assert protocol.check_yaw(270) == -90
    assert protocol.check_yaw(-540) == -180
    with pytest.raises(ProtocolError):
        protocol.check_yaw("north")


def test_check_appearance_cleans_name_and_colour():
    appearance = protocol.check_appearance({"name": "  Mi\nka  ", "colour": "#FF2E88"})
    assert appearance == {"name": "Mi ka", "colour": "#ff2e88"}


def test_check_appearance_defaults():
    assert protocol.check_appearance(None) == {"name": protocol.DEFAULT_NAME}
    assert protocol.check_appearance({"name": "\x00\x01"}) == {"name": protocol.DEFAULT_NAME}
    assert protocol.check_appearance({"name": 42, "colour": "red"}) == {"name": protocol.DEFAULT_NAME}


def test_check_appearance_refuses_a_colour_that_is_not_a_plain_hex_colour():
    # A colour may end up in a style attribute on someone else's page.
    appearance = protocol.check_appearance({"name": "x", "colour": "#fff;background:url(//evil)"})
    assert "colour" not in appearance


def test_check_appearance_truncates_long_names():
    assert len(protocol.check_appearance({"name": "n" * 200})["name"]) == protocol.MAX_NAME_LENGTH


def test_check_appearance_passes_unknown_keys_through():
    assert protocol.check_appearance({"name": "x", "hat": "top"})["hat"] == "top"


def test_check_appearance_refuses_big_or_wrong_values():
    with pytest.raises(ProtocolError):
        protocol.check_appearance({"name": "x", "junk": "j" * 600})
    with pytest.raises(ProtocolError):
        protocol.check_appearance("a string")


def test_check_hello():
    message = {"type": "hello", "v": 1, "appearance": {"name": "Mika"}, "at": {"p": [1, 0, 2], "yaw": 90, "pitch": -20}}
    assert protocol.check_hello(message) == ({"name": "Mika"}, [1.0, 0.0, 2.0], 90.0, -20.0)


def test_check_hello_without_a_position():
    assert protocol.check_hello({"type": "hello", "v": 1}) == ({"name": protocol.DEFAULT_NAME}, None, 0.0, 0.0)


@pytest.mark.parametrize("version", [None, 0, 2, "1"])
def test_check_hello_refuses_other_versions(version):
    with pytest.raises(ProtocolError) as error:
        protocol.check_hello({"type": "hello", "v": version})
    assert error.value.code == "bad_version"


def test_check_say():
    assert protocol.check_say({"type": "say", "text": " hello\nthere "}) == "hello there"
    assert len(protocol.check_say({"text": "x" * 1000})) == protocol.MAX_SAY_LENGTH


@pytest.mark.parametrize("text", [None, 5, "", "   ", "\x00"])
def test_check_say_refuses_nothing(text):
    with pytest.raises(ProtocolError):
        protocol.check_say({"type": "say", "text": text})


def test_the_limits_fit_inside_one_message():
    biggest_say = json.dumps({"type": "say", "text": "\U0001f600" * protocol.MAX_SAY_LENGTH})
    assert len(biggest_say.encode("utf-8")) <= protocol.MAX_MESSAGE_BYTES
