"""Static files: what is served, and above all what is not.

The cases in test/static-cases.json say what each request must find. They are
run here three ways: through static.find_file by itself; as real requests,
written out byte for byte, to a server on a real socket; and (from Node, see
client/test/static.test.cjs) through the test tools' own copy of the rules.
"""

import asyncio
import json
import logging
import os
import subprocess
import sys
import time
from pathlib import Path

import pytest

from wwwad_server import static
from wwwad_server.app import Server
from wwwad_server.place import load_place

REPO = Path(__file__).resolve().parents[2]
PLACE = load_place(REPO / "test" / "place.json")
CASES = json.loads((REPO / "test" / "static-cases.json").read_text(encoding="utf-8"))


def build(root):
    """Make the files, links and pipes the cases need under ``root``, and return the Mappings a place file there lists."""
    for name, text in CASES["files"].items():
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
    for name, target in CASES["links"].items():
        (root / name).symlink_to(target)
    for name in CASES["pipes"]:
        os.mkfifo(root / name)
    listed = [dict(entry, dir=entry["dir"].replace("ABS", str(root))) for entry in CASES["static"]]
    place = root / CASES["place"]
    place.write_text(json.dumps({"static": listed}), encoding="utf-8")
    return static.load_static(place)


@pytest.fixture
def tree(tmp_path):
    return tmp_path, build(tmp_path)


def expected_path(root, finds):
    return None if finds is None else os.path.realpath(root / finds)


# --- the rules, by themselves -----------------------------------------------------------

@pytest.mark.parametrize("path, finds, why", CASES["cases"], ids=[case[2] for case in CASES["cases"]])
def test_what_a_request_finds(tree, path, finds, why):
    root, mappings = tree
    assert static.find_file(mappings, path) == expected_path(root, finds), why


def test_nothing_is_found_when_nothing_is_listed(tree):
    root, _ = tree
    assert static.find_file([], "/static/pictures/a.jpg") is None


def test_a_folder_that_is_not_there_serves_nothing(tmp_path):
    mappings = [static.Mapping("pictures", "/static/pictures/", str(tmp_path / "no-such-folder"))]
    assert static.find_file(mappings, "/static/pictures/a.jpg") is None


def test_a_very_long_name_is_just_not_found(tree):
    _, mappings = tree
    assert static.find_file(mappings, "/static/pictures/" + "a" * 5000) is None
    assert static.find_file(mappings, "/static/pictures/" + "a/" * 3000 + "a") is None


# --- over a real socket -----------------------------------------------------------------

def run_with_server(test, static_files=(), page_path=None):
    """Start a server on a free port, run ``await test(port)``, stop the server."""

    async def main():
        server = Server(PLACE, page_path, static_files=static_files)
        async with server.listen("127.0.0.1", 0) as listener:
            await asyncio.wait_for(test(listener.sockets[0].getsockname()[1]), timeout=20)

    asyncio.run(main())


async def ask(port, path, headers=(), method="GET"):
    """Send one request exactly as written, with nothing tidied on the way, and return (status, headers, body).

    An ordinary HTTP client would tidy "../" out of a path before sending it,
    which is the very thing to be tested.
    """
    reader, writer = await asyncio.open_connection("127.0.0.1", port)
    lines = [f"{method} {path} HTTP/1.1", "Host: example.test", *headers, "", ""]
    writer.write("\r\n".join(lines).encode("utf-8"))
    await writer.drain()
    raw = await asyncio.wait_for(reader.read(), timeout=5)  # the server closes the connection when it has answered
    writer.close()
    if not raw:  # no answer at all: what the library gives a request it will not read
        return 0, {}, b""
    head, _, body = raw.partition(b"\r\n\r\n")
    status_line, *header_lines = head.decode("latin-1").split("\r\n")
    got = {}
    for line in header_lines:
        name, _, value = line.partition(":")
        got[name.strip().lower()] = value.strip()
    return int(status_line.split(" ")[1]), got, body


def test_every_case_as_a_real_request(tree):
    root, mappings = tree
    secrets = [text.encode("utf-8") for name, text in CASES["files"].items() if "secret" in name or "/." in name]

    async def test(port):
        for path, finds, why in CASES["cases"]:
            status, headers, body = await ask(port, path)
            if finds is None:
                # 404 from the server, or 400 from the library for a request line it will not read at all.
                assert status in (404, 400), (path, why, status)
                assert not any(secret in body for secret in secrets), (path, why)
            else:
                assert status == 200, (path, why, status)
                assert body == (root / finds).read_bytes(), (path, why)
                assert headers["content-length"] == str(len(body))

    run_with_server(test, mappings)


def test_what_comes_with_a_file(tree):
    root, mappings = tree
    (root / "site/static/pictures/page.html").write_text("<p>hello</p>")
    (root / "site/static/pictures/thing.xyz").write_text("who knows")

    async def test(port):
        status, headers, _ = await ask(port, "/static/pictures/a.jpg")
        assert status == 200
        assert headers["content-type"] == "image/jpeg"
        assert headers["x-content-type-options"] == "nosniff"
        assert headers["cache-control"] == "no-cache"
        assert headers["accept-ranges"] == "none"
        assert headers["etag"].startswith('W/"') and "last-modified" in headers and "date" in headers
        assert headers["connection"] == "close"

        for path, content_type in [("/static/pictures/PHOTO.JPG", "image/jpeg"), ("/static/pictures/sub/b.png", "image/png"),
                                   ("/models/m.glb", "model/gltf-binary"), ("/static/pictures/page.html", "text/html; charset=utf-8"),
                                   ("/static/pictures/thing.xyz", "application/octet-stream")]:
            status, headers, _ = await ask(port, path)
            assert (status, headers["content-type"], headers["x-content-type-options"]) == (200, content_type, "nosniff"), path

    run_with_server(test, mappings)


def test_a_query_is_ignored(tree):
    root, mappings = tree

    async def test(port):
        for path in ("/static/pictures/a.jpg?v=3", "/static/pictures/a.jpg?", "/static/pictures/a.jpg?../../secret.txt"):
            status, _, body = await ask(port, path)
            assert (status, body) == (200, b"a picture"), path

    run_with_server(test, mappings)


def test_a_request_for_part_of_a_file_gets_all_of_it(tree):
    _, mappings = tree

    async def test(port):
        status, headers, body = await ask(port, "/static/pictures/a.jpg", ["Range: bytes=0-3"])
        assert (status, body, headers["accept-ranges"]) == (200, b"a picture", "none")

    run_with_server(test, mappings)


def test_only_get_is_answered(tree, caplog):
    _, mappings = tree

    async def test(port):
        # The websockets library reads nothing but GET: it closes the connection on anything else.
        for method in ("HEAD", "POST", "PUT", "DELETE", "OPTIONS"):
            status, _, body = await ask(port, "/static/pictures/a.jpg", method=method)
            assert status != 200 and b"a picture" not in body, method

    with caplog.at_level(logging.CRITICAL):  # the library logs each one as an error, with its reasons
        run_with_server(test, mappings)


def test_the_servers_own_addresses_are_untouched(tree, tmp_path):
    root, mappings = tree
    page = tmp_path / "index.html"
    page.write_text("<!DOCTYPE html><title>the page</title>")

    async def test(port):
        status, headers, body = await ask(port, "/")
        assert (status, headers["content-type"], body) == (200, "text/html; charset=utf-8", b"<!DOCTYPE html><title>the page</title>")
        assert (await ask(port, "/index.html"))[0] == 200
        # /ws without the WebSocket handshake is the library's to refuse; what matters is that no file comes back.
        status, _, body = await ask(port, "/ws")
        assert status not in (200, 404) and b"a picture" not in body
        assert (await ask(port, "/auth/google/login"))[0] == 404  # this server has no sign-in set up
        assert (await ask(port, "/anything-else"))[0] == 404

    run_with_server(test, mappings, page_path=page)


def test_a_server_told_not_to_serve_them_answers_404(tree):
    """What WWWAD_SERVE_STATIC=no comes to: the server is given nothing to serve (app.run)."""

    async def test(port):
        for path, finds, _ in CASES["cases"]:
            assert (await ask(port, path))[0] in (404, 400), path

    run_with_server(test, static_files=())


# --- a file is not sent twice ------------------------------------------------------------

def test_an_unchanged_file_is_not_sent_again(tree):
    root, mappings = tree
    picture = root / "site/static/pictures/a.jpg"

    async def test(port):
        path = "/static/pictures/a.jpg"
        _, first, _ = await ask(port, path)
        label, when = first["etag"], first["last-modified"]

        for headers in ([f"If-None-Match: {label}"], [f"If-None-Match: {label.removeprefix('W/')}"],
                        [f'If-None-Match: "something-else", {label}'], ["If-None-Match: *"],
                        [f"If-Modified-Since: {when}"],
                        [f"If-None-Match: {label}", "If-Modified-Since: Thu, 01 Jan 1970 00:00:00 GMT"]):
            status, got, body = await ask(port, path, headers)
            assert (status, body) == (304, b""), headers
            assert got["etag"] == label and got["cache-control"] == "no-cache"
            assert "content-type" not in got

        for headers in (['If-None-Match: "something-else"'], ["If-Modified-Since: Thu, 01 Jan 1970 00:00:00 GMT"],
                        ["If-Modified-Since: not a date"], ['If-None-Match: "something-else"', f"If-Modified-Since: {when}"]):
            status, _, body = await ask(port, path, headers)
            assert (status, body) == (200, b"a picture"), headers

        # The file changes: the old label no longer saves the browser a download.
        picture.write_text("a new picture")
        os.utime(picture, (time.time() + 5, time.time() + 5))
        status, got, body = await ask(port, path, [f"If-None-Match: {label}"])
        assert (status, body) == (200, b"a new picture") and got["etag"] != label
        status, _, _ = await ask(port, path, [f"If-Modified-Since: {when}"])
        assert status == 200

        # Changed again, to something of the very same length: still noticed, by when it was written.
        label = got["etag"]
        picture.write_text("a NEW picture")
        os.utime(picture, (time.time() + 10, time.time() + 10))
        status, got, body = await ask(port, path, [f"If-None-Match: {label}"])
        assert (status, body) == (200, b"a NEW picture") and got["etag"] != label

    run_with_server(test, mappings)


def test_nor_is_the_page(tmp_path):
    page = tmp_path / "index.html"
    page.write_text("<!DOCTYPE html><title>the page</title>")

    async def test(port):
        status, first, body = await ask(port, "/")
        assert status == 200 and first["cache-control"] == "no-cache" and first["x-content-type-options"] == "nosniff"
        status, _, body = await ask(port, "/", [f"If-None-Match: {first['etag']}"])
        assert (status, body) == (304, b"")
        status, _, body = await ask(port, "/index.html", [f"If-Modified-Since: {first['last-modified']}"])
        assert (status, body) == (304, b"")

        page.write_text("<!DOCTYPE html><title>rebuilt</title>")
        os.utime(page, (time.time() + 5, time.time() + 5))
        status, _, body = await ask(port, "/", [f"If-None-Match: {first['etag']}"])
        assert (status, body) == (200, b"<!DOCTYPE html><title>rebuilt</title>")

    run_with_server(test, page_path=page)


def test_the_page_may_be_a_link_and_a_missing_page_is_an_error(tmp_path):
    real = tmp_path / "built.html"
    real.write_text("<!DOCTYPE html><title>the page</title>")
    page = tmp_path / "index.html"
    page.symlink_to(real)

    async def test(port):
        assert (await ask(port, "/"))[0] == 200
        page.unlink()
        assert (await ask(port, "/"))[0] == 500

    run_with_server(test, page_path=page)


def test_a_big_file_is_noted_once(tree, monkeypatch, caplog):
    root, mappings = tree
    monkeypatch.setattr(static, "BIG", 4)

    async def test(port):
        for _ in range(3):
            assert (await ask(port, "/static/pictures/a.jpg"))[0] == 200

    with caplog.at_level(logging.WARNING):
        run_with_server(test, mappings)
    assert len([record for record in caplog.records if "sends a file whole, from memory" in record.getMessage()]) == 1


# --- reading ------------------------------------------------------------------------------

NOTHING_HELD = (None, None)


def test_reading_refuses_what_is_not_an_ordinary_file(tree):
    root, _ = tree
    pictures = root / "site/static/pictures"
    info, body = static.read_file(str(pictures / "a.jpg"), NOTHING_HELD)
    assert body == b"a picture" and info.st_size == 9

    assert static.read_file(str(pictures / "missing.jpg"), NOTHING_HELD) is None
    assert static.read_file(str(pictures / "sub"), NOTHING_HELD) is None
    # A link in the last place is not followed: find_file hands over real paths, so one here has appeared since.
    assert static.read_file(str(pictures / "link-in.jpg"), NOTHING_HELD) is None
    assert static.read_file(str(pictures / "link-in.jpg"), NOTHING_HELD, follow_links=True)[1] == b"a picture"
    # A pipe with nobody writing to it would hold an ordinary open() for ever.
    started = time.monotonic()
    assert static.read_file(str(pictures / "pipe"), NOTHING_HELD) is None
    assert time.monotonic() - started < 2


def test_a_file_that_vanishes_between_finding_and_reading_is_not_found(tree):
    root, mappings = tree
    found = static.find_file(mappings, "/static/pictures/a.jpg")
    os.unlink(found)
    assert static.read_file(found, NOTHING_HELD) is None


def test_the_server_says_not_found_for_a_file_that_vanishes_as_it_is_asked_for(tree, monkeypatch):
    _, mappings = tree
    real_read = static.read_file

    def vanishing(path, asked, follow_links=False):
        os.unlink(path)  # found a moment ago by find_file, and gone before it could be opened
        return real_read(path, asked, follow_links)

    monkeypatch.setattr(static, "read_file", vanishing)

    async def test(port):
        status, headers, body = await ask(port, "/static/pictures/a.jpg")
        assert (status, body) == (404, b"Not found\n")
        assert "etag" not in headers

    run_with_server(test, mappings)


# --- the list in the place file --------------------------------------------------------------

def place_file(tmp_path, listed):
    path = tmp_path / "place.json"
    path.write_text(json.dumps(listed if isinstance(listed, str) else {"name": "x", "static": listed}))
    return path


def test_the_list_is_read_from_the_place_file(tmp_path):
    path = place_file(tmp_path, [{"name": "pictures", "url": "/static/pictures/", "dir": "static/pictures"},
                                 {"name": "big_models-2", "url": "/m/", "dir": "/srv/models"}])
    assert static.load_static(path) == [
        static.Mapping("pictures", "/static/pictures/", str(tmp_path / "static" / "pictures")),  # from the place file's folder
        static.Mapping("big_models-2", "/m/", "/srv/models"),                                    # a full path is kept
    ]


def test_a_place_that_lists_none_has_none(tmp_path):
    path = tmp_path / "place.json"
    path.write_text(json.dumps({"name": "x"}))
    assert static.load_static(path) == []
    assert static.load_static(REPO / "test" / "place.json") == []


def test_the_place_itself_loads_with_or_without_the_list(tmp_path):
    described = json.loads((REPO / "test" / "place.json").read_text())
    described["static"] = [{"name": "pictures", "url": "/static/pictures/", "dir": "static/pictures"}]
    path = tmp_path / "place.json"
    path.write_text(json.dumps(described))
    assert load_place(path).name == PLACE.name


@pytest.mark.parametrize("refused", CASES["lists_refused"], ids=[json.dumps(item["place"])[:60] for item in CASES["lists_refused"]])
def test_a_list_that_makes_no_sense_is_refused(tmp_path, refused):
    path = tmp_path / "place.json"
    path.write_text(json.dumps(refused["place"]))
    with pytest.raises(ValueError, match=refused["complaint"]):
        static.load_static(path)


@pytest.mark.parametrize("place", CASES["lists_accepted"], ids=[json.dumps(place)[:60] for place in CASES["lists_accepted"]])
def test_a_list_that_does_make_sense_is_read(tmp_path, place):
    path = tmp_path / "place.json"
    path.write_text(json.dumps(place))
    assert [(mapping.name, mapping.url) for mapping in static.load_static(path)] == [(entry["name"], entry["url"]) for entry in place.get("static", [])]


def test_the_sites_own_folder_may_not_be_listed_however_it_is_reached(tmp_path):
    site = tmp_path / "site"
    (site / "static" / "pictures").mkdir(parents=True)
    (site / "static" / "back-to-the-site").symlink_to(site)           # a link that leads to the site's folder
    (tmp_path / "way-in").symlink_to(site)                            # the site's folder, reached by a link
    for directory in ("static/back-to-the-site", str(tmp_path), str(tmp_path / "way-in"), str(site), "static/pictures/../.."):
        (site / "place.json").write_text(json.dumps({"static": [{"name": "p", "url": "/p/", "dir": directory}]}))
        for place in (site / "place.json", tmp_path / "way-in" / "place.json"):
            with pytest.raises(ValueError, match="the site's own folder, or one above it"):
                static.load_static(place)
    # A folder inside the site's, one beside it, and ones whose names only start as the site's does, or as its start: all fine.
    (tmp_path / "site-pictures").mkdir()
    (tmp_path / "si").mkdir()
    for directory in ("static", "static/pictures", "../site-pictures", str(tmp_path / "site-pictures"), "../si", "../not-there"):
        (site / "place.json").write_text(json.dumps({"static": [{"name": "p", "url": "/p/", "dir": directory}]}))
        assert len(static.load_static(site / "place.json")) == 1


def test_addresses_that_only_look_alike_do_not_overlap(tmp_path):
    path = place_file(tmp_path, [{"name": "p", "url": "/p/", "dir": "p"}, {"name": "q", "url": "/pictures/", "dir": "q"},
                                 {"name": "w", "url": "/wsx/", "dir": "w"}])
    assert [mapping.url for mapping in static.load_static(path)] == ["/p/", "/pictures/", "/wsx/"]


# --- the setting ---------------------------------------------------------------------------------

def test_the_setting_is_yes_unless_it_says_no():
    assert static.serving_from_environment({}) is True
    assert static.serving_from_environment({"WWWAD_SERVE_STATIC": ""}) is True
    assert static.serving_from_environment({"WWWAD_SERVE_STATIC": "yes"}) is True
    assert static.serving_from_environment({"WWWAD_SERVE_STATIC": " No "}) is False
    assert static.serving_from_environment({"WWWAD_SERVE_STATIC": "no"}) is False
    for nonsense in ("0", "false", "off", "maybe"):
        with pytest.raises(ValueError, match="must be yes or no"):
            static.serving_from_environment({"WWWAD_SERVE_STATIC": nonsense})


def start(place, *arguments, **settings):
    """Start the server as its owner would, from the command line. Returns (process, port); the port is None if it did not start."""
    environment = {name: value for name, value in os.environ.items() if not name.startswith("WWWAD_")}
    process = subprocess.Popen([sys.executable, "-m", "wwwad_server", "--place", str(place), "--port", "0", *arguments],
                               env={**environment, **settings}, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    line = process.stdout.readline()
    return process, (int(line.rsplit(":", 1)[1].strip("/\n")) if "listening on" in line else None)


def stop(process):
    process.terminate()
    return process.communicate(timeout=10)[1]


def test_from_the_command_line_the_setting_decides(tree, tmp_path):
    root, _ = tree
    described = json.loads((REPO / "test" / "place.json").read_text())
    described["static"] = json.loads((root / CASES["place"]).read_text())["static"]
    place = root / "site" / "place.json"
    place.write_text(json.dumps(described))

    # As it comes, the files are served, and the log says from where.
    process, port = start(place)
    try:
        assert asyncio.run(ask(port, "/static/pictures/a.jpg"))[:3:2] == (200, b"a picture")
        assert asyncio.run(ask(port, "/static/pictures/../../secret.txt"))[0] == 404
    finally:
        log = stop(process)
    assert f"serving /static/pictures/ from {root / 'site/static/pictures'}" in log

    # Told not to, in the environment or in a settings file, it answers 404 and says so as it starts.
    settings = tmp_path / "site.env"
    settings.write_text("WWWAD_SERVE_STATIC=no\n")
    for arguments, environment in ([], {"WWWAD_SERVE_STATIC": "no"}), (["--env-file", str(settings)], {}):
        process, port = start(place, *arguments, **environment)
        try:
            assert asyncio.run(ask(port, "/static/pictures/a.jpg"))[0] == 404
        finally:
            log = stop(process)
        assert "/static/pictures/ is not served from here" in log

    # A setting that is neither, and a list that makes no sense, stop it from starting, with the reason.
    process, port = start(place, WWWAD_SERVE_STATIC="perhaps")
    assert port is None and "WWWAD_SERVE_STATIC must be yes or no" in process.communicate(timeout=10)[1]
    described["static"] = [{"name": "p", "url": "/ws/", "dir": "p"}]
    place.write_text(json.dumps(described))
    process, port = start(place)
    assert port is None and "the server's own" in process.communicate(timeout=10)[1]


def test_a_listed_folder_that_is_missing_is_said_at_the_start(tmp_path):
    described = json.loads((REPO / "test" / "place.json").read_text())
    described["static"] = [{"name": "pictures", "url": "/static/pictures/", "dir": "static/pictures"}]
    place = tmp_path / "place.json"
    place.write_text(json.dumps(described))
    process, port = start(place)
    try:
        assert asyncio.run(ask(port, "/static/pictures/a.jpg"))[0] == 404
    finally:
        log = stop(process)
    assert "is not there: nothing will be served from it" in log


# --- kinds of file -------------------------------------------------------------------------------

def test_the_type_goes_by_the_ending():
    assert static.content_type("/x/wall.jpg") == "image/jpeg"
    assert static.content_type("/x/WALL.JPEG") == "image/jpeg"
    assert static.content_type("/x/room.glb") == "model/gltf-binary"
    assert static.content_type("/x/rain.ogg") == "audio/ogg"
    assert static.content_type("/x/archive.tar.gz") == "application/octet-stream"
    assert static.content_type("/x/no-ending") == "application/octet-stream"
    assert static.content_type("/x/jpg") == "application/octet-stream"
    assert all(ending.startswith(".") and ending == ending.lower() for ending in static.TYPES)
