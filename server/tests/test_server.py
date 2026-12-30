"""The server over a real network socket, with real WebSocket clients."""

import asyncio
import dataclasses
import hashlib
import json
import os
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import pytest
from websockets.asyncio.client import connect, unix_connect
from websockets.exceptions import ConnectionClosed, InvalidStatus

import mock_google
from wwwad_server import app as app_module
from wwwad_server import auth, avatar, avatars
from wwwad_server.app import Server
from wwwad_server.avatar import read_avatar
from wwwad_server.place import Voice, load_place

REPO = Path(__file__).resolve().parents[2]
PLACE = load_place(REPO / "test" / "place.json")


SESSION_SECRET = "a secret for the tests, long enough to pass"
ALLOWED = ["ada@example.com", "ben@example.com"]


def run_with_server(test, page_path=None, allowed_origins=(), allowed=ALLOWED, place=PLACE, hand_over_server=False,
                    blocked=None):
    """Start a server on a free port, run ``await test(port)``, stop the server.

    The server has sign-in set up, with a stand-in for Google (mock_google.py)
    and a list of allowed emails holding ``allowed``. With ``blocked``, a list
    of addresses, its list is of that other kind: those kept out, and anyone
    else may join in. The test may change the file: ``server.sign_in`` says
    where it is.

    With ``hand_over_server``, the test is run as ``await test(port, server)``,
    for the few tests that must look inside.
    """

    async def main():
        google = mock_google.start()
        with tempfile.NamedTemporaryFile("w", suffix=".txt") as allow_file:
            allow_file.write("# friends\n" + "\n".join(allowed if blocked is None else blocked) + "\n")
            allow_file.flush()
            which = "allowed_emails_path" if blocked is None else "blocked_emails_path"
            sign_in = auth.Config(mock_google.CLIENT_ID, mock_google.CLIENT_SECRET, SESSION_SECRET,
                                  auth_url=google.url + "/authorize", token_url=google.url + "/token",
                                  **{which: allow_file.name})
            server = Server(place, page_path, allowed_origins, sign_in)
            try:
                async with server.listen("127.0.0.1", 0) as listener:
                    port = listener.sockets[0].getsockname()[1]
                    await asyncio.wait_for(test(port, server) if hand_over_server else test(port), timeout=10)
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


def test_with_a_list_of_those_kept_out_anyone_else_signs_in_and_they_do_not():
    async def test(port):
        site = f"http://127.0.0.1:{port}"
        # Mallory is on no list anywhere, and is let in; so is Ada.
        for stranger in ("mallory@example.com", "ada@example.com"):
            browser = Browser(stranger)
            end, _ = await asyncio.to_thread(browser.get, site + "/auth/google/login")
            assert end == f"{site}/#signin=ok"
            async with connect(f"ws://127.0.0.1:{port}/ws", additional_headers=browser.cookie_header()) as socket:
                assert (await receive(socket, "watching"))["account"] is not None
                await say_hello(socket, "Someone")
        # Ben is on the list, however he writes his address: refused, and a watcher.
        browser = Browser("Ben@Example.com")
        end, _ = await asyncio.to_thread(browser.get, site + "/auth/google/login")
        assert end == f"{site}/#signin=refused"
        async with connect(f"ws://127.0.0.1:{port}/ws", additional_headers=browser.cookie_header()) as socket:
            assert (await receive(socket, "watching"))["account"] is None
        # An address Google has not verified is refused as ever.
        end, _ = await asyncio.to_thread(Browser("unverified.ada@example.com").get, site + "/auth/google/login")
        assert end == f"{site}/#signin=refused"

    run_with_server(test, blocked=["ben@example.com"])


def test_someone_put_on_the_list_of_those_kept_out_is_a_watcher_from_their_next_connection():
    async def test(port, server):
        url = f"ws://127.0.0.1:{port}/ws"
        async with connect_as(url, email="mallory@example.com") as socket:
            await say_hello(socket, "Mallory")
            # The owner adds the address while Mallory is here. Nothing happens to this connection...
            path = server.sign_in.blocked_emails_path
            with open(path, "a", encoding="utf-8") as file:
                file.write("Mallory@example.com\n")
            os.utime(path, ns=(1, 1))   # make sure the change shows, however fast the test runs
            await socket.send(json.dumps({"type": "say", "text": "still here"}))
            assert (await receive(socket, "say"))["text"] == "still here"
        # ...and the next one, with the same cookie, is nobody in particular.
        async with connect_as(url, email="mallory@example.com") as socket:
            assert (await receive(socket, "watching"))["account"] is None
            await socket.send(json.dumps({"type": "hello", "v": 1, "appearance": {"name": "Mallory"}}))
            assert (await receive(socket, "error"))["code"] == "not_signed_in"
        async with connect_as(url, email="ada@example.com") as socket:
            await say_hello(socket, "Ada")

    run_with_server(test, blocked=[], hand_over_server=True)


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


def test_the_block_list_lets_in_everyone_it_does_not_name_and_nobody_when_it_cannot_be_read(tmp_path):
    path = tmp_path / "blocked.txt"
    path.write_text("# kept out\n\nMallory@Example.com\n")
    blocked = auth.BlockList(str(path))
    assert blocked.allows("ada@example.com") and blocked.allows("anyone.at.all@example.org")
    assert not blocked.allows("mallory@example.com") and not blocked.allows(" MALLORY@example.com ")
    path.write_text("")          # an empty list keeps nobody out
    os.utime(path, ns=(1, 1))
    assert blocked.allows("mallory@example.com")
    path.unlink()                # and a list that has gone lets nobody in, the blocked or anyone
    assert not blocked.allows("ada@example.com") and not blocked.allows("mallory@example.com")
    path.write_text("mallory@example.com\n")
    assert blocked.allows("ada@example.com") and not blocked.allows("mallory@example.com")


def test_a_site_has_a_list_of_who_may_join_in_or_of_who_may_not_and_must_say_which():
    most = {"WWWAD_GOOGLE_CLIENT_ID": "id", "WWWAD_GOOGLE_CLIENT_SECRET": "secret", "WWWAD_SESSION_SECRET": "x" * 40}
    allowing = auth.config_from_environment({**most, "WWWAD_ALLOWED_EMAILS": "/tmp/allowed.txt"})
    blocking = auth.config_from_environment({**most, "WWWAD_BLOCKED_EMAILS": "/tmp/blocked.txt"})
    assert isinstance(auth.who_may_join(allowing), auth.AllowList) and not isinstance(auth.who_may_join(allowing), auth.BlockList)
    assert isinstance(auth.who_may_join(blocking), auth.BlockList) and auth.who_may_join(blocking).path == "/tmp/blocked.txt"
    # Neither: the server does not start, so that no site is open to everyone by a forgotten line.
    with pytest.raises(ValueError, match="WWWAD_ALLOWED_EMAILS or WWWAD_BLOCKED_EMAILS"):
        auth.config_from_environment(most)
    with pytest.raises(ValueError, match="both set"):
        auth.config_from_environment({**most, "WWWAD_ALLOWED_EMAILS": "/tmp/a.txt", "WWWAD_BLOCKED_EMAILS": "/tmp/b.txt"})
    # A list alone, with no keys, is half a set too.
    with pytest.raises(ValueError, match="WWWAD_GOOGLE_CLIENT_ID"):
        auth.config_from_environment({"WWWAD_BLOCKED_EMAILS": "/tmp/blocked.txt"})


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


# --- voice ------------------------------------------------------------------------------
#
# The rules of who hears whom are tested without a network, in test_voice.py.
# Here: that a voice connection can be opened with what the server hands
# out and with nothing else, and the things that lean on how WebSockets work.

VOICE_PLACE = dataclasses.replace(PLACE, voice=Voice(radius=12.0))


async def open_voice(socket, url, **options):
    """Ask for voice on an ordinary connection and open what is given, as a page does."""
    await socket.send(json.dumps({"type": "voice"}))
    given = (await receive(socket, "voice"))["url"]
    # The address is relative to the ordinary connection's, which is how a page resolves it.
    return await connect(urllib.parse.urljoin(url, given), **options)


def test_one_denizen_hears_another_over_real_websockets():
    async def test(port):
        url = f"ws://127.0.0.1:{port}/ws"
        async with connect_as(url) as ada, connect_as(url, "ben@example.com") as ben:
            welcome = await say_hello(ada, "Ada", [0.6, 0, 58])
            assert welcome["voice"] == {"radius": 12.0, "voices": 4, "bytes_per_second": 6000.0, "message_bytes": 1200}
            await say_hello(ben, "Ben", [0.6, 0, 55])
            async with await open_voice(ada, url) as ada_voice, await open_voice(ben, url) as ben_voice:
                await ada_voice.send(b"\x01\x00\x07 not really sound")
                heard = await asyncio.wait_for(ben_voice.recv(), timeout=2)
                assert heard == welcome["you"].to_bytes(4, "big") + b"\x01\x00\x07 not really sound"

                # Sound goes uncompressed, though the client offered compression, as a
                # browser does; the ordinary connection is compressed as it always was.
                assert ada_voice.protocol.extensions == [] and ben_voice.protocol.extensions == []
                assert ada.protocol.extensions != []

    run_with_server(test, place=VOICE_PLACE)


def test_a_voice_connection_opens_only_with_a_ticket_and_only_once():
    async def test(port):
        url = f"ws://127.0.0.1:{port}/ws"
        async with connect_as(url) as ada:
            await say_hello(ada, "Ada", [0.6, 0, 58])
            await ada.send(json.dumps({"type": "voice"}))
            address = urllib.parse.urljoin(url, (await receive(ada, "voice"))["url"])
            assert address.startswith(f"ws://127.0.0.1:{port}/voice?ticket=")

            # Being signed in is not enough: the ticket is what counts.
            for wrong in (f"ws://127.0.0.1:{port}/voice", f"ws://127.0.0.1:{port}/voice?ticket=", address + "x"):
                with pytest.raises(InvalidStatus) as refused:
                    async with connect_as(wrong):
                        pass
                assert refused.value.response.status_code == 403

            async with connect(address):  # the ticket alone opens it: no cookie is sent here
                with pytest.raises(InvalidStatus) as refused:
                    async with connect(address):
                        pass
                assert refused.value.response.status_code == 403

    run_with_server(test, place=VOICE_PLACE)


def test_a_place_without_voice_has_no_voice_address():
    async def test(port):
        with pytest.raises(InvalidStatus) as refused:
            async with connect_as(f"ws://127.0.0.1:{port}/voice?ticket=anything"):
                pass
        assert refused.value.response.status_code == 404

    run_with_server(test)


def test_a_page_on_another_site_cannot_open_a_voice_connection_even_with_a_ticket():
    async def test(port):
        url = f"ws://127.0.0.1:{port}/ws"
        async with connect_as(url) as ada:
            await say_hello(ada, "Ada", [0.6, 0, 58])
            with pytest.raises(InvalidStatus) as refused:
                async with await open_voice(ada, url, origin="https://elsewhere.example"):
                    pass
            assert refused.value.response.status_code == 403
            async with await open_voice(ada, url, origin=f"http://127.0.0.1:{port}"):
                pass

    run_with_server(test, place=VOICE_PLACE)


def test_leaving_the_place_closes_the_voice_connection():
    async def test(port):
        url = f"ws://127.0.0.1:{port}/ws"
        async with connect_as(url) as ada:
            await say_hello(ada, "Ada", [0.6, 0, 58])
            ada_voice = await open_voice(ada, url)
        with pytest.raises(ConnectionClosed):
            await asyncio.wait_for(ada_voice.recv(), timeout=2)

    run_with_server(test, place=VOICE_PLACE)


def test_a_message_of_sound_larger_than_the_place_allows_closes_the_voice_connection_only():
    async def test(port):
        url = f"ws://127.0.0.1:{port}/ws"
        async with connect_as(url) as ada:
            await say_hello(ada, "Ada", [0.6, 0, 58])
            async with await open_voice(ada, url) as ada_voice:
                await ada_voice.send(b"x" * 1201)
                with pytest.raises(ConnectionClosed):
                    await asyncio.wait_for(ada_voice.recv(), timeout=2)
            # Ada is still here, and can ask for her voice back.
            async with await open_voice(ada, url) as ada_voice:
                await ada_voice.send(b"x" * 1200)
                await ada.send(json.dumps({"type": "say", "text": "still here"}))
                assert (await receive(ada, "say"))["text"] == "still here"

    run_with_server(test, place=VOICE_PLACE)


def test_a_place_that_allows_large_messages_of_sound_allows_them_on_the_voice_connection_alone():
    place = dataclasses.replace(PLACE, voice=Voice(radius=12.0, bytes_per_second=1e9, message_bytes=50_000))

    async def test(port):
        url = f"ws://127.0.0.1:{port}/ws"
        async with connect_as(url) as ada, connect_as(url, "ben@example.com") as ben:
            await say_hello(ada, "Ada", [0.6, 0, 58])
            await say_hello(ben, "Ben", [0.6, 0, 55])
            async with await open_voice(ada, url) as ada_voice, await open_voice(ben, url) as ben_voice:
                await ada_voice.send(b"x" * 50_000)
                assert len(await asyncio.wait_for(ben_voice.recv(), timeout=2)) == 50_004
            # The ordinary connection keeps its own, smaller limit.
            await ada.send("x" * 5000)
            with pytest.raises(ConnectionClosed):
                while True:
                    await asyncio.wait_for(ada.recv(), timeout=2)

    run_with_server(test, place=place)


def test_a_listener_who_is_not_keeping_up_is_left_out_and_sound_does_not_pile_up_for_them():
    # Large messages, so that the test fills a connection in a moment and not in minutes.
    place = dataclasses.replace(PLACE, voice=Voice(radius=12.0, bytes_per_second=1e12, message_bytes=60_000))

    async def test(port, server):
        url = f"ws://127.0.0.1:{port}/ws"
        async with connect_as(url) as ada, connect_as(url, "ben@example.com") as ben:
            await say_hello(ada, "Ada", [0.6, 0, 58])
            await say_hello(ben, "Ben", [0.6, 0, 55])
            # Ben's page opens its voice connection and then reads nothing from it. (It is closed
            # without waiting for the server's goodbye, which is behind everything Ben has not read.)
            async with await open_voice(ada, url) as ada_voice, await open_voice(ben, url, close_timeout=0.1):
                [bens] = [c for c, v in server.voices._voices.items() if v.person.appearance["name"] == "Ben"]
                most_waiting = 0
                for _ in range(600):  # 36 MB, far more than a connection holds on its way
                    await ada_voice.send(b"x" * 60_000)
                    most_waiting = max(most_waiting, bens.transport.get_write_buffer_size())
                await ada.send(json.dumps({"type": "say", "text": "done"}))
                await receive(ada, "say")
                assert server.voice_skipped > 0
                # What waits for Ben in this process stays near the limit: one message may go over it.
                assert most_waiting <= app_module.VOICE_BACKLOG_BYTES + 60_100
                # And Ben's ordinary connection is untouched by it.
                assert (await receive(ben, "say"))["text"] == "done"

    run_with_server(test, place=place, hand_over_server=True)


# --- avatars ----------------------------------------------------------------------------

AVATAR_PLACE = dataclasses.replace(PLACE, avatars=True)
WALKER = (REPO / "test" / "avatars" / "walker.glb").read_bytes()
WALKER_HASH = hashlib.sha256(WALKER).hexdigest()


async def send_avatar(socket, url, data, **options):
    """Ask to send a figure on an ordinary connection and send it, as a page does. Returns the answer."""
    await socket.send(json.dumps({"type": "avatar"}))
    given = (await receive(socket, "avatar"))["url"]
    async with connect(urllib.parse.urljoin(url, given), **options) as sending:
        await sending.send(data)
        answer = json.loads(await asyncio.wait_for(sending.recv(), timeout=5))
        # One answer, and then the server closes.
        with pytest.raises(ConnectionClosed):
            await asyncio.wait_for(sending.recv(), timeout=2)
        return answer


def fetch_with_headers(url, **headers):
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=5) as response:
            return response.status, response.headers, response.read()
    except urllib.error.HTTPError as error:
        return error.code, error.headers, error.read()


async def hello_wearing(socket, name, wears):
    await socket.send(json.dumps({"type": "hello", "v": 1, "appearance": {"name": name, "avatar": wears}}))
    return await receive(socket, "welcome")


def test_a_figure_is_sent_checked_held_worn_and_fetched():
    async def test(port):
        url, base = f"ws://127.0.0.1:{port}/ws", f"http://127.0.0.1:{port}"
        async with connect_as(url, "ben@example.com") as ben:
            await say_hello(ben, "Ben")
            # Ada's page has a figure from before. The server does not hold it, and says so.
            async with connect_as(url) as ada:
                welcome = await hello_wearing(ada, "Ada", WALKER_HASH)
                assert welcome["avatars"] == {"max_bytes": avatar.MAX_BYTES, "held": False}
                assert "avatar" not in (await receive(ben, "join"))["appearance"]
                status, headers, _ = await asyncio.to_thread(fetch_with_headers, f"{base}/avatar/{WALKER_HASH}")
                assert status == 404 and headers["Cache-Control"] == "no-store"

                # So it sends the file, and is told what the reader made of it.
                answer = await send_avatar(ada, url, WALKER)
                assert (answer["type"], answer["avatar"]) == ("taken", WALKER_HASH)
                assert answer["report"] == read_avatar(WALKER).report

            # And says hello again, as it does to change a name. Now everyone is told.
            async with connect_as(url) as ada:
                welcome = await hello_wearing(ada, "Ada", WALKER_HASH)
                assert welcome["avatars"]["held"] is True
                assert (await receive(ben, "join"))["appearance"]["avatar"] == WALKER_HASH

                # The plain form is there for anyone, signed in or not, to be kept for good.
                status, headers, body = await asyncio.to_thread(fetch_with_headers, f"{base}/avatar/{WALKER_HASH}")
                assert status == 200 and body == read_avatar(WALKER).plain
                assert headers["Content-Type"] == "application/octet-stream"
                assert headers["Cache-Control"] == "public, max-age=31536000, immutable"
                assert headers["X-Content-Type-Options"] == "nosniff"
                assert headers["Access-Control-Allow-Origin"] is None

    run_with_server(test, place=AVATAR_PLACE)


def test_a_file_that_is_no_figure_is_refused_with_the_readers_reason():
    async def test(port, server):
        url = f"ws://127.0.0.1:{port}/ws"
        async with connect_as(url) as ada:
            await say_hello(ada, "Ada")
            answer = await send_avatar(ada, url, b"glTF" + bytes(30))
            assert answer == {"type": "refused", "reason": "glTF version 0; only version 2 is read"}
            # The file is to be one binary message: text is not read as one.
            answer = await send_avatar(ada, url, "glTF")
            assert answer == {"type": "refused", "reason": "the file must be sent as one binary message"}
            assert server.avatars.count() == 0

    run_with_server(test, place=AVATAR_PLACE, hand_over_server=True)


def test_a_file_larger_than_the_limit_closes_the_connection_for_sending_only():
    async def test(port):
        url = f"ws://127.0.0.1:{port}/ws"
        async with connect_as(url) as ada:
            await say_hello(ada, "Ada")
            await ada.send(json.dumps({"type": "avatar"}))
            address = urllib.parse.urljoin(url, (await receive(ada, "avatar"))["url"])
            async with connect(address) as sending:
                await sending.send(bytes(avatar.MAX_BYTES + 1))
                with pytest.raises(ConnectionClosed):
                    await asyncio.wait_for(sending.recv(), timeout=2)
            # A file of exactly the limit is read (and refused, being nothing but noughts), and Ada is still here.
            answer = await send_avatar(ada, url, bytes(avatar.MAX_BYTES))
            assert answer["type"] == "refused"
            await ada.send(json.dumps({"type": "say", "text": "still here"}))
            assert (await receive(ada, "say"))["text"] == "still here"

    run_with_server(test, place=AVATAR_PLACE)


def test_a_connection_for_sending_opens_only_with_a_ticket_and_only_once():
    async def test(port):
        url = f"ws://127.0.0.1:{port}/ws"
        async with connect_as(url) as ada:
            await say_hello(ada, "Ada")
            await ada.send(json.dumps({"type": "avatar"}))
            address = urllib.parse.urljoin(url, (await receive(ada, "avatar"))["url"])
            assert address.startswith(f"ws://127.0.0.1:{port}/avatar?ticket=")
            for wrong in (f"ws://127.0.0.1:{port}/avatar", f"ws://127.0.0.1:{port}/avatar?ticket=", address + "x"):
                with pytest.raises(InvalidStatus) as refused:
                    async with connect_as(wrong):
                        pass
                assert refused.value.response.status_code == 403
            # A page on another site cannot use it, even with the ticket...
            await ada.send(json.dumps({"type": "avatar"}))
            other = urllib.parse.urljoin(url, (await receive(ada, "avatar"))["url"])
            with pytest.raises(InvalidStatus) as refused:
                async with connect(other, origin="https://elsewhere.example"):
                    pass
            assert refused.value.response.status_code == 403
            # ...and asking again voided the first ticket.
            with pytest.raises(InvalidStatus):
                async with connect(address):
                    pass

    run_with_server(test, place=AVATAR_PLACE)


def test_a_place_that_takes_no_avatars_has_neither_address():
    async def test(port):
        with pytest.raises(InvalidStatus) as refused:
            async with connect_as(f"ws://127.0.0.1:{port}/avatar?ticket=anything"):
                pass
        assert refused.value.response.status_code == 404
        status, _, _ = await asyncio.to_thread(fetch, f"http://127.0.0.1:{port}/avatar/{WALKER_HASH}")
        assert status == 404

    run_with_server(test)


def test_only_a_hash_is_looked_up_and_other_sites_read_a_figure_only_if_allowed():
    async def test(port, server):
        base = f"http://127.0.0.1:{port}"
        server.avatars.keep(WALKER_HASH, b"the plain form", {}, set())
        # Held under names no hash has, to show that it is the form of the address that keeps these out.
        for name in ("", "x", WALKER_HASH.upper(), WALKER_HASH + "0"):
            server.avatars.keep(name, b"not to be served", {}, set())
        for path in ("/avatar/", "/avatar/x", "/avatar/" + WALKER_HASH.upper(), "/avatar/" + WALKER_HASH + "0",
                     "/avatar/" + WALKER_HASH + "/", "/avatar/x/" + WALKER_HASH[:-2] + "/x", "/avatars/" + WALKER_HASH):
            status, _, _ = await asyncio.to_thread(fetch, base + path)
            assert status == 404, path
        status, _, body = await asyncio.to_thread(fetch, f"{base}/avatar/{WALKER_HASH}?x=1")
        assert (status, body) == (200, b"the plain form")
        # A page at an origin the owner has listed may read it; one at any other is not told that it may.
        _, headers, _ = await asyncio.to_thread(fetch_with_headers, f"{base}/avatar/{WALKER_HASH}", Origin="https://friend.example")
        assert (headers["Access-Control-Allow-Origin"], headers["Vary"]) == ("https://friend.example", "Origin")
        _, headers, _ = await asyncio.to_thread(fetch_with_headers, f"{base}/avatar/{WALKER_HASH}", Origin="https://elsewhere.example")
        assert headers["Access-Control-Allow-Origin"] is None

    run_with_server(test, place=AVATAR_PLACE, allowed_origins=["https://friend.example"], hand_over_server=True)


def test_a_file_sent_again_is_not_checked_again_and_files_are_checked_one_at_a_time(monkeypatch):
    checking, most_at_once, checked = 0, 0, []
    real = avatar.read_avatar

    def slow_reader(data, seconds=None):
        nonlocal checking, most_at_once
        checking += 1
        most_at_once = max(most_at_once, checking)
        time.sleep(0.2)
        checked.append((len(data), seconds))
        checking -= 1
        return real(data, seconds)

    monkeypatch.setattr(app_module.avatar, "read_avatar", slow_reader)
    cat = (REPO / "test" / "avatars" / "cat.glb").read_bytes()

    async def test(port):
        url = f"ws://127.0.0.1:{port}/ws"
        async with connect_as(url) as ada, connect_as(url, "ben@example.com") as ben:
            await say_hello(ada, "Ada")
            await say_hello(ben, "Ben")
            answers = await asyncio.gather(send_avatar(ada, url, WALKER), send_avatar(ben, url, cat))
            assert [a["type"] for a in answers] == ["taken", "taken"]
            assert most_at_once == 1 and len(checked) == 2
            # The reader is told when to give up.
            assert {seconds for _, seconds in checked} == {avatars.CHECK_SECONDS}
            # The same file again, from someone else: taken, with the same report, and not read.
            again = await send_avatar(ben, url, WALKER)
            assert again == answers[0] and len(checked) == 2
            # While a file was being checked, the server went on answering.
            began = time.monotonic()
            sending = asyncio.ensure_future(send_avatar(ada, url, (REPO / "test" / "avatars" / "boxes.glb").read_bytes()))
            await asyncio.sleep(0.05)
            await ben.send(json.dumps({"type": "say", "text": "meanwhile"}))
            assert (await receive(ben, "say"))["text"] == "meanwhile"
            assert time.monotonic() - began < 0.2 and not sending.done()
            assert (await sending)["type"] == "taken"

    run_with_server(test, place=AVATAR_PLACE)


def test_a_page_that_opens_a_connection_for_sending_and_sends_nothing_is_closed(monkeypatch):
    monkeypatch.setattr(avatars, "SEND_SECONDS", 0.2)

    async def test(port):
        url = f"ws://127.0.0.1:{port}/ws"
        async with connect_as(url) as ada:
            await say_hello(ada, "Ada")
            await ada.send(json.dumps({"type": "avatar"}))
            async with connect(urllib.parse.urljoin(url, (await receive(ada, "avatar"))["url"])) as sending:
                with pytest.raises(ConnectionClosed):
                    await asyncio.wait_for(sending.recv(), timeout=2)

    run_with_server(test, place=AVATAR_PLACE)


def test_a_bot_sends_a_figure_as_anyone_does():
    async def main():
        with tempfile.NamedTemporaryFile("w", suffix=".txt") as bots_file:
            bots_file.write("Echo: " + BOT_KEY + "\n")
            bots_file.flush()
            server = Server(AVATAR_PLACE, bots=auth.BotList(bots_file.name))
            async with server.listen("127.0.0.1", 0) as listener:
                url = f"ws://127.0.0.1:{listener.sockets[0].getsockname()[1]}/ws"
                async with connect(url, additional_headers={"Authorization": "Bearer " + BOT_KEY}) as bot:
                    await say_hello(bot, "x")
                    assert (await send_avatar(bot, url, WALKER))["type"] == "taken"
                async with connect(url, additional_headers={"Authorization": "Bearer " + BOT_KEY}) as bot:
                    assert (await hello_wearing(bot, "x", WALKER_HASH))["avatars"]["held"] is True

    asyncio.run(asyncio.wait_for(main(), timeout=10))
