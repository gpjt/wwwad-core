"""The server over a real network socket, with real WebSocket clients."""

import asyncio
import json
import os
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import pytest
from websockets.asyncio.client import connect, unix_connect
from websockets.exceptions import ConnectionClosed, InvalidStatus

import mock_google
from wwwad_server import auth
from wwwad_server.app import Server
from wwwad_server.place import load_place

REPO = Path(__file__).resolve().parents[2]
PLACE = load_place(REPO / "test" / "place.json")


SESSION_SECRET = "a secret for the tests, long enough to pass"
ALLOWED = ["ada@example.com", "ben@example.com"]


def run_with_server(test, page_path=None, allowed_origins=(), allowed=ALLOWED):
    """Start a server on a free port, run ``await test(port)``, stop the server.

    The server has sign-in set up, with a stand-in for Google (mock_google.py)
    and a list of allowed emails holding ``allowed``.
    """

    async def main():
        google = mock_google.start()
        with tempfile.NamedTemporaryFile("w", suffix=".txt") as allow_file:
            allow_file.write("# friends\n" + "\n".join(allowed) + "\n")
            allow_file.flush()
            sign_in = auth.Config(mock_google.CLIENT_ID, mock_google.CLIENT_SECRET, SESSION_SECRET, allow_file.name,
                                  auth_url=google.url + "/authorize", token_url=google.url + "/token")
            server = Server(PLACE, page_path, allowed_origins, sign_in)
            try:
                async with server.listen("127.0.0.1", 0) as listener:
                    port = listener.sockets[0].getsockname()[1]
                    await asyncio.wait_for(test(port), timeout=10)
            finally:
                google.shutdown()

    asyncio.run(main())


def session_cookie(email):
    """The Cookie header of a browser that has signed in as ``email`` (as the server itself would have set it)."""
    sessions = auth.Sessions(SESSION_SECRET, PLACE.name)
    return f"{sessions.cookie_name}=" + sessions.make({"sub": "sub-" + email, "email": email, "name": email.split("@")[0].capitalize()})


def connect_as(url, email="ada@example.com", **options):
    """Open a WebSocket as someone who has signed in. ``email=None`` is someone who has not."""
    headers = {} if email is None else {"Cookie": session_cookie(email)}
    return connect(url, additional_headers=headers, **options)


async def receive(socket, type):
    """Wait for the next message of one type, skipping any others."""
    while True:
        message = json.loads(await asyncio.wait_for(socket.recv(), timeout=2))
        if message["type"] == type:
            return message


async def say_hello(socket, name, p=None):
    hello = {"type": "hello", "v": 1, "appearance": {"name": name, "colour": "#ff2e88"}}
    if p is not None:
        hello["at"] = {"p": p, "yaw": 0}
    await socket.send(json.dumps(hello))
    return await receive(socket, "welcome")


def test_two_visitors_see_each_other_move_talk_and_leave():
    async def test(port):
        url = f"ws://127.0.0.1:{port}/ws"
        async with connect_as(url) as ada:
            welcome = await say_hello(ada, "Ada", [0.6, 0, 58])
            assert welcome["people"] == []

            async with connect_as(url) as ben:
                welcome = await say_hello(ben, "Ben", [0.6, 0, 55])
                assert [person["appearance"]["name"] for person in welcome["people"]] == ["Ada"]
                joined = await receive(ada, "join")
                assert joined["appearance"] == {"name": "Ben", "colour": "#ff2e88"}
                assert joined["p"] == [0.6, 0.0, 55.0]

                await ben.send(json.dumps({"type": "move", "p": [0.8, 0, 54.5], "yaw": 30}))
                moved = await receive(ada, "move")
                assert (moved["id"], moved["p"], moved["yaw"]) == (joined["id"], [0.8, 0.0, 54.5], 30.0)

                await ada.send(json.dumps({"type": "say", "text": "let's head over to the palazzo"}))
                for socket in (ada, ben):
                    said = await receive(socket, "say")
                    assert said["text"] == "let's head over to the palazzo"
                    assert said["id"] == welcome["people"][0]["id"]

            left = await receive(ada, "leave")
            assert left["id"] == joined["id"]

    run_with_server(test)


def test_a_watcher_sees_figures_but_no_names_or_words():
    async def test(port):
        url = f"ws://127.0.0.1:{port}/ws"
        async with connect_as(url) as ada:
            await say_hello(ada, "Ada", [0.6, 0, 58])
            async with connect_as(url) as watcher:
                watching = await receive(watcher, "watching")
                [person] = watching["people"]
                assert person["appearance"]["name"].startswith("Denizen ")
                assert (await receive(ada, "watchers"))["n"] == 1

                await ada.send(json.dumps({"type": "say", "text": "a secret"}))
                said = await receive(watcher, "say")
                assert (said["id"], said["text"]) == (person["id"], "…")

                await ada.send(json.dumps({"type": "move", "p": [0.8, 0, 57.5], "yaw": 30}))
                assert (await receive(watcher, "move"))["p"] == [0.8, 0.0, 57.5]
            assert (await receive(ada, "watchers"))["n"] == 0

    run_with_server(test)


def test_errors_come_back_to_the_sender():
    async def test(port):
        async with connect_as(f"ws://127.0.0.1:{port}/ws") as socket:
            await socket.send("this is not json")
            assert (await receive(socket, "error"))["code"] == "bad_message"
            await socket.send(json.dumps({"type": "say", "text": "hi"}))
            assert (await receive(socket, "error"))["code"] == "not_here"

    run_with_server(test)


def test_an_oversized_frame_closes_the_connection():
    async def test(port):
        async with connect_as(f"ws://127.0.0.1:{port}/ws") as socket:
            await receive(socket, "watching")
            await socket.send("x" * 100_000)
            with pytest.raises(ConnectionClosed):
                await asyncio.wait_for(socket.recv(), timeout=2)

    run_with_server(test)


def test_a_page_on_another_site_cannot_open_a_websocket():
    async def test(port):
        url = f"ws://127.0.0.1:{port}/ws"
        with pytest.raises(InvalidStatus) as refused:
            async with connect_as(url, origin="https://elsewhere.example"):
                pass
        assert refused.value.response.status_code == 403

        async with connect_as(url, origin=f"http://127.0.0.1:{port}") as socket:  # the page this server serves
            await say_hello(socket, "Ada")
        async with connect_as(url, origin="https://friend.example") as socket:    # listed with --allow-origin
            await say_hello(socket, "Ben")

    run_with_server(test, allowed_origins=["https://friend.example"])


def fetch(url):
    try:
        with urllib.request.urlopen(url, timeout=5) as response:
            return response.status, response.headers.get("Content-Type"), response.read()
    except urllib.error.HTTPError as error:
        return error.code, error.headers.get("Content-Type"), error.read()


def test_the_page_is_served_and_nothing_else(tmp_path):
    page = tmp_path / "index.html"
    page.write_text("<!DOCTYPE html><title>雨傘通り</title>", encoding="utf-8")

    async def test(port):
        base = f"http://127.0.0.1:{port}"
        status, content_type, body = await asyncio.to_thread(fetch, base + "/")
        assert (status, content_type) == (200, "text/html; charset=utf-8")
        assert body.decode("utf-8") == "<!DOCTYPE html><title>雨傘通り</title>"

        status, _, _ = await asyncio.to_thread(fetch, base + "/index.html?x=1")
        assert status == 200
        for path in ("/secret", "/../pyproject.toml", "/index.html/../../etc/passwd"):
            status, _, _ = await asyncio.to_thread(fetch, base + path)
            assert status == 404, path

    run_with_server(test, page_path=page)


def test_without_a_page_the_root_is_not_found():
    async def test(port):
        status, _, _ = await asyncio.to_thread(fetch, f"http://127.0.0.1:{port}/")
        assert status == 404

    run_with_server(test)


# --- signing in ---------------------------------------------------------------------------

class Browser:
    """Just enough of a browser to sign in: it follows redirects and keeps cookies by name."""

    def __init__(self, mock_user=None):
        self.cookies = {} if mock_user is None else {"mock_user": mock_user}
        self.opener = urllib.request.build_opener(_NoRedirect)

    def get(self, url, stop_at=None):
        """GET ``url``, following redirects. Returns the last address reached and every address on the way.

        With ``stop_at``, stops before fetching an address that contains it, and returns that address.
        """
        seen = []
        for _ in range(10):
            if stop_at is not None and stop_at in url:
                return url, seen
            seen.append(url)
            request = urllib.request.Request(url, headers={"Cookie": "; ".join(f"{k}={v}" for k, v in self.cookies.items())})
            try:
                response = self.opener.open(request, timeout=5)
            except urllib.error.HTTPError as error:
                response = error
            for header in response.headers.get_all("Set-Cookie") or []:
                name, _, value = header.split(";")[0].partition("=")
                self.cookies[name] = value
                self.last_set_cookie = header
            location = response.headers.get("Location")
            response.close()   # or the server waits ten seconds for this connection when the test stops it
            if response.status != 302 or location is None:
                return url, seen
            url = urllib.parse.urljoin(url, location)
        raise AssertionError("too many redirects: " + " -> ".join(seen))

    def cookie_header(self):
        return {"Cookie": "; ".join(f"{k}={v}" for k, v in self.cookies.items())}


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def test_signing_in_with_google_makes_a_visitor_someone_who_can_say_hello():
    async def test(port):
        site = f"http://127.0.0.1:{port}"
        browser = Browser()
        end, seen = await asyncio.to_thread(browser.get, site + "/auth/google/login?arrive=catwalk")
        # To Google and back, ending on the page with the spot to appear at.
        assert "/authorize?" in seen[1] and "/auth/google/callback?" in seen[2]
        assert end == site + "/#arrive=catwalk&signin=ok"
        assert "HttpOnly" in browser.last_set_cookie and "SameSite=Lax" in browser.last_set_cookie

        async with connect(f"ws://127.0.0.1:{port}/ws", additional_headers=browser.cookie_header()) as socket:
            watching = await receive(socket, "watching")
            assert (watching["sign_in"], watching["account"]) == (True, {"name": "Ada"})
            await say_hello(socket, "Countess")

        # Signing out: the cookie goes, and with it the right to say hello.
        await asyncio.to_thread(browser.get, site + "/auth/signout")
        async with connect(f"ws://127.0.0.1:{port}/ws", additional_headers=browser.cookie_header()) as socket:
            assert (await receive(socket, "watching"))["account"] is None

    run_with_server(test)


def test_someone_who_has_not_signed_in_can_watch_but_not_say_hello():
    async def test(port):
        async with connect_as(f"ws://127.0.0.1:{port}/ws", email=None) as socket:
            watching = await receive(socket, "watching")
            assert (watching["sign_in"], watching["account"]) == (True, None)
            await socket.send(json.dumps({"type": "hello", "v": 1, "appearance": {"name": "Mallory"}}))
            assert (await receive(socket, "error"))["code"] == "not_signed_in"

    run_with_server(test)


@pytest.mark.parametrize("mock_user, outcome", [
    ("mallory@example.com", "refused"),       # a real Google account, but not on the list
    ("unverified.ada@example.com", "refused"),  # an address Google has not verified
    ("cancel", "failed"),                      # the visitor said no at Google
])
def test_a_sign_in_that_does_not_work_leaves_a_watcher(mock_user, outcome):
    async def test(port):
        site = f"http://127.0.0.1:{port}"
        browser = Browser(mock_user)
        end, _ = await asyncio.to_thread(browser.get, site + "/auth/google/login")
        assert end == f"{site}/#signin={outcome}"
        async with connect(f"ws://127.0.0.1:{port}/ws", additional_headers=browser.cookie_header()) as socket:
            assert (await receive(socket, "watching"))["account"] is None

    run_with_server(test, allowed=ALLOWED + ["unverified.ada@example.com"])


def test_the_address_on_the_list_is_matched_whatever_its_case():
    async def test(port):
        end, _ = await asyncio.to_thread(Browser("Ada@Example.com").get, f"http://127.0.0.1:{port}/auth/google/login")
        assert end.endswith("#signin=ok")

    run_with_server(test)


def test_a_callback_that_this_browser_did_not_start_is_refused():
    async def test(port):
        site = f"http://127.0.0.1:{port}"
        # Someone begins a sign-in as themselves, stops before the last step, and gets the victim to follow that link.
        # If it worked, the victim would be signed in as the attacker without knowing.
        last_step, _ = await asyncio.to_thread(Browser("ada@example.com").get, site + "/auth/google/login", "/auth/google/callback")
        assert "/auth/google/callback?code=" in last_step
        victim = Browser()
        end, _ = await asyncio.to_thread(victim.get, last_step)
        assert end == site + "/#signin=failed"
        assert not any(name.startswith("wwwad_session") and value for name, value in victim.cookies.items())

    run_with_server(test)


def test_someone_taken_off_the_list_is_a_watcher_from_their_next_connection(tmp_path):
    async def test(port):
        url = f"ws://127.0.0.1:{port}/ws"
        async with connect_as(url, "ada@example.com") as socket:
            assert (await receive(socket, "watching"))["account"] is not None
        async with connect_as(url, "carol@example.com") as socket:   # a good cookie, for someone not on the list
            assert (await receive(socket, "watching"))["account"] is None

    run_with_server(test)


def test_a_cookie_that_was_altered_or_made_elsewhere_counts_for_nothing():
    async def test(port):
        url = f"ws://127.0.0.1:{port}/ws"
        good = session_cookie("ada@example.com")
        name, _, value = good.partition("=")
        body, _, signature = value.partition(".")
        elsewhere = auth.Sessions("another site's secret, just as long as ours", PLACE.name)
        other_place = auth.Sessions(SESSION_SECRET, "Some Other Place")
        for bad in [f"{name}={body}x.{signature}", f"{name}={body}.", f"{name}=rubbish",
                    f"{name}=" + elsewhere.make({"sub": "1", "email": "ada@example.com", "name": "Ada"}),
                    f"{name}=" + other_place.make({"sub": "1", "email": "ada@example.com", "name": "Ada"})]:
            async with connect(url, additional_headers={"Cookie": bad}) as socket:
                assert (await receive(socket, "watching"))["account"] is None, bad

    run_with_server(test)


def test_a_session_runs_out():
    now = [1_000_000.0]
    sessions = auth.Sessions(SESSION_SECRET, PLACE.name, clock=lambda: now[0])
    cookie = sessions.make({"sub": "1", "email": "ada@example.com", "name": "Ada"})
    assert sessions.read(cookie)["email"] == "ada@example.com"
    now[0] += auth.SESSION_SECONDS + 1
    assert sessions.read(cookie) is None


def test_the_allow_list_is_read_again_when_the_file_changes(tmp_path):
    path = tmp_path / "allowed.txt"
    path.write_text("# friends\n\nAda@Example.com\n")
    allowed = auth.AllowList(str(path))
    assert allowed.allows("ada@example.com") and not allowed.allows("ben@example.com")
    path.write_text("ben@example.com\n")
    os.utime(path, ns=(1, 1))   # make sure the change shows, however fast the test runs
    assert allowed.allows("ben@example.com") and not allowed.allows("ada@example.com")
    path.unlink()
    assert not allowed.allows("ben@example.com")


def test_sign_in_settings_come_from_the_environment_and_half_a_set_is_an_error():
    assert auth.config_from_environment({}) is None
    full = {"WWWAD_GOOGLE_CLIENT_ID": "id", "WWWAD_GOOGLE_CLIENT_SECRET": "secret",
            "WWWAD_SESSION_SECRET": "x" * 40, "WWWAD_ALLOWED_EMAILS": "/tmp/allowed.txt"}
    config = auth.config_from_environment(full)
    assert (config.client_id, config.auth_url) == ("id", auth.GOOGLE_AUTH_URL)
    with pytest.raises(ValueError, match="WWWAD_GOOGLE_CLIENT_SECRET"):
        auth.config_from_environment({k: v for k, v in full.items() if k != "WWWAD_GOOGLE_CLIENT_SECRET"})
    with pytest.raises(ValueError, match="too short"):
        auth.config_from_environment({**full, "WWWAD_SESSION_SECRET": "short"})


def test_settings_can_come_from_a_file_and_the_environment_wins(tmp_path):
    """For a host that gives no way to set the server's environment: --env-file."""
    file = tmp_path / "site.env"
    file.write_text("# the site's settings\n\nWWWAD_ALLOWED_BOTS = /somewhere/bots.txt\nWWWAD_PUBLIC_URL=https://example.org/?a=b\nKEPT=from the file\n")
    settings = auth.settings_from_file(file, {"KEPT": "from the environment", "OTHER": "1"})
    assert settings == {"WWWAD_ALLOWED_BOTS": "/somewhere/bots.txt", "WWWAD_PUBLIC_URL": "https://example.org/?a=b",
                        "KEPT": "from the environment", "OTHER": "1"}
    assert auth.config_from_environment(settings) is None  # still no sign-in: none of its four settings is there
    file.write_text("WWWAD_SESSION_SECRET\n")
    with pytest.raises(ValueError, match="line 1: expected NAME=value"):
        auth.settings_from_file(file, {})
    with pytest.raises(OSError):
        auth.settings_from_file(tmp_path / "missing.env", {})


def test_a_site_with_no_sign_in_set_up_has_only_watchers():
    async def main():
        server = Server(PLACE)
        async with server.listen("127.0.0.1", 0) as listener:
            port = listener.sockets[0].getsockname()[1]
            async with connect(f"ws://127.0.0.1:{port}/ws") as socket:
                watching = await receive(socket, "watching")
                assert (watching["sign_in"], watching["account"]) == (False, None)
                await socket.send(json.dumps({"type": "hello", "v": 1}))
                assert (await receive(socket, "error"))["code"] == "not_signed_in"
            status, _, _ = await asyncio.to_thread(fetch, f"http://127.0.0.1:{port}/auth/google/login")
            assert status == 404

    asyncio.run(main())


def test_the_server_can_listen_on_a_unix_socket_in_place_of_a_port():
    """For a host that gives the server a socket to bind to: the WebSocket and plain requests both come through it."""

    async def main():
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "wwwad.sock")
            server = Server(PLACE)
            async with server.listen_unix(path):
                async with unix_connect(path, "ws://example.org/ws") as socket:
                    watching = await receive(socket, "watching")
                    assert (watching["sign_in"], watching["account"]) == (False, None)
                reader, writer = await asyncio.open_unix_connection(path)
                writer.write(b"GET /auth/google/login HTTP/1.1\r\nHost: example.org\r\nConnection: close\r\n\r\n")
                await writer.drain()
                status_line = await asyncio.wait_for(reader.readline(), timeout=5)
                writer.close()
                assert status_line.startswith(b"HTTP/1.1 404"), status_line  # no sign-in is set up, as over a port

    asyncio.run(main())


# --- bots -----------------------------------------------------------------------------

BOT_KEY = "k" * 40


def run_with_bots(test, lines, sign_in=None):
    """Start a server whose list of bots holds ``lines``, run ``await test(port)``, stop it."""

    async def main():
        with tempfile.NamedTemporaryFile("w", suffix=".txt") as bots_file:
            bots_file.write("\n".join(lines) + "\n")
            bots_file.flush()
            server = Server(PLACE, bots=auth.BotList(bots_file.name))
            async with server.listen("127.0.0.1", 0) as listener:
                await asyncio.wait_for(test(listener.sockets[0].getsockname()[1]), timeout=10)

    asyncio.run(main())


def test_a_bot_with_a_key_on_the_list_can_say_hello_under_the_name_on_the_list():
    async def test(port):
        url = f"ws://127.0.0.1:{port}/ws"
        async with connect(url, additional_headers={"Authorization": "Bearer " + BOT_KEY}) as bot, connect(url) as watcher:
            watching = await receive(bot, "watching")
            assert watching["account"] == {"name": "Echo"}
            await say_hello(bot, "Somebody Else")
            joined = await receive(watcher, "join")
            assert joined["bot"] is True

    run_with_bots(test, ["# the street's bots", "Echo: " + BOT_KEY])


@pytest.mark.parametrize("header", ["Bearer " + "w" * 40, "Bearer short", "Bearer " + BOT_KEY + "x"])
def test_a_key_that_is_not_on_the_list_is_refused_and_not_let_in_as_a_watcher(header):
    async def test(port):
        with pytest.raises(InvalidStatus) as refused:
            async with connect(f"ws://127.0.0.1:{port}/ws", additional_headers={"Authorization": header}):
                pass
        assert refused.value.response.status_code == 401

    run_with_bots(test, ["Echo: " + BOT_KEY])


def test_a_site_with_no_list_of_bots_refuses_every_key():
    async def main():
        server = Server(PLACE)
        async with server.listen("127.0.0.1", 0) as listener:
            port = listener.sockets[0].getsockname()[1]
            with pytest.raises(InvalidStatus) as refused:
                async with connect(f"ws://127.0.0.1:{port}/ws", additional_headers={"Authorization": "Bearer " + BOT_KEY}):
                    pass
            assert refused.value.response.status_code == 401

    asyncio.run(main())


def test_the_list_of_bots_is_read_again_when_it_changes_and_bad_lines_are_left_out(tmp_path, caplog):
    path = tmp_path / "allowed-bots.txt"
    good, other = "g" * 40, "o" * 40
    path.write_text(f"# bots\n\nEcho: {good}\nNo key here\nShorty: abc\nTwin: {good}\n  The  Cook : {other}\n")
    bots = auth.BotList(str(path))
    with caplog.at_level("WARNING"):
        assert (bots.name_for(good), bots.name_for(other), bots.name_for("abc"), bots.name_for("nothing")) == ("Echo", "The Cook", None, None)
    assert good not in caplog.text and "abc" not in caplog.text.replace("abcdef", "")   # a warning never prints a key
    path.write_text(f"Echo: {other}\n")
    os.utime(path, ns=(1, 1))   # make sure the change shows, however fast the test runs
    assert (bots.name_for(good), bots.name_for(other)) == (None, "Echo")
    path.unlink()
    assert bots.name_for(other) is None


def test_the_list_of_bots_is_named_by_the_environment_and_is_separate_from_sign_in():
    assert auth.bots_from_environment({}) is None
    assert auth.bots_from_environment({"WWWAD_ALLOWED_BOTS": " /etc/wwwad/bots.txt "}).path == "/etc/wwwad/bots.txt"
    assert auth.config_from_environment({"WWWAD_ALLOWED_BOTS": "/etc/wwwad/bots.txt"}) is None
